//! Media tools: probe a file, turn a webview recording (camera, microphone)
//! into a seekable track, and compute the peaks of an audio track for the
//! timeline waveform. Importing a video or pictures as a new project is in
//! `media_import.rs`.
//!
//! Probing uses the managed `ffprobe` (JSON output) when it is installed.
//! With a custom ffmpeg and no managed install there is no ffprobe that may
//! be run, and the banner that `ffmpeg -i <file>` prints is parsed instead.
//!
//! Every path that reaches ffmpeg here is absolute (it can never be read as
//! an option) and is passed as its own argument; nothing goes through a shell.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tokio::io::AsyncReadExt;

use super::capture::{self, CaptureInfo, EncoderCache};
use super::ffmpeg::{self, ffmpeg_command, ffprobe_command, ReadyBinary, StderrTail, StdinMode};
use super::recorder::RecoveredTrack;
use super::{
    last_lines, project_dir_from_webview, require_readable_file, validate_file_name, StudioError,
    StudioResult, StudioState,
};

mod peaks;
mod probe;
mod track_pieces;

pub use peaks::*;
pub(crate) use probe::*;
pub use track_pieces::TrackPiece;
use track_pieces::{audio_filter, check_pieces, video_filter};

const PROBE_TIMEOUT: Duration = Duration::from_secs(30);
const TRACK_TIMEOUT: Duration = Duration::from_secs(30 * 60);
pub(crate) const IMPORT_TIMEOUT: Duration = Duration::from_secs(3 * 60 * 60);
const PEAKS_TIMEOUT: Duration = Duration::from_secs(10 * 60);

pub(crate) const DISPLAY_FILE: &str = "display.mp4";
const CAMERA_FILE: &str = "camera.mp4";
const MICROPHONE_FILE: &str = "mic.m4a";
/// Frame rate of the finalized camera track.
const CAMERA_FPS: u32 = 30;

/// Sample rate of the mono signal the peaks are computed from.
const PEAK_SAMPLE_RATE: usize = 8000;
/// Samples per stored peak: 10 ms. A long file never sits in memory as samples.
const PEAK_WINDOW: usize = 80;
/// Eight hours of 10 ms windows. Audio beyond that is not read.
const MAX_PEAK_WINDOWS: usize = 8 * 60 * 60 * 100;
const MAX_BUCKETS: usize = 20_000;

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

/// `VideoTrackSource` of `studio/types.ts`.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VideoTrackSource {
    /// File name relative to the project folder.
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub duration_ms: f64,
    pub offset_ms: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_audio: Option<bool>,
}

/// `AudioTrackSource` of `studio/types.ts`.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioTrackSource {
    pub path: String,
    pub duration_ms: f64,
    pub offset_ms: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecordingResult {
    pub project_id: String,
    pub project_dir: String,
    pub display: VideoTrackSource,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor_path: Option<String>,
    pub capture: CaptureInfo,
    /// The sound the computer played (`system-audio.wav`), when it was recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_audio: Option<AudioTrackSource>,
    /// Why system audio is missing or ended early, as a sentence.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_audio_warning: Option<String>,
    /// The stretches between two pauses, in order. The webview places the
    /// camera and the microphone on the screen with them.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub screen_segments: Vec<ScreenSegment>,
    /// The camera and microphone files in the project folder, for a page that
    /// was reloaded during the take and knows nothing of them.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub webview_tracks: Vec<RecoveredTrack>,
}

/// One stretch of the screen recording between two pauses.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSegment {
    /// The moment of its first frame.
    pub started_at_epoch_ms: f64,
    pub duration_ms: f64,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbe {
    pub duration_ms: f64,
    pub has_video: bool,
    pub has_audio: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fps: Option<f64>,
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TrackKind {
    Camera,
    Microphone,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FinalizeTrackArgs {
    pub project_dir: String,
    pub kind: TrackKind,
    pub input_name: String,
    pub offset_ms: f64,
    /// The parts of the file to keep and where they go, for a take that was
    /// paused. Without them the whole file is used as it is.
    #[serde(default)]
    pub pieces: Option<Vec<TrackPiece>>,
}

/// `VideoTrackSource | AudioTrackSource`, serialized as the bare object.
#[derive(Serialize, Clone, Debug)]
#[serde(untagged)]
pub enum FinalizedTrack {
    Video(VideoTrackSource),
    Audio(AudioTrackSource),
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioPeaksArgs {
    pub path: String,
    pub buckets: f64,
}

#[tauri::command]
pub async fn studio_probe_media(
    app: AppHandle,
    state: State<'_, StudioState>,
    path: String,
) -> StudioResult<MediaProbe> {
    let file = require_readable_file(&app, &path)?;
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    probe_file(&binary, &file).await
}

// ---------------------------------------------------------------------------
// Transcoding to an editor track (H.264, short GOP, constant frame rate)
// ---------------------------------------------------------------------------

pub(crate) struct VideoTranscode<'a> {
    pub(crate) input: &'a Path,
    /// `input` is an ffconcat list (still pictures) rather than a media file.
    pub(crate) concat_list: bool,
    /// The `.part` file that is renamed into place by the caller.
    pub(crate) part: &'a Path,
    /// The `-r` value, a whole number or a fraction such as `30000/1001`.
    pub(crate) rate: &'a str,
    pub(crate) has_audio: bool,
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) fps: u32,
    /// See `FinalizeTrackArgs::pieces`; empty keeps everything.
    pub(crate) pieces: &'a [TrackPiece],
}

fn software_video_args() -> Vec<String> {
    [
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-g", "30",
        "-bf", "0",
    ]
    .iter()
    .map(|item| item.to_string())
    .collect()
}

fn video_transcode_command(
    ffmpeg_path: &Path,
    job: &VideoTranscode<'_>,
    video_args: &[String],
    pixel_format: &str,
) -> tokio::process::Command {
    let mut cmd = ffmpeg_command(ffmpeg_path, StdinMode::Closed);
    cmd.args(["-loglevel", "error"]);
    if job.concat_list {
        // The list names absolute paths, which the demuxer only reads with
        // `-safe 0`. Every path in it was checked by `media_import::checked_stills`.
        cmd.args(["-f", "concat", "-safe", "0"]);
    }
    cmd.arg("-i");
    cmd.arg(job.input);
    cmd.args(["-map", "0:v:0", "-sn", "-dn", "-vf"]);
    // The track gets square pixels, at the size `display_size` gives. `sar` is
    // 1 when the shape is unknown. 4:2:0 video needs even sizes.
    cmd.arg(format!(
        "{}scale=w='trunc(round(iw*max(sar,1))/2)*2':h='trunc(round(ih*max(1/sar,1))/2)*2',\
         setsar=1,format={pixel_format}",
        video_filter(job.pieces)
    ));
    cmd.args(video_args);
    cmd.args(["-fps_mode", "cfr", "-r"]);
    cmd.arg(job.rate);
    if job.has_audio {
        cmd.args(["-map", "0:a:0", "-af"]);
        cmd.arg(audio_filter(job.pieces));
        cmd.args(["-c:a", "aac", "-b:a", "192k"]);
    } else {
        cmd.arg("-an");
    }
    cmd.args(["-movflags", "+faststart", "-f", "mp4", "-y"]);
    cmd.arg(job.part);
    cmd
}

/// Encodes with libx264 and, when that fails and this ffmpeg has a working
/// hardware encoder, once more with that one (a custom ffmpeg may come
/// without libx264).
pub(crate) async fn transcode_video(
    encoders: &EncoderCache,
    binary: &ReadyBinary,
    job: &VideoTranscode<'_>,
    limit: Duration,
) -> StudioResult<()> {
    let first = ffmpeg::run_to_end(
        video_transcode_command(&binary.path, job, &software_video_args(), "yuv420p"),
        limit,
    )
    .await?;
    if first.success {
        return Ok(());
    }
    let mut detail = last_lines(&first.stderr, 6);
    if let Ok(encoder) = capture::choose_encoder(encoders, &binary.path).await {
        if encoder.is_hardware() {
            let second = ffmpeg::run_to_end(
                video_transcode_command(
                    &binary.path,
                    job,
                    &encoder.transcode_args(job.width, job.height, job.fps),
                    encoder.pixel_format(),
                ),
                limit,
            )
            .await?;
            if second.success {
                return Ok(());
            }
            detail = last_lines(&second.stderr, 6);
        }
    }
    Err(StudioError::new(detail))
}

// ---------------------------------------------------------------------------
// Camera and microphone tracks recorded by the webview
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_finalize_webview_track(
    app: AppHandle,
    state: State<'_, StudioState>,
    args: FinalizeTrackArgs,
) -> StudioResult<FinalizedTrack> {
    let dir = project_dir_from_webview(&app, &args.project_dir)?;
    let name = validate_file_name(&args.input_name)?;
    if !args.offset_ms.is_finite() {
        return Err(StudioError::new("The track offset is not a number."));
    }
    let pieces = args.pieces.unwrap_or_default();
    check_pieces(&pieces)?;
    let input = dir.join(name);
    // A chunk handle that is still open on this file is closed first.
    state.chunks.close_path(&input);
    let is_real_file = std::fs::symlink_metadata(&input)
        .map(|meta| meta.file_type().is_file() && meta.len() > 0)
        .unwrap_or(false);
    if !is_real_file {
        return Err(StudioError::new(format!(
            "The recorded file \"{name}\" is missing or empty."
        )));
    }
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let source = probe_file(&binary, &input).await?;

    let (output_name, wanted_video) = match args.kind {
        TrackKind::Camera => (CAMERA_FILE, true),
        TrackKind::Microphone => (MICROPHONE_FILE, false),
    };
    let part = dir.join(format!("{output_name}.part"));
    let output = dir.join(output_name);

    let made = if wanted_video {
        if !source.has_video {
            return Err(StudioError::new("The camera recording has no picture."));
        }
        let rate = CAMERA_FPS.to_string();
        let job = VideoTranscode {
            input: &input,
            concat_list: false,
            part: &part,
            rate: &rate,
            has_audio: source.has_audio,
            width: source.width.unwrap_or(1280),
            height: source.height.unwrap_or(720),
            fps: CAMERA_FPS,
            pieces: &pieces,
        };
        transcode_video(&state.encoders, &binary, &job, TRACK_TIMEOUT).await
    } else {
        if !source.has_audio {
            return Err(StudioError::new("The microphone recording has no sound."));
        }
        let mut cmd = ffmpeg_command(&binary.path, StdinMode::Closed);
        cmd.args(["-loglevel", "error", "-i"]);
        cmd.arg(&input);
        cmd.args(["-vn", "-sn", "-dn", "-map", "0:a:0", "-af"]);
        cmd.arg(audio_filter(&pieces));
        cmd.args(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-f", "mp4", "-y"]);
        cmd.arg(&part);
        match ffmpeg::run_to_end(cmd, TRACK_TIMEOUT).await {
            Ok(done) if done.success => Ok(()),
            Ok(done) => Err(StudioError::new(last_lines(&done.stderr, 6))),
            Err(error) => Err(error),
        }
    };
    if let Err(error) = made {
        let _ = std::fs::remove_file(&part);
        return Err(StudioError::new(format!(
            "The recorded file \"{name}\" could not be converted. It is kept as it is.\n{error}"
        )));
    }

    let result = match probe_file(&binary, &part).await {
        Ok(probe) => probe,
        Err(error) => {
            let _ = std::fs::remove_file(&part);
            return Err(error);
        }
    };
    // The input goes first: it may have the name of the output (a webview
    // that records MP4 can call its raw file `camera.mp4`).
    let _ = std::fs::remove_file(&input);
    std::fs::rename(&part, &output)
        .map_err(|e| StudioError::new(format!("Cannot put the converted track in place: {e}")))?;

    let duration_ms = if result.duration_ms > 0.0 {
        result.duration_ms
    } else {
        source.duration_ms
    };
    if wanted_video {
        Ok(FinalizedTrack::Video(VideoTrackSource {
            path: output_name.to_string(),
            width: result.width.or(source.width).unwrap_or(0),
            height: result.height.or(source.height).unwrap_or(0),
            fps: CAMERA_FPS as f64,
            duration_ms,
            offset_ms: args.offset_ms,
            has_audio: Some(result.has_audio),
        }))
    } else {
        Ok(FinalizedTrack::Audio(AudioTrackSource {
            path: output_name.to_string(),
            duration_ms,
            offset_ms: args.offset_ms,
        }))
    }
}

#[cfg(test)]
#[path = "media_tests.rs"]
mod tests;

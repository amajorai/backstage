//! Media tools: probe a file, turn a webview recording (camera, microphone)
//! into a seekable track, import a video as a new project, and compute the
//! peaks of an audio track for the timeline waveform.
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

use super::capture::{self, CaptureInfo, EncoderCache, RectPx};
use super::ffmpeg::{self, ffmpeg_command, ffprobe_command, ReadyBinary, StderrTail, StdinMode};
use super::recorder::remove_project_dir;
use super::{
    create_project_dir, last_lines, project_dir_from_webview, require_readable_file,
    validate_file_name, StudioError, StudioResult, StudioState,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(30);
const TRACK_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const IMPORT_TIMEOUT: Duration = Duration::from_secs(3 * 60 * 60);
const PEAKS_TIMEOUT: Duration = Duration::from_secs(10 * 60);

const DISPLAY_FILE: &str = "display.mp4";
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
pub struct ImportVideoArgs {
    pub source_path: String,
    /// Kept by the webview for `project.json`; Rust only checks it.
    pub project_name: String,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioPeaksArgs {
    pub path: String,
    pub buckets: f64,
}

// ---------------------------------------------------------------------------
// Probe
// ---------------------------------------------------------------------------

/// `"30000/1001"` gives 29.97. `"0/0"` and anything else gives None.
fn parse_rational(text: &str) -> Option<f64> {
    let (num, den) = match text.split_once('/') {
        Some((num, den)) => (num.trim().parse::<f64>().ok()?, den.trim().parse::<f64>().ok()?),
        None => (text.trim().parse::<f64>().ok()?, 1.0),
    };
    if !(num.is_finite() && den.is_finite()) || num <= 0.0 || den <= 0.0 {
        return None;
    }
    Some(num / den)
}

/// A JSON value that ffprobe writes as a string (`"12.345"`) or as a number.
fn json_number(value: &serde_json::Value) -> Option<f64> {
    if let Some(number) = value.as_f64() {
        return Some(number);
    }
    value.as_str().and_then(|text| text.trim().parse::<f64>().ok())
}

/// True when the stream is shown turned by 90 or 270 degrees.
fn is_quarter_turned(stream: &serde_json::Value) -> bool {
    let mut rotation: Option<f64> = json_number(&stream["tags"]["rotate"]);
    if let Some(list) = stream["side_data_list"].as_array() {
        for item in list {
            if let Some(value) = json_number(&item["rotation"]) {
                rotation = Some(value);
            }
        }
    }
    match rotation {
        Some(value) if value.is_finite() => {
            let turned = (value.abs().round() as i64) % 180;
            turned == 90
        }
        _ => false,
    }
}

fn parse_ffprobe_json(json: &serde_json::Value) -> MediaProbe {
    let mut probe = MediaProbe::default();
    let mut duration_s = json_number(&json["format"]["duration"]).filter(|v| v.is_finite() && *v > 0.0);
    if let Some(streams) = json["streams"].as_array() {
        for stream in streams {
            match stream["codec_type"].as_str() {
                Some("video") => {
                    // Cover art of an audio file is a video stream of one picture.
                    let is_cover = stream["disposition"]["attached_pic"].as_i64() == Some(1);
                    if is_cover || probe.has_video {
                        continue;
                    }
                    probe.has_video = true;
                    let width = stream["width"].as_u64().and_then(|v| u32::try_from(v).ok());
                    let height = stream["height"].as_u64().and_then(|v| u32::try_from(v).ok());
                    if is_quarter_turned(stream) {
                        probe.width = height;
                        probe.height = width;
                    } else {
                        probe.width = width;
                        probe.height = height;
                    }
                    probe.fps = stream["avg_frame_rate"]
                        .as_str()
                        .and_then(parse_rational)
                        .or_else(|| stream["r_frame_rate"].as_str().and_then(parse_rational))
                        .filter(|fps| *fps <= 1000.0);
                    if duration_s.is_none() {
                        duration_s = json_number(&stream["duration"]).filter(|v| v.is_finite() && *v > 0.0);
                    }
                }
                Some("audio") => {
                    probe.has_audio = true;
                    if duration_s.is_none() {
                        duration_s = json_number(&stream["duration"]).filter(|v| v.is_finite() && *v > 0.0);
                    }
                }
                _ => {}
            }
        }
    }
    probe.duration_ms = (duration_s.unwrap_or(0.0) * 1000.0).round();
    probe
}

async fn probe_with_ffprobe(ffprobe: &Path, path: &Path) -> StudioResult<MediaProbe> {
    let mut cmd = ffprobe_command(ffprobe);
    cmd.args([
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        "-i",
    ]);
    cmd.arg(path);
    let done = ffmpeg::run_to_end(cmd, PROBE_TIMEOUT).await?;
    if !done.success {
        return Err(StudioError::new(format!(
            "The file could not be read as audio or video.\n{}",
            last_lines(&done.stderr, 4)
        )));
    }
    let json: serde_json::Value = serde_json::from_slice(&done.stdout)
        .map_err(|e| StudioError::new(format!("ffprobe gave an answer that cannot be read: {e}")))?;
    Ok(parse_ffprobe_json(&json))
}

/// `00:01:02.50` gives 62500. `N/A` gives None.
fn parse_clock_ms(text: &str) -> Option<f64> {
    let mut parts = text.trim().split(':');
    let hours = parts.next()?.trim().parse::<f64>().ok()?;
    let minutes = parts.next()?.trim().parse::<f64>().ok()?;
    let seconds = parts.next()?.trim().parse::<f64>().ok()?;
    let total = (hours * 3600.0 + minutes * 60.0 + seconds) * 1000.0;
    if total.is_finite() && total >= 0.0 {
        Some(total.round())
    } else {
        None
    }
}

/// The first `<width>x<height>` of a `Stream ... Video:` line.
fn find_frame_size(line: &str) -> Option<(u32, u32)> {
    for token in line.split(|c: char| c == ',' || c.is_whitespace()) {
        let Some((left, right)) = token.split_once('x') else {
            continue;
        };
        let all_digits = |text: &str| !text.is_empty() && text.len() <= 5 && text.chars().all(|c| c.is_ascii_digit());
        if !all_digits(left) || !all_digits(right) {
            continue;
        }
        let (Ok(width), Ok(height)) = (left.parse::<u32>(), right.parse::<u32>()) else {
            continue;
        };
        if width >= 16 && height >= 16 {
            return Some((width, height));
        }
    }
    None
}

/// The number in front of ` fps` of a `Stream ... Video:` line.
fn find_frame_rate(line: &str) -> Option<f64> {
    for part in line.split(',') {
        if let Some(number) = part.trim().strip_suffix(" fps") {
            if let Ok(fps) = number.trim().parse::<f64>() {
                if fps.is_finite() && fps > 0.0 && fps <= 1000.0 {
                    return Some(fps);
                }
            }
        }
    }
    None
}

/// Reads the input description that `ffmpeg -i <file>` prints to stderr.
fn parse_ffmpeg_banner(text: &str) -> Option<MediaProbe> {
    let mut probe = MediaProbe::default();
    let mut saw_input = false;
    for raw in text.lines() {
        let line = raw.trim();
        if line.starts_with("Input #") {
            saw_input = true;
            continue;
        }
        if !saw_input {
            continue;
        }
        if let Some(rest) = line.strip_prefix("Duration:") {
            let value = rest.split(',').next().unwrap_or("");
            if let Some(ms) = parse_clock_ms(value) {
                probe.duration_ms = ms;
            }
            continue;
        }
        if !line.starts_with("Stream #") {
            continue;
        }
        if line.contains(" Video:") {
            if line.contains("(attached pic)") || probe.has_video {
                continue;
            }
            probe.has_video = true;
            if let Some((width, height)) = find_frame_size(line) {
                probe.width = Some(width);
                probe.height = Some(height);
            }
            probe.fps = find_frame_rate(line);
        } else if line.contains(" Audio:") {
            probe.has_audio = true;
        }
    }
    if saw_input {
        Some(probe)
    } else {
        None
    }
}

async fn probe_with_ffmpeg(ffmpeg_path: &Path, path: &Path) -> StudioResult<MediaProbe> {
    let mut cmd = ffmpeg_command(ffmpeg_path, StdinMode::Closed);
    cmd.arg("-i");
    cmd.arg(path);
    // With no output file ffmpeg prints the input description and ends with
    // an error code. That is expected; only the text matters.
    let done = ffmpeg::run_to_end(cmd, PROBE_TIMEOUT).await?;
    parse_ffmpeg_banner(&done.stderr).ok_or_else(|| {
        StudioError::new(format!(
            "The file could not be read as audio or video.\n{}",
            last_lines(&done.stderr, 4)
        ))
    })
}

/// Size, frame rate, length and stream kinds of a media file. `path` must be
/// absolute.
pub(crate) async fn probe_file(binary: &ReadyBinary, path: &Path) -> StudioResult<MediaProbe> {
    if let Some(ffprobe) = binary.ffprobe.as_ref() {
        if let Ok(probe) = probe_with_ffprobe(ffprobe, path).await {
            return Ok(probe);
        }
    }
    probe_with_ffmpeg(&binary.path, path).await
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

struct VideoTranscode<'a> {
    input: &'a Path,
    /// The `.part` file that is renamed into place by the caller.
    part: &'a Path,
    /// The `-r` value, a whole number or a fraction such as `30000/1001`.
    rate: &'a str,
    has_audio: bool,
    width: u32,
    height: u32,
    fps: u32,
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
    cmd.args(["-loglevel", "error", "-i"]);
    cmd.arg(job.input);
    cmd.args(["-map", "0:v:0", "-sn", "-dn", "-vf"]);
    // 4:2:0 video needs even sizes.
    cmd.arg(format!(
        "scale=trunc(iw/2)*2:trunc(ih/2)*2,format={pixel_format}"
    ));
    cmd.args(video_args);
    cmd.args(["-fps_mode", "cfr", "-r"]);
    cmd.arg(job.rate);
    if job.has_audio {
        // `async=1` fills gaps in the audio timestamps with silence, so the
        // sound stays in step with the picture.
        cmd.args([
            "-map",
            "0:a:0",
            "-af",
            "aresample=async=1:first_pts=0",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
        ]);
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
async fn transcode_video(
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
            part: &part,
            rate: &rate,
            has_audio: source.has_audio,
            width: source.width.unwrap_or(1280),
            height: source.height.unwrap_or(720),
            fps: CAMERA_FPS,
        };
        transcode_video(&state.encoders, &binary, &job, TRACK_TIMEOUT).await
    } else {
        if !source.has_audio {
            return Err(StudioError::new("The microphone recording has no sound."));
        }
        let mut cmd = ffmpeg_command(&binary.path, StdinMode::Closed);
        cmd.args(["-loglevel", "error", "-i"]);
        cmd.arg(&input);
        cmd.args([
            "-vn",
            "-sn",
            "-dn",
            "-map",
            "0:a:0",
            "-af",
            "aresample=async=1:first_pts=0",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
            "-y",
        ]);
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

// ---------------------------------------------------------------------------
// Import a video file as a new project
// ---------------------------------------------------------------------------

/// The `-r` value for an import and the same rate as a number. Rates above
/// 60 are brought down to 60; the usual NTSC rates keep their exact fraction.
fn import_frame_rate(probed: Option<f64>) -> (String, f64) {
    let fps = probed
        .filter(|value| value.is_finite() && *value >= 1.0)
        .unwrap_or(30.0)
        .min(60.0);
    for (num, den) in [(24_000u32, 1001u32), (30_000, 1001), (60_000, 1001)] {
        let value = num as f64 / den as f64;
        if (fps - value).abs() < 0.01 {
            return (format!("{num}/{den}"), value);
        }
    }
    let rounded = fps.round();
    if (fps - rounded).abs() < 0.01 {
        return (format!("{}", rounded as u32), rounded);
    }
    (format!("{fps:.3}"), fps)
}

#[tauri::command]
pub async fn studio_import_video(
    app: AppHandle,
    state: State<'_, StudioState>,
    args: ImportVideoArgs,
) -> StudioResult<RecordingResult> {
    let source = require_readable_file(&app, &args.source_path)?;
    if args.project_name.len() > 512 || args.project_name.contains('\0') {
        return Err(StudioError::new("The project name is not valid."));
    }
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let probed = probe_file(&binary, &source).await?;
    if !probed.has_video {
        return Err(StudioError::new("That file has no video in it."));
    }
    let (rate, rate_value) = import_frame_rate(probed.fps);

    let (project_id, project_dir) = create_project_dir(&app)?;
    let part = project_dir.join(format!("{DISPLAY_FILE}.part"));
    let output = project_dir.join(DISPLAY_FILE);
    // Always re-encoded: the editor needs H.264 with a keyframe every 30
    // frames and a constant frame rate, whatever the source was.
    let job = VideoTranscode {
        input: &source,
        part: &part,
        rate: &rate,
        has_audio: probed.has_audio,
        width: probed.width.unwrap_or(1920),
        height: probed.height.unwrap_or(1080),
        fps: rate_value.round().max(1.0) as u32,
    };
    let mut outcome = transcode_video(&state.encoders, &binary, &job, IMPORT_TIMEOUT).await;
    let mut result = MediaProbe::default();
    if outcome.is_ok() {
        match probe_file(&binary, &part).await {
            Ok(probe) => result = probe,
            Err(error) => outcome = Err(error),
        }
    }
    if outcome.is_ok() {
        outcome = std::fs::rename(&part, &output)
            .map_err(|e| StudioError::new(format!("Cannot put the imported video in place: {e}")));
    }
    if let Err(error) = outcome {
        // The folder was created a moment ago by this command and holds
        // nothing but the partial file.
        remove_project_dir(&app, &project_dir);
        return Err(StudioError::new(format!(
            "The video could not be imported.\n{error}"
        )));
    }

    let width = result.width.or(probed.width).unwrap_or(0);
    let height = result.height.or(probed.height).unwrap_or(0);
    let duration_ms = if result.duration_ms > 0.0 {
        result.duration_ms
    } else {
        probed.duration_ms
    };
    Ok(RecordingResult {
        project_id,
        project_dir: project_dir.to_string_lossy().into_owned(),
        display: VideoTrackSource {
            path: DISPLAY_FILE.to_string(),
            width,
            height,
            fps: result.fps.filter(|value| *value > 0.0).unwrap_or(rate_value),
            duration_ms,
            offset_ms: 0.0,
            has_audio: Some(result.has_audio),
        },
        cursor_path: None,
        // An imported video has no screen rectangle: the whole frame at scale 1.
        capture: CaptureInfo {
            mode: "screen",
            rect: RectPx {
                x: 0,
                y: 0,
                width,
                height,
            },
            scale_factor: 1.0,
            monitor_name: None,
            window_title: None,
        },
        system_audio: None,
        system_audio_warning: None,
    })
}

// ---------------------------------------------------------------------------
// Audio peaks for the waveform
// ---------------------------------------------------------------------------

/// Collects the largest sample of every 10 ms window.
struct PeakWindows {
    windows: Vec<u16>,
    peak: u16,
    filled: usize,
}

impl PeakWindows {
    fn new() -> Self {
        Self {
            windows: Vec::new(),
            peak: 0,
            filled: 0,
        }
    }

    fn push(&mut self, sample: i16) {
        self.peak = self.peak.max(sample.unsigned_abs());
        self.filled += 1;
        if self.filled >= PEAK_WINDOW {
            self.windows.push(self.peak);
            self.peak = 0;
            self.filled = 0;
        }
    }

    fn finish(mut self) -> Vec<u16> {
        if self.filled > 0 {
            self.windows.push(self.peak);
        }
        self.windows
    }

    fn is_full(&self) -> bool {
        self.windows.len() >= MAX_PEAK_WINDOWS
    }
}

/// Reads mono 16-bit samples from ffmpeg's stdout until it closes.
async fn read_peak_windows(stdout: &mut tokio::process::ChildStdout) -> Vec<u16> {
    let mut collected = PeakWindows::new();
    let mut buffer = vec![0u8; 64 * 1024];
    // A sample can be split across two reads: its first byte waits here.
    let mut carry: Option<u8> = None;
    loop {
        let count = match stdout.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(count) => count,
        };
        let mut index = 0usize;
        if let Some(low) = carry.take() {
            collected.push(i16::from_le_bytes([low, buffer[0]]));
            index = 1;
        }
        while index + 1 < count {
            collected.push(i16::from_le_bytes([buffer[index], buffer[index + 1]]));
            index += 2;
        }
        if index < count {
            carry = Some(buffer[index]);
        }
        if collected.is_full() {
            break;
        }
    }
    collected.finish()
}

#[tauri::command]
pub async fn studio_audio_peaks(
    app: AppHandle,
    state: State<'_, StudioState>,
    args: AudioPeaksArgs,
) -> StudioResult<Vec<f32>> {
    let file = require_readable_file(&app, &args.path)?;
    if !args.buckets.is_finite() || args.buckets < 1.0 {
        return Err(StudioError::new("The number of waveform buckets is not valid."));
    }
    let buckets = (args.buckets.round() as usize).clamp(1, MAX_BUCKETS);
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;

    // Decode the first audio stream to mono, 8 kHz, 16-bit, through a pipe.
    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Closed);
    cmd.args(["-loglevel", "error", "-i"]);
    cmd.arg(&file);
    cmd.args(["-vn", "-sn", "-dn", "-map", "0:a:0", "-ac", "1", "-ar"]);
    cmd.arg(PEAK_SAMPLE_RATE.to_string());
    cmd.args(["-c:a", "pcm_s16le", "-f", "s16le", "pipe:1"]);
    let mut child = cmd
        .spawn()
        .map_err(|e| StudioError::new(format!("ffmpeg could not be started: {e}")))?;
    ffmpeg::adopt_child(&child);
    let tail = StderrTail::default();
    if let Some(pipe) = child.stderr.take() {
        ffmpeg::drain_stderr(pipe, tail.clone());
    }
    let Some(mut stdout) = child.stdout.take() else {
        return Err(StudioError::new("ffmpeg was started without an output pipe."));
    };

    let read = tokio::time::timeout(PEAKS_TIMEOUT, read_peak_windows(&mut stdout)).await;
    drop(stdout);
    let windows = match read {
        Ok(windows) => windows,
        Err(_) => {
            let _ = child.kill().await;
            return Err(StudioError::new("Reading the audio took too long and was stopped."));
        }
    };
    // ffmpeg has ended or, past eight hours of audio, is stopped here.
    if tokio::time::timeout(Duration::from_secs(5), child.wait())
        .await
        .is_err()
    {
        let _ = child.kill().await;
    }

    // A file without sound gives no samples: no peaks, no waveform.
    if windows.is_empty() {
        return Ok(Vec::new());
    }
    let total = windows.len();
    let mut peaks: Vec<f32> = Vec::with_capacity(buckets);
    for bucket in 0..buckets {
        let start = bucket * total / buckets;
        let end = ((bucket + 1) * total / buckets).max(start + 1).min(total);
        let peak = if start < total {
            windows[start..end].iter().copied().max().unwrap_or(0)
        } else {
            0
        };
        let value = (peak as f32 / 32768.0).min(1.0);
        peaks.push((value * 10_000.0).round() / 10_000.0);
    }
    Ok(peaks)
}
#[cfg(test)] #[path = "media_tests.rs"] mod tests;

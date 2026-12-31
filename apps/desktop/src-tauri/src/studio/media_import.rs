//! Import as a new project: a video file (`studio_import_video`) or still
//! pictures shown one after the other (`studio_import_stills`, how an image
//! design opens on the timeline). Both make a project folder and transcode
//! into its screen track with `media::transcode_video`.
//!
//! Every path that reaches ffmpeg here is absolute (it can never be read as
//! an option) and is passed as its own argument; nothing goes through a shell.

use std::path::Path;

use serde::Deserialize;
use tauri::{AppHandle, State};

use super::capture::{CaptureInfo, RectPx};
use super::ffmpeg::{self, ReadyBinary};
use super::media::{
    probe_file, transcode_video, MediaProbe, RecordingResult, VideoTrackSource, VideoTranscode,
    DISPLAY_FILE, IMPORT_TIMEOUT,
};
use super::recorder::remove_project_dir;
use super::{create_project_dir, require_readable_file, StudioError, StudioResult, StudioState};

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportVideoArgs {
    pub source_path: String,
    /// Kept by the webview for `project.json`; Rust only checks it.
    pub project_name: String,
}

// ---------------------------------------------------------------------------
// What an import that was cut short left behind
// ---------------------------------------------------------------------------

/// Work folder of the webview: copies of dropped videos (`lib/import-video.ts`)
/// and the pictures of a design (`lib/design-timeline.ts`).
const WORK_FOLDER: &str = "studio-import";

/// Deletes what an import left behind when the app was closed or stopped in
/// the middle of it: the work folder and the project folders that hold only a
/// half-made screen track. Runs at the start, when no import is under way.
pub(crate) fn clear_cut_short_imports(app_data: &Path) {
    let _ = std::fs::remove_dir_all(app_data.join(WORK_FOLDER));
    let Ok(projects) = std::fs::read_dir(app_data.join("recordings")) else {
        return;
    };
    for project in projects.flatten() {
        let is_dir = project.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
        if is_dir && is_cut_short_import(&project.path()) {
            let _ = std::fs::remove_dir_all(project.path());
        }
    }
}

/// True for a folder with a half-made screen track and nothing else but the
/// list of pictures it is made from. A recording always has more in its
/// folder (its note or its segments), so it is never taken for one.
fn is_cut_short_import(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    let part = format!("{DISPLAY_FILE}.part");
    let mut has_part = false;
    for entry in entries {
        let Ok(entry) = entry else {
            return false;
        };
        let name = entry.file_name();
        if name == part.as_str() {
            has_part = true;
        } else if name != STILLS_LIST {
            return false;
        }
    }
    has_part
}

// ---------------------------------------------------------------------------
// Import a video file as a new project
// ---------------------------------------------------------------------------

/// The `-r` value for an import and the same rate as a number. Rates above
/// 60 are brought down to 60; the usual NTSC rates keep their exact fraction.
pub(crate) fn import_frame_rate(probed: Option<f64>) -> (String, f64) {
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
    check_project_name(&args.project_name)?;
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let probed = probe_file(&binary, &source).await?;
    if !probed.has_video {
        return Err(StudioError::new("That file has no video in it."));
    }
    let (rate, rate_value) = import_frame_rate(probed.fps);

    let (project_id, project_dir) = create_project_dir(&app)?;
    let part = project_dir.join(format!("{DISPLAY_FILE}.part"));
    // Always re-encoded: the editor needs H.264 with a keyframe every 30
    // frames and a constant frame rate, whatever the source was.
    let job = VideoTranscode {
        input: &source,
        concat_list: false,
        part: &part,
        rate: &rate,
        has_audio: probed.has_audio,
        width: probed.width.unwrap_or(1920),
        height: probed.height.unwrap_or(1080),
        fps: rate_value.round().max(1.0) as u32,
        pieces: &[],
    };
    let outcome = transcode_video(&state.encoders, &binary, &job, IMPORT_TIMEOUT).await;
    place_imported_track(
        &app,
        &binary,
        project_id,
        &project_dir,
        outcome,
        &probed,
        rate_value,
    )
    .await
}

fn check_project_name(name: &str) -> StudioResult<()> {
    if name.len() > 512 || name.contains('\0') {
        return Err(StudioError::new("The project name is not valid."));
    }
    Ok(())
}

/// Probes the finished `.part` file, renames it to the screen track and
/// describes the new project. When the encode or any of this failed, the
/// project folder (made a moment ago and holding nothing else) is removed.
async fn place_imported_track(
    app: &AppHandle,
    binary: &ReadyBinary,
    project_id: String,
    project_dir: &Path,
    mut outcome: StudioResult<()>,
    probed: &MediaProbe,
    rate_value: f64,
) -> StudioResult<RecordingResult> {
    let part = project_dir.join(format!("{DISPLAY_FILE}.part"));
    let output = project_dir.join(DISPLAY_FILE);
    let mut result = MediaProbe::default();
    if outcome.is_ok() {
        match probe_file(binary, &part).await {
            Ok(probe) => result = probe,
            Err(error) => outcome = Err(error),
        }
    }
    if outcome.is_ok() {
        outcome = std::fs::rename(&part, &output)
            .map_err(|e| StudioError::new(format!("Cannot put the imported video in place: {e}")));
    }
    if let Err(error) = outcome {
        remove_project_dir(app, project_dir);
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
            fps: result
                .fps
                .filter(|value| *value > 0.0)
                .unwrap_or(rate_value),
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
        screen_segments: Vec::new(),
        webview_tracks: Vec::new(),
    })
}

// ---------------------------------------------------------------------------
// Still pictures as a new project (a design opened on the timeline)
// ---------------------------------------------------------------------------

/// Most pictures in one still sequence.
const MAX_STILLS: usize = 500;
/// Shortest and longest time one picture stays on screen.
const MIN_STILL_MS: f64 = 100.0;
const MAX_STILL_MS: f64 = 60.0 * 60.0 * 1000.0;
/// Frame rate of the screen track made from stills.
const STILLS_FPS: u32 = 30;
const STILLS_LIST: &str = "stills.ffconcat";

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StillFrame {
    /// Absolute path of a PNG or JPEG.
    pub path: String,
    /// How long the picture stays on screen.
    pub duration_ms: f64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportStillsArgs {
    pub frames: Vec<StillFrame>,
    /// Kept by the webview for `project.json`; Rust only checks it.
    pub project_name: String,
}

/// A path as one quoted token of an ffconcat file. Inside single quotes
/// everything is literal; a quote itself is closed, escaped and reopened.
fn concat_quoted(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "'\\''"))
}

/// The ffconcat list that shows each picture for its time. The concat
/// demuxer drops the duration of the last entry, so the last picture is
/// listed once more without one.
pub(crate) fn stills_concat_list(frames: &[(std::path::PathBuf, f64)]) -> String {
    let mut text = String::from("ffconcat version 1.0\n");
    for (path, duration_ms) in frames {
        text.push_str(&format!("file {}\n", concat_quoted(path)));
        text.push_str(&format!("duration {:.3}\n", duration_ms / 1000.0));
    }
    if let Some((last, _)) = frames.last() {
        text.push_str(&format!("file {}\n", concat_quoted(last)));
    }
    text
}

/// Checks the pictures of a still sequence: some, not too many, each a
/// readable file with a sane time.
fn checked_stills(
    app: &AppHandle,
    frames: &[StillFrame],
) -> StudioResult<Vec<(std::path::PathBuf, f64)>> {
    if frames.is_empty() || frames.len() > MAX_STILLS {
        return Err(StudioError::new(format!(
            "A video is made from 1 to {MAX_STILLS} pictures."
        )));
    }
    frames
        .iter()
        .map(|frame| {
            let ok = frame.duration_ms.is_finite()
                && (MIN_STILL_MS..=MAX_STILL_MS).contains(&frame.duration_ms);
            if !ok {
                return Err(StudioError::new("A picture has a time that is not valid."));
            }
            Ok((require_readable_file(app, &frame.path)?, frame.duration_ms))
        })
        .collect()
}

/// Makes a new project whose screen track shows still pictures one after
/// the other: how an image design opens on the timeline.
#[tauri::command]
pub async fn studio_import_stills(
    app: AppHandle,
    state: State<'_, StudioState>,
    args: ImportStillsArgs,
) -> StudioResult<RecordingResult> {
    check_project_name(&args.project_name)?;
    let frames = checked_stills(&app, &args.frames)?;
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let first = probe_file(&binary, &frames[0].0).await.unwrap_or_default();
    let total_ms: f64 = frames.iter().map(|(_, ms)| ms).sum();
    let probed = MediaProbe {
        duration_ms: total_ms,
        has_video: true,
        has_audio: false,
        width: first.width,
        height: first.height,
        fps: Some(STILLS_FPS as f64),
    };

    let (project_id, project_dir) = create_project_dir(&app)?;
    let list = project_dir.join(STILLS_LIST);
    if let Err(error) = std::fs::write(&list, stills_concat_list(&frames)) {
        remove_project_dir(&app, &project_dir);
        return Err(StudioError::new(format!(
            "Cannot prepare the pictures: {error}"
        )));
    }
    let part = project_dir.join(format!("{DISPLAY_FILE}.part"));
    let rate = STILLS_FPS.to_string();
    let job = VideoTranscode {
        input: &list,
        concat_list: true,
        part: &part,
        rate: &rate,
        has_audio: false,
        width: probed.width.unwrap_or(1920),
        height: probed.height.unwrap_or(1080),
        fps: STILLS_FPS,
        pieces: &[],
    };
    let outcome = transcode_video(&state.encoders, &binary, &job, IMPORT_TIMEOUT).await;
    let _ = std::fs::remove_file(&list);
    place_imported_track(
        &app,
        &binary,
        project_id,
        &project_dir,
        outcome,
        &probed,
        STILLS_FPS as f64,
    )
    .await
}

#[cfg(test)]
#[path = "media_import_tests.rs"]
mod tests;

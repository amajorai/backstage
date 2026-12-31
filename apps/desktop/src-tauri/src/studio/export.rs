//! Export: ffmpeg turns the frames the webview composed into the final file.
//!
//! The webview draws every output frame with the compositor, encodes it
//! (H.264 Annex B from WebCodecs, or one JPEG per frame) and hands the bytes
//! to `studio_export_write` as a raw IPC body, the job id in the `x-job-id`
//! header. A write resolves when the bytes have been taken, which is the
//! back-pressure for the render loop.
//!
//! MP4 and WebM: ffmpeg runs from `studio_export_start` on and reads the
//! video from its stdin. The sound is cut, sped up, placed and mixed by an
//! ffmpeg filter graph built here from the audio edit list. More pieces than
//! one graph takes are mixed in groups before the video is made (`sound.rs`).
//!
//! GIF: a good palette needs every frame twice (one pass to compute the
//! palette, one to apply it). A single pass with `split` would keep every
//! frame in memory, so the incoming frames are kept in a work file under
//! `<app_data>/studio-export/` and ffmpeg runs twice at finish.
//!
//! The result is written to `<output>.part` and renamed on success. Cancel
//! and failure delete the partial file once no ffmpeg holds it any more.
//!
//! What reaches the ffmpeg command line from the webview: numbers (checked
//! and formatted here), two enums, the output path (absolute, checked, see
//! `check_output_path`) and audio file paths (absolute, existing, inside
//! `<app_data>/recordings/`). Every argument is passed on its own; nothing
//! goes through a shell. The filter graph holds numbers and fixed words only.

use std::collections::{HashMap, HashSet};
use std::io::Write as _;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::{watch, Notify};

use super::ffmpeg::{self, ffmpeg_command, ProgressParser, ReadyBinary, StderrTail, StdinMode};
use super::file_manager::spawn_file_manager;
use super::{
    app_data_dir, body_bytes, header_value, lock, recordings_root, require_readable_file, uuid_v4,
    StudioError, StudioResult, StudioState,
};

#[path = "export_audio.rs"]
mod audio;
#[cfg(test)]
use audio::atempo_chain;
use audio::{build_audio_graph, build_group_graph, AudioPiece};

mod args;
mod awake;
mod job;
mod plan;
mod sound;
mod steps;

pub use job::*;
use args::*;
use awake::{awake_timeout, slept};
use plan::*;
use sound::*;
use steps::*;

pub const EXPORT_PROGRESS_EVENT: &str = "studio-export-progress";

/// Folder under the app data folder for the work files of running exports.
const WORK_FOLDER: &str = "studio-export";

/// One job is the normal case. The second slot keeps a job that a reloaded
/// webview left behind from blocking the next export until it times out.
const MAX_JOBS: usize = 2;
/// Largest single write: one H.264 chunk or one JPEG.
const MAX_WRITE_BYTES: usize = 64 * 1024 * 1024;
/// Largest GIF work file.
const MAX_WORK_FILE_BYTES: u64 = 8 * 1024 * 1024 * 1024;
/// How long ffmpeg may take to accept one write.
const WRITE_TIMEOUT: Duration = Duration::from_secs(60);
/// A job that gets no frame for this long was abandoned by the webview.
const IDLE_TIMEOUT: Duration = Duration::from_secs(300);
/// How long ffmpeg may take to finish the file after the last frame.
const FINISH_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const GIF_PASS_TIMEOUT: Duration = Duration::from_secs(60 * 60);

const MAX_SIDE: u32 = 8192;
const MIN_BITRATE: f64 = 100_000.0;
const MAX_BITRATE: f64 = 200_000_000.0;
/// 10 hours, the upper limit of every time value. A delay of that length is
/// 1,728,000,000 samples at 48 kHz, which still fits the 32-bit number that
/// older ffmpeg versions read the `adelay` sample count into.
const MAX_MEDIA_MS: f64 = 10.0 * 60.0 * 60.0 * 1000.0;
/// Only a protection: the time to mix grows with the number of pieces, about
/// one start of ffmpeg for every 64 of them (`MAX_GROUP_PIECES`).
const MAX_AUDIO_SEGMENTS: usize = 20_000;
const MIN_SPEED: f64 = 0.1;
const MAX_SPEED: f64 = 16.0;
const MAX_GAIN: f64 = 8.0;
/// Every piece of sound is brought to this rate before it is delayed and mixed.
const MIX_SAMPLE_RATE: u32 = 48_000;
/// A longer filter graph is handed to ffmpeg in a file: a Windows command
/// line holds at most 32,767 characters.
const INLINE_GRAPH_LIMIT: usize = 6000;

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Mp4,
    Webm,
    Gif,
}

impl ExportFormat {
    fn extension(self) -> &'static str {
        match self {
            ExportFormat::Mp4 => "mp4",
            ExportFormat::Webm => "webm",
            ExportFormat::Gif => "gif",
        }
    }
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportVideoInput {
    H264,
    Mjpeg,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioEditSegment {
    pub path: String,
    pub media_start_ms: f64,
    pub media_end_ms: f64,
    pub output_start_ms: f64,
    pub speed: f64,
    pub gain: f64,
    /// Fade from silence at the start of the piece, output milliseconds.
    #[serde(default)]
    pub fade_in_ms: f64,
    /// Fade to silence at the end of the piece, output milliseconds.
    #[serde(default)]
    pub fade_out_ms: f64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub output_path: String,
    pub format: ExportFormat,
    pub width: f64,
    pub height: f64,
    pub fps: f64,
    pub duration_ms: f64,
    pub video_input: ExportVideoInput,
    pub video_bitrate: f64,
    #[serde(default)]
    pub audio: Vec<AudioEditSegment>,
}

#[tauri::command]
pub async fn studio_export_start(
    app: AppHandle,
    state: State<'_, StudioState>,
    options: ExportOptions,
) -> StudioResult<String> {
    let shared = state.exports.shared();
    let plan = plan_export(&app, &options)?;
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let work = work_dir(&app)?;
    {
        let mut jobs = lock(&shared.jobs);
        // Jobs that ended and that the webview never asked about again.
        jobs.retain(|_, job| !job.stage().is_terminal());
        if jobs.len() >= MAX_JOBS {
            return Err(StudioError::new(
                "Another export is still running. Cancel it or wait until it has finished.",
            ));
        }
        if jobs.is_empty() && lock(&shared.parts).is_empty() {
            clear_work_dir(&work);
        }
    }
    // One job per output file. The entry is freed when the job is released.
    if !lock(&shared.parts).insert(plan.part.clone()) {
        return Err(StudioError::new(
            "An export to this file is still running. Wait a moment and try again.",
        ));
    }
    let id = uuid_v4();
    let started = match plan.format {
        ExportFormat::Gif => start_gif(&app, &shared, &binary, &plan, &work, &id),
        _ => match &plan.long_sound {
            Some(sound) => start_long_sound(&app, &shared, &binary, &plan, sound, &work, &id),
            None => start_pipe(&app, &shared, &binary, &plan, &work, &id),
        },
    };
    match started {
        Ok(job) => {
            emit_progress(&app, &job);
            Ok(id)
        }
        Err(error) => {
            lock(&shared.parts).remove(&plan.part);
            Err(error)
        }
    }
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_export_write(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
    state: State<'_, StudioState>,
) -> StudioResult<()> {
    let job_id = header_value(&request, "x-job-id")?;
    let bytes = body_bytes(&request)?;
    // The request is not needed any more; only owned data crosses an await.
    drop(request);
    let shared = state.exports.shared();
    let job = lock(&shared.jobs).get(&job_id).cloned();
    let Some(job) = job else {
        return Err(StudioError::new("That export is not running."));
    };
    if bytes.len() > MAX_WRITE_BYTES {
        return Err(StudioError::new("That piece of the video is too large."));
    }
    if job.stage() != Stage::Encoding {
        return Err(StudioError::new(job.failure_text()));
    }
    if bytes.is_empty() {
        return Ok(());
    }
    let length = bytes.len() as u64;
    let written: Result<(), String> = {
        // One write at a time, in the order the calls arrive. The first one
        // of an export with many pieces of sound waits here for that sound.
        let mut sink = job.sink.lock().await;
        match &mut *sink {
            Sink::Pipe(stdin) => {
                match awake_timeout(WRITE_TIMEOUT, stdin.write_all(&bytes)).await {
                    Some(Ok(())) => Ok(()),
                    Some(Err(error)) => Err(format!("ffmpeg stopped taking the video ({error}).")),
                    None => Err(format!(
                        "ffmpeg did not take the video for {} seconds.",
                        WRITE_TIMEOUT.as_secs()
                    )),
                }
            }
            Sink::File(file) => {
                if job.bytes.load(Ordering::SeqCst) + length > MAX_WORK_FILE_BYTES {
                    Err("The GIF is too long to export.".to_string())
                } else {
                    let file = file.clone();
                    let done = tauri::async_runtime::spawn_blocking(move || -> std::io::Result<()> {
                        let mut guard = lock(&file);
                        guard.write_all(&bytes)
                    })
                    .await;
                    match done {
                        Ok(Ok(())) => Ok(()),
                        Ok(Err(error)) => Err(format!("The frames could not be written ({error}).")),
                        Err(error) => Err(format!("The frames could not be written ({error}).")),
                    }
                }
            }
            Sink::Closed => Err("The export takes no more frames.".to_string()),
        }
    };
    match written {
        Ok(()) => {
            job.bytes.fetch_add(length, Ordering::SeqCst);
            let count = job.writes.fetch_add(1, Ordering::SeqCst) + 1;
            job.touch();
            if job.is_gif() {
                // One write is one frame. For MP4 and WebM ffmpeg reports the count.
                job.frames.store(count, Ordering::SeqCst);
            }
            Ok(())
        }
        Err(reason) => {
            // When ffmpeg has died, its watcher fails the job with the reason
            // ffmpeg printed. A moment for that; then this call fails the job.
            tokio::time::sleep(Duration::from_millis(200)).await;
            let detail = job.stderr.last(6);
            end_job(
                &app,
                &shared,
                &job,
                Stage::Failed,
                format!("The export failed. {reason}\n{detail}"),
            )
            .await;
            Err(StudioError::new(job.failure_text()))
        }
    }
}

#[tauri::command]
pub async fn studio_export_finish(
    app: AppHandle,
    state: State<'_, StudioState>,
    job_id: String,
) -> StudioResult<()> {
    let shared = state.exports.shared();
    let job = lock(&shared.jobs).get(&job_id).cloned();
    let Some(job) = job else {
        return Err(StudioError::new("That export is not running."));
    };
    if job.advance(Stage::Finishing, None).is_none() {
        // Already failed, cancelled, done, or being finished by another call.
        return Err(StudioError::new(job.failure_text()));
    }
    emit_progress(&app, &job);
    let result = match &job.mode {
        Mode::Pipe { exit } => finish_pipe(&app, &shared, &job, exit.clone()).await,
        Mode::Gif(plan) => finish_gif(&app, &shared, &job, plan).await,
    };
    // The job has ended one way or the other.
    lock(&shared.jobs).remove(&job_id);
    result
}

// ---------------------------------------------------------------------------
// Cancel and app exit
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_export_cancel(
    app: AppHandle,
    state: State<'_, StudioState>,
    job_id: String,
) -> StudioResult<()> {
    let shared = state.exports.shared();
    let job = lock(&shared.jobs).remove(&job_id);
    // The webview cancels after every failure, so a job that is already
    // gone is not an error.
    let Some(job) = job else {
        return Ok(());
    };
    end_job(
        &app,
        &shared,
        &job,
        Stage::Cancelled,
        "The export was cancelled.".to_string(),
    )
    .await;
    if let Mode::Pipe { exit } = &job.mode {
        // The watcher kills ffmpeg and deletes the partial file. A short
        // wait, so the file is gone when this call returns.
        let _ = tokio::time::timeout(Duration::from_secs(5), wait_exit(exit.clone())).await;
    }
    Ok(())
}

/// The file types `studio_reveal_export` shows: what an export writes.
const REVEALABLE_EXTENSIONS: [&str; 3] = ["mp4", "webm", "gif"];

/// True for a path the "Show in folder" button may hand to the file manager:
/// absolute, no `..`, no control characters, and an export file type.
fn is_revealable_path(path: &Path) -> bool {
    if !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir)) {
        return false;
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    if name.chars().any(|c| c.is_control()) {
        return false;
    }
    let extension = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    REVEALABLE_EXTENSIONS.contains(&extension.as_str())
}

/// "Show in folder" after an export: opens the system file manager with the
/// exported file selected. Only existing export files (mp4, webm, gif) are
/// accepted; the path is one argument, never a shell string.
#[tauri::command]
pub async fn studio_reveal_export(path: String) -> StudioResult<()> {
    let refused = || StudioError::new("Only an exported video can be shown in its folder.");
    if path.is_empty() || path.len() > 4096 || path.contains('\0') {
        return Err(refused());
    }
    let file = PathBuf::from(&path);
    if !is_revealable_path(&file) {
        return Err(refused());
    }
    let meta = std::fs::symlink_metadata(&file)
        .map_err(|_| StudioError::new("The exported file is no longer there."))?;
    if !meta.is_file() {
        return Err(refused());
    }
    spawn_file_manager(&file)
        .map_err(|e| StudioError::new(format!("The folder could not be opened: {e}")))
}

/// Called at app exit (see `studio::shutdown_blocking`): every job is
/// cancelled, its ffmpeg killed and its partial file deleted.
pub(crate) async fn shutdown(shared: SharedExports) {
    let jobs: Vec<Arc<Job>> = lock(&shared.jobs).drain().map(|(_, job)| job).collect();
    for job in &jobs {
        let previous = job.advance(Stage::Cancelled, Some("Backstage was closed.".to_string()));
        job.kill.notify_one();
        if job.is_gif() && previous == Some(Stage::Encoding) {
            if let Ok(mut sink) = job.sink.try_lock() {
                *sink = Sink::Closed;
            }
            job.release(&shared);
        }
    }
    // The tasks that own the ffmpeg processes kill them and release the jobs.
    let deadline = Instant::now() + Duration::from_secs(3);
    for job in &jobs {
        while !job.released.load(Ordering::SeqCst) && Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
}

#[cfg(test)]
#[path = "export/awake_tests.rs"]
mod awake_tests;

#[cfg(test)]
#[path = "export/reveal_tests.rs"]
mod reveal_tests;

#[cfg(test)]
#[path = "export/sound_tests.rs"]
mod sound_tests;

#[cfg(test)]
#[path = "export/sound_time_tests.rs"]
mod sound_time_tests;

#[cfg(test)] #[path = "export_tests.rs"] mod tests;

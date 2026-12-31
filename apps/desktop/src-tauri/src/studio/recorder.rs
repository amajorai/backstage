//! The recording session: one at a time, started only by
//! `studio_start_recording`, visible through the `studio-recording-status`
//! event stream for as long as it exists.
//!
//! Files while recording: each stretch between start or resume and pause or
//! stop is one segment `display-00N.ts` (MPEG-TS, H.264, constant frame
//! rate). MPEG-TS needs no finalization, so a killed ffmpeg or a crashed app
//! still leaves playable segments, and its 90 kHz clock stores 30 and 60 fps
//! frame times exactly (Matroska rounds them to whole milliseconds). At stop
//! the segments are joined with stream copy into `display.mp4` with the index
//! at the front, which every webview seeks frame by frame.
//!
//! Clock: source time 0 is the first frame of the first segment. ffmpeg tells
//! when that was through `-progress pipe:1`. At the first block that reports a
//! frame, "now minus out_time" is the moment of frame 0. The cursor tracker
//! gets the same instant for each segment, so video and cursor share a clock.
//!
//! ffmpeg is stopped by writing `q` to its stdin (the file is closed
//! properly); it is killed only when it does not end within the grace time.
//! On macOS its stdin carries the pictures, and the end of them stops it.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, ChildStdin, ChildStdout};

#[cfg(target_os = "macos")]
use super::capture::screen_stream::ScreenFeed;
use super::capture::{self, CaptureInfo, CaptureTarget, Encoder, EncoderCache, InputPlan, ResolvedTarget};
use super::cursor_tracker::CursorTracker;
use super::ffmpeg::{self, ffmpeg_command, ProgressParser, ReadyBinary, StderrTail, StdinMode};
use super::global_hotkeys::{self, GlobalHotkeys};
use super::media::{self, RecordingResult, ScreenSegment, VideoTrackSource};
use super::system_audio::{self, SystemAudioCapture};
use super::{lock, now_epoch_ms, uuid_v4, StudioError, StudioResult, StudioState};

mod finalize;
mod recover;
mod resume;
mod segment;
mod session;
mod start;

pub(crate) use recover::write_track_offset;
pub use recover::{RecoveredRecording, RecoveredTrack};
pub use session::*;
use finalize::*;
use resume::*;
use segment::*;
use start::*;

pub const RECORDING_STATUS_EVENT: &str = "studio-recording-status";

/// How long one way of capturing may take to deliver its first frame.
const FIRST_FRAME_TIMEOUT: Duration = Duration::from_secs(15);
/// How long ffmpeg gets to end after `q` before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(10);
/// The same at app exit, where the user is waiting for the window to close.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);
const STATUS_PERIOD: Duration = Duration::from_millis(500);
const FINALIZE_TIMEOUT: Duration = Duration::from_secs(900);

const CURSOR_FILE: &str = "cursor.json";
const DISPLAY_FILE: &str = "display.mp4";
const DISPLAY_PART_FILE: &str = "display.mp4.part";
const CONCAT_LIST_FILE: &str = "segments.ffconcat";

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StartRecordingOptions {
    pub target: CaptureTarget,
    pub fps: u32,
    /// The webview keeps the name and writes it into `project.json`. Rust
    /// only checks it; it never becomes a path or an ffmpeg argument.
    pub project_name: String,
    #[serde(default)]
    pub bake_cursor: Option<bool>,
    /// Record the sound the computer plays (Windows only; see `system_audio.rs`).
    #[serde(default)]
    pub system_audio: Option<bool>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecordingSession {
    pub session_id: String,
    pub project_id: String,
    pub project_dir: String,
    pub started_at_epoch_ms: f64,
    pub capture: CaptureInfo,
    /// True while system audio is being recorded for this session.
    pub system_audio: bool,
    /// Why system audio is not recorded although it was asked for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_audio_error: Option<String>,
    /// The system-wide pause and stop keys and whether each could be registered.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hotkeys: Option<GlobalHotkeys>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    pub phase: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<RecordingSession>,
    pub elapsed_ms: f64,
    pub dropped_frames: u64,
    /// Why the screen capture ended on its own, while the take waits paused.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capture_lost: Option<String>,
}

/// Deletes a project folder that this module created: a real directory (not
/// a link) that is a direct child of `<app_data>/recordings/`.
pub(crate) fn remove_project_dir(app: &AppHandle, dir: &Path) {
    let Ok(root) = super::recordings_root(app) else {
        return;
    };
    if dir.parent() != Some(root.as_path()) {
        return;
    }
    let is_real_dir = std::fs::symlink_metadata(dir)
        .map(|meta| meta.file_type().is_dir())
        .unwrap_or(false);
    if !is_real_dir {
        return;
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tauri::command]
pub async fn studio_start_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
    options: StartRecordingOptions,
) -> StudioResult<RecordingSession> {
    let shared = state.recorder.shared();
    // One session at a time: a second start is an error, never a second process.
    let mut control = shared.control.try_lock().map_err(|_| {
        StudioError::new("The recorder is busy with another request. Try again in a moment.")
    })?;
    if control.is_some() {
        return Err(StudioError::new(
            "A recording is already running. Stop it before you start another one.",
        ));
    }
    if options.fps != 30 && options.fps != 60 {
        return Err(StudioError::new("The frame rate must be 30 or 60."));
    }
    if options.project_name.len() > 512 || options.project_name.contains('\0') {
        return Err(StudioError::new("The project name is not valid."));
    }
    shared.abort_start.store(false, Ordering::SeqCst);

    capture::ensure_capture_allowed(&app)?;
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let target = capture::resolve_target(&app, &options.target)?;
    let bake_cursor = options.bake_cursor.unwrap_or(false);
    let plans = capture::input_plans(&target, options.fps, bake_cursor)?;

    // "starting" lasts until ffmpeg reports its first frame.
    publish(&shared, Phase::Starting, None);
    emit_status(&app, &shared);

    // The countdown is on screen by now, so the keys work before the first
    // frame too: a cancel or stop ends the start.
    let hotkeys = register_hotkeys(&app).await;

    let started = start_session(
        &app,
        &state.encoders,
        &shared,
        binary,
        target,
        plans,
        bake_cursor,
        options.system_audio.unwrap_or(false),
    )
    .await;
    match started {
        Ok(mut session) => {
            // The control lock is held, so a stop or cancel cannot run
            // between this and the session becoming visible.
            recover::write_note(&session, &options.project_name);
            session.info.hotkeys = hotkeys;
            let info = session.info.clone();
            publish(&shared, Phase::Recording, Some(&session));
            *control = Some(session);
            let generation = shared.generation.fetch_add(1, Ordering::SeqCst) + 1;
            emit_status(&app, &shared);
            spawn_ticker(app.clone(), shared.clone(), generation);
            Ok(info)
        }
        Err(error) => {
            unregister_hotkeys(&app).await;
            publish(&shared, Phase::Idle, None);
            emit_status(&app, &shared);
            Err(error)
        }
    }
}

// ---------------------------------------------------------------------------
// Pause and resume
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_pause_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<RecordingStatus> {
    let shared = state.recorder.shared();
    let mut control = shared.control.lock().await;
    let Some(session) = control.as_mut() else {
        return Err(StudioError::new("No recording is running."));
    };
    // Pause ends the current segment the same way stop does.
    if let Some(segment) = session.current.take() {
        let finished = end_segment(segment, STOP_GRACE).await;
        session.record_finished(finished);
    }
    publish(&shared, Phase::Paused, Some(&*session));
    Ok(emit_status(&app, &shared))
}

#[tauri::command]
pub async fn studio_resume_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<RecordingStatus> {
    let shared = state.recorder.shared();
    // Asked before the session is held: the answer comes from the main thread.
    let displays = capture::list_displays(&app).ok();
    let mut control = shared.control.lock().await;
    let Some(session) = control.as_mut() else {
        return Err(StudioError::new("No recording is running."));
    };
    if session.current.is_some() {
        return Ok(snapshot(&shared));
    }
    capture::ensure_capture_allowed(&app)?;
    // A refusal leaves the take paused, so Stop still saves it.
    session.plan = plan_for_resume(session, displays.as_deref())?;

    set_phase(&shared, Phase::Starting);
    emit_status(&app, &shared);

    let file_name = segment_file_name(session.segments.len() + 1);
    if let Some(tracker) = session.tracker.as_ref() {
        tracker.set_active(true);
    }
    let attempt = try_segment(
        &session.binary,
        &session.plan,
        session.encoder,
        session.width,
        session.height,
        &session.project_dir,
        &file_name,
        None,
    )
    .await;
    match attempt {
        Ok(segment) => {
            let base_ms = session.finished_ms();
            if let Some(tracker) = session.tracker.as_ref() {
                tracker.open_span(segment.first.instant, base_ms);
            }
            if let Some(audio) = session.system_audio.as_ref() {
                audio.open_span(segment.first.instant, base_ms);
            }
            session.current = Some(segment);
            publish(&shared, Phase::Recording, Some(&*session));
            Ok(emit_status(&app, &shared))
        }
        Err(failure) => {
            if let Some(tracker) = session.tracker.as_ref() {
                tracker.set_active(false);
            }
            publish(&shared, Phase::Paused, Some(&*session));
            emit_status(&app, &shared);
            let detail = match failure {
                StartFailure::Failed(message) => message,
                StartFailure::Aborted => String::new(),
            };
            Err(StudioError::new(format!("{RESUME_FAILED}\n{detail}")))
        }
    }
}

#[tauri::command]
pub async fn studio_stop_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<RecordingResult> {
    let shared = state.recorder.shared();
    let mut control = shared.control.lock().await;
    let Some(mut session) = control.take() else {
        return Err(StudioError::new("No recording is running."));
    };
    unregister_hotkeys(&app).await;
    publish(&shared, Phase::Stopping, Some(&session));
    emit_status(&app, &shared);

    if let Some(segment) = session.current.take() {
        let finished = end_segment(segment, STOP_GRACE).await;
        session.record_finished(finished);
    }
    publish(&shared, Phase::Stopping, Some(&session));

    let result = finalize(&mut session).await;

    // The session is over either way. After a failure the files stay in the
    // project folder (see the error text); nothing is recording any more.
    shared.generation.fetch_add(1, Ordering::SeqCst);
    publish(&shared, Phase::Idle, None);
    emit_status(&app, &shared);
    drop(control);
    result
}

// ---------------------------------------------------------------------------
// Cancel, status, app exit
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_cancel_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<()> {
    let shared = state.recorder.shared();
    // A start that is still waiting for its first frame gives up at once.
    shared.abort_start.store(true, Ordering::SeqCst);
    let mut control = shared.control.lock().await;
    shared.abort_start.store(false, Ordering::SeqCst);
    let Some(mut session) = control.take() else {
        return Ok(());
    };
    unregister_hotkeys(&app).await;
    publish(&shared, Phase::Stopping, Some(&session));
    emit_status(&app, &shared);

    // Nothing is kept, also when the folder cannot be deleted below.
    recover::remove_note(&session.project_dir);
    // So ffmpeg is killed right away.
    if let Some(segment) = session.current.take() {
        let RunningSegment {
            mut child,
            stop_by,
            reader,
            ..
        } = segment;
        let _ = child.kill().await;
        drop(stop_by);
        let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    }
    if let Some(tracker) = session.tracker.take() {
        let _ = tauri::async_runtime::spawn_blocking(move || tracker.finish(false)).await;
    }
    discard_system_audio(session.system_audio.take()).await;
    // Camera and microphone chunk files of this project may still be open;
    // an open file cannot be deleted on Windows.
    state.chunks.close_in_dir(&session.project_dir);
    remove_project_dir(&app, &session.project_dir);

    shared.generation.fetch_add(1, Ordering::SeqCst);
    publish(&shared, Phase::Idle, None);
    emit_status(&app, &shared);
    drop(control);
    Ok(())
}

#[tauri::command]
pub async fn studio_recording_status(state: State<'_, StudioState>) -> StudioResult<RecordingStatus> {
    Ok(snapshot(&state.recorder.shared))
}

/// Puts together the takes that an earlier run of Backstage left without a
/// project (see `recorder/recover.rs`). The webview writes their projects. A
/// take that cannot be recovered now is tried again at the next start.
#[tauri::command]
pub async fn studio_recover_recordings(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<Vec<RecoveredRecording>> {
    static RECOVERING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one_at_a_time = RECOVERING.lock().await;
    let lost = recover::lost_takes(&super::recordings_root(&app)?);
    if lost.is_empty() {
        return Ok(Vec::new());
    }
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let mut recovered = Vec::new();
    for (dir, note) in lost {
        match recover::recover(&binary, &dir, note).await {
            Ok(recording) => recovered.push(recording),
            Err(error) => eprintln!("[recorder] {} is not recovered: {error}", dir.display()),
        }
    }
    Ok(recovered)
}

/// Called at app exit (see `studio::shutdown_blocking`): ffmpeg gets `q` and
/// a short wait, then a kill, and the cursor track is written. The segments
/// stay in the project folder; the next start makes a project of them.
pub(crate) async fn shutdown(shared: SharedRecorder) {
    shared.abort_start.store(true, Ordering::SeqCst);
    let waited = tokio::time::timeout(Duration::from_secs(8), shared.control.lock()).await;
    let Ok(mut control) = waited else {
        // A command still holds the session. Its ffmpeg is killed when the
        // process ends (job object on Windows, `kill_on_drop` otherwise).
        return;
    };
    let Some(mut session) = control.take() else {
        return;
    };
    if let Some(segment) = session.current.take() {
        let finished = end_segment(segment, SHUTDOWN_GRACE).await;
        session.record_finished(finished);
    }
    if let Some(tracker) = session.tracker.take() {
        let _ = tauri::async_runtime::spawn_blocking(move || tracker.finish(true)).await;
    }
    // The track's header is written, so the file stays playable next to the
    // segments. The system-wide keys are freed with the process.
    let _ = finish_system_audio(session.system_audio.take(), None).await;
    shared.generation.fetch_add(1, Ordering::SeqCst);
    publish(&shared, Phase::Idle, None);
}
#[cfg(test)] #[path = "recorder_tests.rs"] mod tests;

//! Screenshots and overlay sessions.
//!
//! A session starts with `studio_screenshot_begin` (or the area shortcut):
//! the display under the pointer is grabbed into memory (purpose
//! "screenshot"), the session goes to the overlay as
//! `capture-overlay-session`, and the overlay is shown when it reports the
//! frame drawn (`studio_overlay_ready`), or after 400 ms at the latest. The
//! frozen frame is served as an uncompressed BMP from memory over the
//! `bscap` protocol (`capture_protocol.rs`), for the current session only.
//!
//! `studio_screenshot_commit` hides the overlay and hands the frame to
//! `screenshot_pipeline.rs`, which crops it, encodes a fast PNG, then copies
//! it to the clipboard and writes the file at the same time (Windows; macOS
//! and Linux copy from the written file), and emits
//! `capture-screenshot-taken`. Each step is timed, logged as
//! `[capture] <step> <ms> ms` and returned.
//!
//! A committed area is remembered (`capture_displays.rs`), so
//! `repeat_area` can take it again: a screenshot without the overlay, a
//! recording with the overlay's countdown.

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use super::capture::{ensure_capture_allowed, list_displays, CaptureDisplay, CaptureWindow, RectInput, RectPx};
use super::capture_displays::{self, SavedRect};
use super::capture_image::{crop_rect, BgraImage};
use super::capture_protocol::frame_url;
use super::capture_settings::load;
use super::capture_shortcuts;
use super::capture_windows::{self, OVERLAY_LABEL};
use super::screenshot_files::saved_screenshot;
use super::screenshot_pipeline::finish;
pub use super::screenshot_pipeline::ScreenshotResult;
use super::{
    capture_log, clipboard, elapsed_ms, file_manager, lock, screen_grab, studio_state, uuid_v4, StudioError, StudioResult, StudioState,
};

pub const OVERLAY_SESSION_EVENT: &str = "capture-overlay-session";

/// The overlay is shown this long after the session at the latest.
const SHOW_DEADLINE: Duration = Duration::from_millis(400);

#[derive(Deserialize, Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OverlayPurpose {
    Screenshot,
    Record,
}

#[derive(Deserialize, Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OverlayMode {
    Area,
    Window,
    Display,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OverlaySession {
    pub session_id: String,
    pub purpose: OverlayPurpose,
    pub mode: OverlayMode,
    pub display: CaptureDisplay,
    pub frame_url: Option<String>,
    pub windows: Vec<CaptureWindow>,
    /// Every display, for the picker's display buttons.
    pub displays: Vec<CaptureDisplay>,
    /// The area to start with at once, in physical pixels of the display
    /// (recording the last area again).
    pub start_rect: Option<RectPx>,
    pub grab_ms: f64,
}

/// The one overlay session there can be at a time.
struct Run {
    session: OverlaySession,
    /// The frozen frame (purpose "screenshot" only).
    frame: Option<Arc<BgraImage>>,
    started: Instant,
    ready: bool,
    shown: bool,
}

/// Kept in `StudioState`.
#[derive(Default)]
pub struct ScreenshotState {
    run: Mutex<Option<Run>>,
}

impl ScreenshotState {
    pub fn new() -> Self {
        Self::default()
    }
}

// ---------------------------------------------------------------------------
// Pure helpers (tested in `screenshot_tests.rs`)
// ---------------------------------------------------------------------------

/// The windows that reach into a display, front to back.
pub fn windows_on(display: &CaptureDisplay, windows: Vec<CaptureWindow>) -> Vec<CaptureWindow> {
    let (left, top) = (display.x as i64, display.y as i64);
    let right = left + display.width as i64;
    let bottom = top + display.height as i64;
    windows
        .into_iter()
        .filter(|w| {
            let (x, y) = (w.x as i64, w.y as i64);
            x + (w.width as i64) > left && x < right && y + (w.height as i64) > top && y < bottom
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/// Grabs a display on a blocking thread. Returns the frame and its time.
async fn grab(app: &AppHandle, display: &CaptureDisplay) -> StudioResult<(Arc<BgraImage>, f64)> {
    ensure_capture_allowed(app)?;
    let started = Instant::now();
    let target = display.clone();
    let image = tauri::async_runtime::spawn_blocking(move || screen_grab::grab_display(&target))
        .await
        .map_err(|e| StudioError::new(format!("The screen could not be captured: {e}")))??;
    let ms = elapsed_ms(started);
    capture_log("grab", ms);
    Ok((Arc::new(image), ms))
}

/// Windows of other apps on the display (Windows only; elsewhere the
/// overlay offers area and display).
async fn list_windows(app: &AppHandle, display: &CaptureDisplay) -> Vec<CaptureWindow> {
    #[cfg(target_os = "windows")]
    {
        let Ok(displays) = super::capture::list_displays(app) else {
            return Vec::new();
        };
        let all = tauri::async_runtime::spawn_blocking(move || super::capture::win::list_windows(&displays))
            .await
            .unwrap_or_default();
        windows_on(display, all)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, display);
        Vec::new()
    }
}

/// Starts an overlay session: a recording of an area or a display on the
/// display the user chose, everything else on the one under the pointer.
pub(crate) async fn begin_session(app: &AppHandle, purpose: OverlayPurpose, mode: OverlayMode) -> StudioResult<OverlaySession> {
    let display = match (purpose, mode) {
        (OverlayPurpose::Record, OverlayMode::Area | OverlayMode::Display) => capture_displays::recording_display(app)?,
        _ => capture_displays::display_under_cursor(app)?,
    };
    begin_session_on(app, purpose, mode, display, None).await
}

async fn begin_session_on(
    app: &AppHandle,
    purpose: OverlayPurpose,
    mode: OverlayMode,
    display: CaptureDisplay,
    start_rect: Option<RectPx>,
) -> StudioResult<OverlaySession> {
    let started = Instant::now();
    if studio_state(app)?.capture_windows.passthrough.load(Ordering::SeqCst) {
        return Err(StudioError::new(
            "The overlay is showing the area being recorded. Stop the recording first, or take a display screenshot.",
        ));
    }
    // A visible overlay of an earlier session must not end up in this grab.
    let overlay_up = app
        .get_webview_window(OVERLAY_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);
    if overlay_up {
        end_session(app);
        capture_windows::hide_overlay(app)?;
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let grab_frame = async {
        match purpose {
            OverlayPurpose::Screenshot => grab(app, &display).await.map(|(frame, ms)| (Some(frame), ms)),
            OverlayPurpose::Record => Ok((None, 0.0)),
        }
    };
    let (frame, windows, loaded) = tokio::join!(
        grab_frame,
        list_windows(app, &display),
        capture_windows::prepare_overlay(app, &display)
    );
    let (frame, grab_ms) = frame?;
    let loaded = loaded?;
    let session_id = uuid_v4();
    let session = OverlaySession {
        frame_url: frame.as_ref().map(|_| frame_url(&session_id)),
        session_id: session_id.clone(),
        purpose,
        mode,
        display,
        windows,
        displays: list_displays(app).unwrap_or_default(),
        start_rect,
        grab_ms,
    };
    *lock(&studio_state(app)?.screenshots.run) = Some(Run {
        session: session.clone(),
        frame,
        started,
        ready: false,
        shown: false,
    });
    if loaded {
        let _ = app.emit_to(OVERLAY_LABEL, OVERLAY_SESSION_EVENT, &session);
    }
    capture_log("session-sent", elapsed_ms(started));
    let handle = app.clone();
    tauri::async_runtime::spawn(async move { deliver(handle, session_id, !loaded).await });
    Ok(session)
}

/// Watches a session until the overlay is ready: shows the overlay at the
/// deadline, and for an overlay that was still loading (`cold`) sends the
/// session again every 150 ms once its page is loaded, because its
/// listener may not have been there for the first one.
async fn deliver(app: AppHandle, session_id: String, cold: bool) {
    let started = Instant::now();
    let mut last_sent: Option<Instant> = None;
    while started.elapsed() < Duration::from_secs(5) {
        tokio::time::sleep(Duration::from_millis(50)).await;
        let Ok(studio) = studio_state(&app) else {
            return;
        };
        let (session, show_now) = {
            let mut run = lock(&studio.screenshots.run);
            let Some(run) = run.as_mut().filter(|run| run.session.session_id == session_id) else {
                return;
            };
            if run.ready {
                return;
            }
            let show_now = !run.shown && run.started.elapsed() >= SHOW_DEADLINE;
            run.shown |= show_now;
            (run.session.clone(), show_now.then_some(run.started))
        };
        if let Some(run_started) = show_now {
            if capture_windows::show_overlay(&app).is_ok() {
                capture_log("overlay-visible-at-deadline", elapsed_ms(run_started));
            }
        }
        let due = last_sent.map(|at| at.elapsed() >= Duration::from_millis(150)).unwrap_or(true);
        if cold && due && capture_windows::overlay_loaded(&app) {
            let _ = app.emit_to(OVERLAY_LABEL, OVERLAY_SESSION_EVENT, &session);
            last_sent = Some(Instant::now());
        }
    }
}

/// Ends the session, if any, and drops its frame.
pub(crate) fn end_session(app: &AppHandle) {
    if let Some(studio) = app.try_state::<StudioState>() {
        lock(&studio.screenshots.run).take();
    }
}

/// The frame of the current session, for the protocol.
pub(crate) fn current_frame(app: &AppHandle, session_id: &str) -> Option<Arc<BgraImage>> {
    let studio = app.try_state::<StudioState>()?;
    let run = lock(&studio.screenshots.run);
    run.as_ref()
        .filter(|run| run.session.session_id == session_id)
        .and_then(|run| run.frame.clone())
}

// ---------------------------------------------------------------------------
// Screenshots without the overlay
// ---------------------------------------------------------------------------

/// The display shortcut and `studio_screenshot_display` take the whole display
/// under the pointer, no overlay.
pub(crate) async fn take_display_screenshot(app: &AppHandle) -> StudioResult<ScreenshotResult> {
    let started = Instant::now();
    let display = capture_displays::display_under_cursor(app)?;
    let (frame, grab_ms) = grab(app, &display).await?;
    finish(app, frame, None, grab_ms, started).await
}

/// Takes the last area again, on the display it was on. Without one (or when
/// that display is unplugged) the area picker opens.
pub(crate) async fn repeat_area(app: &AppHandle, purpose: OverlayPurpose) -> StudioResult<()> {
    let started = Instant::now();
    let Some((display, rect)) = capture_displays::last_area(app)? else {
        begin_session(app, purpose, OverlayMode::Area).await?;
        return Ok(());
    };
    if purpose == OverlayPurpose::Record {
        begin_session_on(app, purpose, OverlayMode::Area, display, Some(rect)).await?;
        return Ok(());
    }
    let (frame, grab_ms) = grab(app, &display).await?;
    let input = RectInput {
        x: f64::from(rect.x),
        y: f64::from(rect.y),
        width: f64::from(rect.width),
        height: f64::from(rect.height),
    };
    let crop = crop_rect(&input, display.width, display.height, frame.width, frame.height);
    finish(app, frame, crop, grab_ms, started).await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_screenshot_begin(app: AppHandle, purpose: OverlayPurpose, mode: OverlayMode) -> StudioResult<OverlaySession> {
    begin_session(&app, purpose, mode).await
}

/// The area picker's display buttons: the same pick on another display. For
/// a recording the display is remembered.
#[tauri::command]
pub async fn studio_overlay_display(app: AppHandle, session_id: String, display_id: String) -> StudioResult<()> {
    let (purpose, mode) = {
        let studio = studio_state(&app)?;
        let run = lock(&studio.screenshots.run);
        match run.as_ref().filter(|run| run.session.session_id == session_id) {
            Some(run) => (run.session.purpose, run.session.mode),
            None => return Err(StudioError::new("That selection has ended. Start it again.")),
        }
    };
    let display = list_displays(&app)?
        .into_iter()
        .find(|display| display.id == display_id)
        .ok_or_else(|| StudioError::new("That display is not connected any more. Pick another one."))?;
    if purpose == OverlayPurpose::Record && mode != OverlayMode::Window {
        capture_displays::choose(&app, Some(&display.id))?;
    }
    begin_session_on(&app, purpose, mode, display, None).await?;
    Ok(())
}

#[tauri::command]
pub async fn studio_overlay_ready(app: AppHandle, session_id: String) -> StudioResult<()> {
    let first_show = {
        let studio = studio_state(&app)?;
        let mut run = lock(&studio.screenshots.run);
        match run.as_mut().filter(|run| run.session.session_id == session_id) {
            Some(run) => {
                run.ready = true;
                let first = !run.shown;
                run.shown = true;
                first.then_some(run.started)
            }
            // A late answer for a session that has ended: nothing to show.
            None => return Ok(()),
        }
    };
    if let Some(started) = first_show {
        capture_windows::show_overlay(&app)?;
        capture_log("shortcut-to-overlay", elapsed_ms(started));
    }
    Ok(())
}

#[tauri::command]
pub async fn studio_screenshot_commit(app: AppHandle, session_id: String, rect: RectInput) -> StudioResult<ScreenshotResult> {
    let started = Instant::now();
    let run = {
        let studio = studio_state(&app)?;
        let mut current = lock(&studio.screenshots.run);
        if current.as_ref().map(|run| run.session.session_id != session_id).unwrap_or(true) {
            return Err(StudioError::new("That selection has ended. Take the screenshot again."));
        }
        current.take()
    };
    capture_windows::hide_overlay(&app)?;
    let run = run.ok_or_else(|| StudioError::new("That selection has ended. Take the screenshot again."))?;
    let frame = run
        .frame
        .ok_or_else(|| StudioError::new("This selection is for a recording, not a screenshot."))?;
    let display = &run.session.display;
    let crop = crop_rect(&rect, display.width, display.height, frame.width, frame.height)
        .ok_or_else(|| StudioError::new("The selected area is empty."))?;
    // The overlay is hidden by now, so it cannot show what went wrong.
    let result = finish(&app, frame, Some(crop), run.session.grab_ms, started)
        .await
        .inspect_err(|error| capture_shortcuts::report_problem(&app, error))?;
    let whole = rect.width >= f64::from(display.width) && rect.height >= f64::from(display.height);
    if run.session.mode != OverlayMode::Window && !whole {
        let area = SavedRect {
            x: rect.x.round() as i32,
            y: rect.y.round() as i32,
            width: rect.width.round() as u32,
            height: rect.height.round() as u32,
        };
        capture_displays::remember_area(&app, display, area);
    }
    Ok(result)
}

#[tauri::command]
pub async fn studio_screenshot_cancel(app: AppHandle, session_id: String) -> StudioResult<()> {
    let hide = {
        let studio = studio_state(&app)?;
        let mut run = lock(&studio.screenshots.run);
        match run.as_ref() {
            Some(current) if current.session.session_id == session_id => {
                run.take();
                true
            }
            // A newer session owns the overlay now.
            Some(_) => false,
            None => true,
        }
    };
    if hide {
        capture_windows::hide_overlay(&app)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn studio_screenshot_display(app: AppHandle) -> StudioResult<ScreenshotResult> {
    take_display_screenshot(&app).await
}

#[tauri::command]
pub async fn studio_screenshot_delete(app: AppHandle, path: String) -> StudioResult<()> {
    let folder = load(&app).save_folder;
    let file = saved_screenshot(&app, folder.as_deref(), &path)?;
    std::fs::remove_file(&file).map_err(|e| StudioError::new(format!("The screenshot could not be deleted: {e}")))
}

#[tauri::command]
pub async fn studio_screenshot_reveal(app: AppHandle, path: String) -> StudioResult<()> {
    let folder = load(&app).save_folder;
    let file = saved_screenshot(&app, folder.as_deref(), &path)?;
    file_manager::spawn_file_manager(&file).map_err(|e| StudioError::new(format!("The folder could not be opened: {e}")))
}

#[tauri::command]
pub async fn studio_screenshot_copy(app: AppHandle, path: String) -> StudioResult<()> {
    let folder = load(&app).save_folder;
    let file = saved_screenshot(&app, folder.as_deref(), &path)?;
    tauri::async_runtime::spawn_blocking(move || clipboard::copy_saved_file(&file))
        .await
        .map_err(|e| StudioError::new(format!("The screenshot could not be copied: {e}")))?
        .map_err(StudioError::new)
}

#[cfg(test)]
#[path = "screenshot_tests.rs"]
mod tests;

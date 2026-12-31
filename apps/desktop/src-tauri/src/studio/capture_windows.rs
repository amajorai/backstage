//! The two capture windows: the toolbar (`capture-hud`) and the selection
//! overlay (`capture-overlay`). Both load `capture.html` (routed by the
//! hash), are borderless, transparent, always on top, out of the taskbar,
//! hidden until asked for and content protected while `hideFromCapture` is
//! on. They are created hidden 1.5 s after startup (prewarm), or on demand
//! when a command comes first, and closed when `main` is destroyed so the
//! app can exit.
//!
//! Placement is in physical desktop pixels; macOS places windows in points,
//! so there the rectangle is divided by the display's scale factor first.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use super::capture::{CaptureDisplay, RectPx};
use super::{capture_displays, capture_log, capture_settings, elapsed_ms, lock, screenshot, studio_state, StudioError, StudioResult, StudioState};

pub const HUD_LABEL: &str = "capture-hud";
pub const OVERLAY_LABEL: &str = "capture-overlay";
pub const HUD_VISIBILITY_EVENT: &str = "capture-hud-visibility";

const PREWARM_DELAY: Duration = Duration::from_millis(1500);
/// Size of the toolbar before the webview first asks for one (logical px).
const DEFAULT_HUD_SIZE: (f64, f64) = (640.0, 72.0);
/// Distance of a bottom-center toolbar from the work-area bottom (logical px).
const BOTTOM_CENTER_GAP: f64 = 96.0;
/// Distance of a bottom-right card from the work-area edges (logical px).
const BOTTOM_RIGHT_GAP: f64 = 24.0;

#[derive(Deserialize, Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum HudAnchor {
    BottomCenter,
    BottomRight,
}

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HudVisibility {
    pub visible: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Hud,
    Overlay,
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Kind::Hud => HUD_LABEL,
            Kind::Overlay => OVERLAY_LABEL,
        }
    }

    fn url(self) -> &'static str {
        match self {
            Kind::Hud => "capture.html#hud",
            Kind::Overlay => "capture.html#overlay",
        }
    }
}

struct HudPlacement {
    anchor: HudAnchor,
    width: f64,
    height: f64,
    /// Where this module last put the toolbar (physical px). A different
    /// position while visible means the user dragged it.
    placed_at: Option<(i32, i32)>,
}

impl Default for HudPlacement {
    fn default() -> Self {
        Self { anchor: HudAnchor::BottomCenter, width: DEFAULT_HUD_SIZE.0, height: DEFAULT_HUD_SIZE.1, placed_at: None }
    }
}

/// Kept in `StudioState`.
#[derive(Default)]
pub struct CaptureWindowState {
    build: tokio::sync::Mutex<()>,
    hud: Mutex<HudPlacement>,
    overlay_rect: Mutex<Option<RectPx>>,
    overlay_loaded: AtomicBool,
    /// True while the overlay lets clicks through (a region recording's outline).
    pub(crate) passthrough: AtomicBool,
    closing: AtomicBool,
}

impl CaptureWindowState {
    pub fn new() -> Self {
        Self::default()
    }
}

// ---------------------------------------------------------------------------
// Pure placement (tested in `capture_windows_tests.rs`)
// ---------------------------------------------------------------------------

/// Top-left corner of a toolbar of `width` x `height` physical px in a work
/// area, for an anchor. Gaps are logical px times `scale`.
pub fn hud_position(work: &RectPx, scale: f64, anchor: HudAnchor, width: u32, height: u32) -> (i32, i32) {
    let scale = if scale > 0.0 { scale } else { 1.0 };
    let right = work.x as i64 + work.width as i64;
    let bottom = work.y as i64 + work.height as i64;
    let (x, y) = match anchor {
        HudAnchor::BottomCenter => (
            work.x as i64 + (work.width as i64 - width as i64) / 2,
            bottom - height as i64 - (BOTTOM_CENTER_GAP * scale).round() as i64,
        ),
        HudAnchor::BottomRight => {
            let gap = (BOTTOM_RIGHT_GAP * scale).round() as i64;
            (right - width as i64 - gap, bottom - height as i64 - gap)
        }
    };
    // Never above or left of the work area, even for a toolbar larger than it.
    (x.max(work.x as i64) as i32, y.max(work.y as i64) as i32)
}

/// Logical px from the webview, kept in a sane range.
pub fn clamp_logical(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(40.0, 4096.0)
    } else {
        40.0
    }
}

/// True when a window at `now` is no longer where it was put.
pub fn moved_by_user(placed_at: Option<(i32, i32)>, now: (i32, i32)) -> bool {
    placed_at
        .map(|(x, y)| (x - now.0).abs() > 4 || (y - now.1).abs() > 4)
        .unwrap_or(false)
}

// ---------------------------------------------------------------------------
// Windows: create, place, show
// ---------------------------------------------------------------------------

/// The window, built (hidden) when it does not exist yet.
async fn ensure_window(app: &AppHandle, kind: Kind) -> StudioResult<WebviewWindow> {
    if let Some(window) = app.get_webview_window(kind.label()) {
        return Ok(window);
    }
    let studio = studio_state(app)?;
    let windows = &studio.capture_windows;
    let _build = windows.build.lock().await;
    if let Some(window) = app.get_webview_window(kind.label()) {
        return Ok(window);
    }
    if windows.closing.load(Ordering::SeqCst) {
        return Err(StudioError::new("Backstage is closing."));
    }
    let hide = capture_settings::load(app).hide_from_capture;
    let (width, height) = DEFAULT_HUD_SIZE;
    let builder = WebviewWindowBuilder::new(app, kind.label(), WebviewUrl::App(kind.url().into()))
        .title("Backstage capture")
        .inner_size(width, height)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .visible(false)
        .focused(false)
        .content_protected(hide)
        .on_page_load(move |window, payload| {
            if window.label() != OVERLAY_LABEL {
                return;
            }
            if let Some(studio) = window.app_handle().try_state::<StudioState>() {
                let loaded = payload.event() == PageLoadEvent::Finished;
                studio.capture_windows.overlay_loaded.store(loaded, Ordering::SeqCst);
            }
        });
    #[cfg(target_os = "macos")]
    let builder = builder.visible_on_all_workspaces(true);
    let window = builder.build()?;
    #[cfg(target_os = "macos")]
    leave_out_of_recordings(&window, hide);
    let for_events = window.clone();
    window.on_window_event(move |event| on_window_event(&for_events, kind, event));
    Ok(window)
}

/// macOS ignores the content protection of a window, so recordings get the
/// numbers of these windows and leave them out.
#[cfg(target_os = "macos")]
fn leave_out_of_recordings(window: &WebviewWindow, hide: bool) {
    use super::capture::screen_stream::{add_own_window, hide_own_windows, window_number};
    hide_own_windows(hide);
    let for_main = window.clone();
    let _ = window.app_handle().run_on_main_thread(move || {
        // SAFETY: the window's own NSWindow, on the main thread.
        let number = for_main.ns_window().ok().and_then(|window| unsafe { window_number(window) });
        if let Some(number) = number {
            add_own_window(number);
        }
    });
}

/// Closing a capture window only hides it (and ends an overlay session); a
/// destroyed one forgets its placement so the next one starts clean.
fn on_window_event(window: &WebviewWindow, kind: Kind, event: &WindowEvent) {
    let app = window.app_handle();
    let Some(studio) = app.try_state::<StudioState>() else {
        return;
    };
    let windows = &studio.capture_windows;
    match event {
        WindowEvent::CloseRequested { api, .. } if !windows.closing.load(Ordering::SeqCst) => {
            api.prevent_close();
            let _ = window.hide();
            match kind {
                Kind::Hud => {
                    let _ = app.emit(HUD_VISIBILITY_EVENT, HudVisibility { visible: false });
                }
                Kind::Overlay => screenshot::end_session(app),
            }
        }
        WindowEvent::Destroyed => match kind {
            Kind::Hud => lock(&windows.hud).placed_at = None,
            Kind::Overlay => {
                *lock(&windows.overlay_rect) = None;
                windows.overlay_loaded.store(false, Ordering::SeqCst);
                windows.passthrough.store(false, Ordering::SeqCst);
            }
        },
        _ => {}
    }
}

/// Moves and sizes a window to a physical rectangle. On Windows the move
/// comes first and again last: moving onto a display with another DPI
/// rescales the window, and the size set in between is the final one.
fn place(window: &WebviewWindow, rect: &RectPx, scale: f64) -> StudioResult<()> {
    #[cfg(target_os = "macos")]
    {
        let s = if scale > 0.0 { scale } else { 1.0 };
        window.set_size(tauri::LogicalSize::new(rect.width as f64 / s, rect.height as f64 / s))?;
        window.set_position(tauri::LogicalPosition::new(rect.x as f64 / s, rect.y as f64 / s))?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = scale;
        let position = tauri::PhysicalPosition::new(rect.x, rect.y);
        window.set_position(position)?;
        window.set_size(tauri::PhysicalSize::new(rect.width, rect.height))?;
        window.set_position(position)?;
    }
    Ok(())
}

/// Shows a window, taking keyboard focus only when asked.
fn show(window: &WebviewWindow, focus: bool) -> StudioResult<()> {
    if focus {
        window.show()?;
        window.set_focus()?;
    } else {
        // Not focusable while it appears, so the app the user works in
        // keeps the keyboard; focusable again for clicks into the toolbar.
        window.set_focusable(false)?;
        window.show()?;
        window.set_focusable(true)?;
    }
    Ok(())
}

/// Work area and scale of the monitor under the pointer.
fn work_area_under_cursor(app: &AppHandle) -> StudioResult<(RectPx, f64)> {
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|point| app.monitor_from_point(point.x, point.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or_else(|| StudioError::new("No display was found."))?;
    let area = monitor.work_area();
    let rect = RectPx {
        x: area.position.x,
        y: area.position.y,
        width: area.size.width,
        height: area.size.height,
    };
    Ok((rect, monitor.scale_factor()))
}

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------

async fn show_hud(app: &AppHandle, focus: bool) -> StudioResult<()> {
    let window = ensure_window(app, Kind::Hud).await?;
    let studio = studio_state(app)?;
    let windows = &studio.capture_windows;
    let (anchor, width, height, placed_at) = {
        let hud = lock(&windows.hud);
        (hud.anchor, hud.width, hud.height, hud.placed_at)
    };
    let visible = window.is_visible().unwrap_or(false);
    let now = window.outer_position().map(|p| (p.x, p.y)).ok();
    let dragged = visible && now.map(|now| moved_by_user(placed_at, now)).unwrap_or(false);
    if dragged {
        window.set_size(tauri::LogicalSize::new(width, height))?;
    } else {
        let (work, scale) = work_area_under_cursor(app)?;
        let size = ((width * scale).round() as u32, (height * scale).round() as u32);
        let (x, y) = hud_position(&work, scale, anchor, size.0, size.1);
        place(&window, &RectPx { x, y, width: size.0, height: size.1 }, scale)?;
        lock(&windows.hud).placed_at = Some((x, y));
    }
    if !visible {
        show(&window, focus)?;
    } else if focus {
        window.set_focus()?;
    }
    let _ = app.emit(HUD_VISIBILITY_EVENT, HudVisibility { visible: true });
    Ok(())
}

fn hide_hud(app: &AppHandle) -> StudioResult<()> {
    if let Some(window) = app.get_webview_window(HUD_LABEL) {
        window.hide()?;
    }
    let _ = app.emit(HUD_VISIBILITY_EVENT, HudVisibility { visible: false });
    Ok(())
}

/// The toggle shortcut: hides a visible toolbar, otherwise shows it where
/// and as large as the webview last asked for, without taking focus.
pub(crate) async fn toggle_hud(app: &AppHandle) -> StudioResult<()> {
    let started = Instant::now();
    let visible = app
        .get_webview_window(HUD_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);
    if visible {
        hide_hud(app)?;
    } else {
        show_hud(app, false).await?;
    }
    capture_log("toolbar-toggle", elapsed_ms(started));
    Ok(())
}

#[tauri::command]
pub async fn studio_hud_show(app: AppHandle, anchor: HudAnchor, width: f64, height: f64, focus: bool) -> StudioResult<()> {
    let started = Instant::now();
    {
        let studio = studio_state(&app)?;
        let mut hud = lock(&studio.capture_windows.hud);
        hud.anchor = anchor;
        hud.width = clamp_logical(width);
        hud.height = clamp_logical(height);
    }
    show_hud(&app, focus).await?;
    capture_log("toolbar-show", elapsed_ms(started));
    Ok(())
}

#[tauri::command]
pub async fn studio_hud_hide(app: AppHandle) -> StudioResult<()> {
    hide_hud(&app)
}

// ---------------------------------------------------------------------------
// Overlay
// ---------------------------------------------------------------------------

/// Builds the overlay when needed and puts it (still hidden) over a display,
/// taking clicks. Returns whether its page has finished loading, i.e.
/// whether it hears an event emitted now.
pub(crate) async fn prepare_overlay(app: &AppHandle, display: &CaptureDisplay) -> StudioResult<bool> {
    let window = ensure_window(app, Kind::Overlay).await?;
    let studio = studio_state(app)?;
    let windows = &studio.capture_windows;
    let rect = RectPx {
        x: display.x,
        y: display.y,
        width: display.width,
        height: display.height,
    };
    if lock(&windows.overlay_rect).as_ref() != Some(&rect) {
        place(&window, &rect, display.scale_factor)?;
        *lock(&windows.overlay_rect) = Some(rect);
    }
    if windows.passthrough.swap(false, Ordering::SeqCst) {
        window.set_ignore_cursor_events(false)?;
    }
    Ok(windows.overlay_loaded.load(Ordering::SeqCst))
}

pub(crate) fn overlay_loaded(app: &AppHandle) -> bool {
    app.try_state::<StudioState>()
        .map(|studio| studio.capture_windows.overlay_loaded.load(Ordering::SeqCst))
        .unwrap_or(false)
}

pub(crate) fn show_overlay(app: &AppHandle) -> StudioResult<()> {
    let window = app
        .get_webview_window(OVERLAY_LABEL)
        .ok_or_else(|| StudioError::new("The selection overlay is not open."))?;
    show(&window, true)
}

/// Hides the overlay and makes it take clicks again for the next session.
pub(crate) fn hide_overlay(app: &AppHandle) -> StudioResult<()> {
    let Some(window) = app.get_webview_window(OVERLAY_LABEL) else {
        return Ok(());
    };
    window.hide()?;
    let was_passthrough = app
        .try_state::<StudioState>()
        .map(|studio| studio.capture_windows.passthrough.swap(false, Ordering::SeqCst))
        .unwrap_or(false);
    if was_passthrough {
        window.set_ignore_cursor_events(false)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn studio_overlay_set_passthrough(app: AppHandle, passthrough: bool) -> StudioResult<()> {
    let window = app
        .get_webview_window(OVERLAY_LABEL)
        .ok_or_else(|| StudioError::new("The selection overlay is not open."))?;
    window.set_ignore_cursor_events(passthrough)?;
    studio_state(&app)?.capture_windows.passthrough.store(passthrough, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn studio_overlay_hide(app: AppHandle) -> StudioResult<()> {
    screenshot::end_session(&app);
    hide_overlay(&app)
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

/// Applies `hideFromCapture` to both windows at once.
pub(crate) fn set_hide_from_capture(app: &AppHandle, hide: bool) {
    #[cfg(target_os = "macos")]
    super::capture::screen_stream::hide_own_windows(hide);
    for label in [HUD_LABEL, OVERLAY_LABEL] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_content_protected(hide);
        }
    }
}

/// Creates both windows hidden 1.5 s after startup, so the first shortcut
/// or toolbar toggle finds them loaded.
pub fn prewarm(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PREWARM_DELAY).await;
        if app.get_webview_window("main").is_none() {
            return;
        }
        let started = Instant::now();
        for kind in [Kind::Hud, Kind::Overlay] {
            if let Err(error) = ensure_window(&app, kind).await {
                eprintln!("[capture] prewarm of {} failed: {error}", kind.label());
                return;
            }
        }
        // Park the overlay on the display under the pointer: the first session needs no move.
        if let Ok(display) = capture_displays::display_under_cursor(&app) {
            let _ = prepare_overlay(&app, &display).await;
        }
        capture_log("prewarm", elapsed_ms(started));
    });
}

/// `main` is gone: close both capture windows for good, so the app exits.
pub fn close_all(app: &AppHandle) {
    if let Some(studio) = app.try_state::<StudioState>() {
        studio.capture_windows.closing.store(true, Ordering::SeqCst);
    }
    screenshot::end_session(app);
    for label in [HUD_LABEL, OVERLAY_LABEL] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.destroy();
        }
    }
}

#[cfg(test)]
#[path = "capture_windows_tests.rs"]
mod tests;

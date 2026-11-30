//! Capture sources and capabilities: displays, windows, permission, the
//! ffmpeg input arguments per platform, and the choice of the H.264 encoder.
//!
//! Coordinates: everything that leaves this module (`CaptureDisplay`,
//! `CaptureWindow`, `CaptureInfo.rect`) is in physical desktop pixels.
//! On Windows the app process is per-monitor DPI aware (Tauri/tao sets that
//! at start), so user32 and DXGI report physical pixels. `win::
//! ensure_thread_dpi_awareness` sets the same on the calling thread anyway,
//! so the numbers do not depend on that detail.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::cursor_tracker::PointerRect;
use super::ffmpeg::{ffmpeg_command, run_to_end, StdinMode};
use super::{lock, StudioError, StudioResult};

/// Set to false to follow the task file to the letter (ddagrab for whole
/// displays only, gdigrab for regions and windows). True uses ddagrab's own
/// crop (`video_size`, `offset_x`, `offset_y`) for regions and windows that
/// lie inside one display of the default adapter, which is far cheaper than
/// gdigrab. gdigrab stays the fallback in every case.
#[cfg(target_os = "windows")]
const DDAGRAB_FOR_REGIONS: bool = true;

/// False: ddagrab is used for the primary display only and every other
/// display is captured with gdigrab by desktop coordinates (the coordinator's
/// rule of 28 Nov, until the output index mapping is measured on a PC with
/// more than one monitor). True: ddagrab for every display of the default
/// adapter whose DXGI output index was found by matching desktop rectangles.
#[cfg(target_os = "windows")]
const DDAGRAB_ON_SECONDARY_DISPLAYS: bool = false;

/// gdigrab cannot hold 60 fps at large sizes (measured about 41 fps at
/// 2560x1440), so a recording that falls back to it is made at 30 fps.
#[cfg(target_os = "windows")]
const GDIGRAB_MAX_FPS: u32 = 30;

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CaptureDisplay {
    pub id: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CaptureWindow {
    pub id: String,
    pub title: String,
    pub app_name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub display_id: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CaptureCapabilities {
    pub screen: bool,
    pub window: bool,
    pub region: bool,
    pub system_audio: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub permission: &'static str,
}

#[derive(Deserialize, Clone, Debug)]
pub struct RectInput {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum CaptureTarget {
    Display {
        #[serde(rename = "displayId")]
        display_id: String,
    },
    Region {
        #[serde(rename = "displayId")]
        display_id: String,
        rect: RectInput,
    },
    Window {
        #[serde(rename = "windowId")]
        window_id: String,
    },
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct RectPx {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// `CaptureInfo` of `studio/types.ts`.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CaptureInfo {
    /// "screen", "window" or "region".
    pub mode: &'static str,
    pub rect: RectPx,
    pub scale_factor: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub monitor_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_title: Option<String>,
}

// ---------------------------------------------------------------------------
// Displays
// ---------------------------------------------------------------------------

pub(crate) fn list_displays(app: &AppHandle) -> StudioResult<Vec<CaptureDisplay>> {
    let monitors = app
        .available_monitors()
        .map_err(|e| StudioError::new(format!("Cannot list the displays: {e}")))?;
    let primary_key = app.primary_monitor().ok().flatten().map(|monitor| {
        (
            monitor.position().x,
            monitor.position().y,
            monitor.size().width,
            monitor.size().height,
        )
    });
    let mut displays: Vec<CaptureDisplay> = Vec::with_capacity(monitors.len());
    for (index, monitor) in monitors.iter().enumerate() {
        let position = monitor.position();
        let size = monitor.size();
        let name = monitor
            .name()
            .cloned()
            .unwrap_or_else(|| format!("Display {}", index + 1));
        let key = (position.x, position.y, size.width, size.height);
        displays.push(CaptureDisplay {
            // Stable while the monitor layout stays the same: name plus position.
            id: format!("{}@{},{}", name, position.x, position.y),
            name,
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
            scale_factor: monitor.scale_factor(),
            is_primary: primary_key == Some(key),
        });
    }
    if !displays.iter().any(|display| display.is_primary) {
        let index = displays
            .iter()
            .position(|display| display.x == 0 && display.y == 0)
            .unwrap_or(0);
        if let Some(display) = displays.get_mut(index) {
            display.is_primary = true;
        }
    }
    Ok(displays)
}

/// The display that holds the largest part of a rectangle.
#[allow(dead_code)]
fn display_for_rect(
    displays: &[CaptureDisplay],
    left: i64,
    top: i64,
    right: i64,
    bottom: i64,
) -> Option<CaptureDisplay> {
    let mut best: Option<(i64, &CaptureDisplay)> = None;
    for display in displays {
        let d_left = display.x as i64;
        let d_top = display.y as i64;
        let d_right = d_left + display.width as i64;
        let d_bottom = d_top + display.height as i64;
        let overlap_w = right.min(d_right) - left.max(d_left);
        let overlap_h = bottom.min(d_bottom) - top.max(d_top);
        if overlap_w <= 0 || overlap_h <= 0 {
            continue;
        }
        let area = overlap_w * overlap_h;
        if best.map(|(best_area, _)| area > best_area).unwrap_or(true) {
            best = Some((area, display));
        }
    }
    best.map(|(_, display)| display.clone())
}

// ---------------------------------------------------------------------------
// Capabilities and permission
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
fn platform_capabilities(_app: &AppHandle) -> CaptureCapabilities {
    CaptureCapabilities {
        screen: true,
        window: true,
        region: true,
        // WASAPI loopback (`system_audio.rs`). macOS and Linux have none here.
        system_audio: true,
        reason: None,
        permission: "granted",
    }
}

#[cfg(target_os = "macos")]
fn platform_capabilities(app: &AppHandle) -> CaptureCapabilities {
    let permission = if mac::preflight() {
        "granted"
    } else if mac::was_asked(app) {
        "denied"
    } else {
        "unknown"
    };
    CaptureCapabilities {
        screen: true,
        window: false,
        region: true,
        system_audio: false,
        reason: None,
        permission,
    }
}

/// The X11 display name from `DISPLAY`, when it looks like one. Only this
/// checked value ever reaches the ffmpeg command line.
#[cfg(target_os = "linux")]
fn x11_display() -> Option<String> {
    let value = std::env::var("DISPLAY").ok()?;
    let ok = !value.is_empty()
        && value.len() <= 64
        && value.contains(':')
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == ':' || c == '.' || c == '-' || c == '_');
    if ok {
        Some(value)
    } else {
        None
    }
}

#[cfg(target_os = "linux")]
fn platform_capabilities(_app: &AppHandle) -> CaptureCapabilities {
    let wayland = std::env::var_os("WAYLAND_DISPLAY")
        .map(|value| !value.is_empty())
        .unwrap_or(false)
        || std::env::var("XDG_SESSION_TYPE")
            .map(|value| value.eq_ignore_ascii_case("wayland"))
            .unwrap_or(false);
    // On a Wayland session the X server is XWayland, which shows x11grab a
    // black screen. That is not a working X11 for capture.
    let reason = if wayland {
        Some(
            "Screen recording does not work on a Wayland session yet. \
             Log in with an X11 (Xorg) session to record the screen."
                .to_string(),
        )
    } else if x11_display().is_none() {
        Some("No X11 display was found (DISPLAY is not set), so the screen cannot be recorded.".to_string())
    } else {
        None
    };
    let screen = reason.is_none();
    CaptureCapabilities {
        screen,
        window: false,
        region: screen,
        system_audio: false,
        reason,
        permission: "granted",
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
fn platform_capabilities(_app: &AppHandle) -> CaptureCapabilities {
    CaptureCapabilities {
        screen: false,
        window: false,
        region: false,
        system_audio: false,
        reason: Some("Screen recording is not available on this system.".to_string()),
        permission: "granted",
    }
}

/// Called by the recorder right before a capture starts.
pub(crate) fn ensure_capture_allowed(app: &AppHandle) -> StudioResult<()> {
    let capabilities = platform_capabilities(app);
    if !capabilities.screen {
        return Err(StudioError::new(capabilities.reason.unwrap_or_else(|| {
            "Screen recording is not available on this system.".to_string()
        })));
    }
    #[cfg(target_os = "macos")]
    {
        if !mac::preflight() {
            // Shows the system prompt the first time and adds Backstage to
            // the Screen Recording list in System Settings.
            let granted = mac::request();
            mac::mark_asked(app);
            if !granted {
                return Err(StudioError::new(
                    "Backstage needs the Screen Recording permission. Allow it in System Settings, \
                     Privacy and Security, Screen Recording, then start the recording again.",
                ));
            }
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_capture_capabilities(app: AppHandle) -> StudioResult<CaptureCapabilities> {
    Ok(platform_capabilities(&app))
}

#[tauri::command]
pub async fn studio_list_displays(app: AppHandle) -> StudioResult<Vec<CaptureDisplay>> {
    list_displays(&app)
}

#[tauri::command]
pub async fn studio_list_windows(app: AppHandle) -> StudioResult<Vec<CaptureWindow>> {
    #[cfg(target_os = "windows")]
    {
        let displays = list_displays(&app)?;
        let windows = tauri::async_runtime::spawn_blocking(move || win::list_windows(&displays))
            .await
            .map_err(|e| StudioError::new(format!("Cannot list the windows: {e}")))?;
        Ok(windows)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Ok(Vec::new())
    }
}

#[tauri::command]
pub async fn studio_open_capture_permission_settings(app: AppHandle) -> StudioResult<()> {
    #[cfg(target_os = "macos")]
    {
        // Asking first makes Backstage appear in the list the page shows.
        if !mac::preflight() {
            let _ = mac::request();
            mac::mark_asked(&app);
        }
        // A fixed program and a fixed argument, no shell.
        std::process::Command::new("/usr/bin/open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
            .spawn()
            .map_err(|e| StudioError::new(format!("Cannot open System Settings: {e}")))?;
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Resolving a target into a rectangle
// ---------------------------------------------------------------------------

// Some fields are read on one platform only.
#[allow(dead_code)]
pub(crate) struct ResolvedTarget {
    pub info: CaptureInfo,
    pub display: CaptureDisplay,
    /// The captured rectangle in the coordinate space of the pointer APIs
    /// (physical pixels on Windows and X11, points on macOS).
    pub pointer_rect: PointerRect,
    /// Top-left corner of the rectangle inside its display, physical pixels.
    pub local_x: i32,
    pub local_y: i32,
    /// True when the rectangle is the whole display.
    pub full_display: bool,
    pub display_count: usize,
}

type LocalTarget = (&'static str, CaptureDisplay, (i64, i64, i64, i64), Option<String>);

#[cfg(target_os = "windows")]
fn resolve_window_target(displays: &[CaptureDisplay], window_id: &str) -> StudioResult<LocalTarget> {
    win::ensure_thread_dpi_awareness();
    let (rect, title) = win::window_bounds(window_id)?;
    let display = display_for_rect(
        displays,
        rect.left as i64,
        rect.top as i64,
        rect.right as i64,
        rect.bottom as i64,
    )
    .ok_or_else(|| StudioError::new("That window is not on any display."))?;
    // The part of the window that is on its display. A window is recorded as
    // the region of its bounds at start; it is not followed when it moves.
    let d_left = display.x as i64;
    let d_top = display.y as i64;
    let left = (rect.left as i64).max(d_left);
    let top = (rect.top as i64).max(d_top);
    let right = (rect.right as i64).min(d_left + display.width as i64);
    let bottom = (rect.bottom as i64).min(d_top + display.height as i64);
    let local = (left - d_left, top - d_top, right - left, bottom - top);
    Ok(("window", display, local, Some(title)))
}

#[cfg(not(target_os = "windows"))]
fn resolve_window_target(_displays: &[CaptureDisplay], _window_id: &str) -> StudioResult<LocalTarget> {
    Err(StudioError::new(
        "Recording a single window is not available on this system yet. Record a display or a region.",
    ))
}

pub(crate) fn resolve_target(app: &AppHandle, target: &CaptureTarget) -> StudioResult<ResolvedTarget> {
    let displays = list_displays(app)?;
    let find_display = |id: &str| -> StudioResult<CaptureDisplay> {
        displays
            .iter()
            .find(|display| display.id == id)
            .cloned()
            .ok_or_else(|| {
                StudioError::new("That display is no longer connected. Pick a display again.")
            })
    };
    let (mode, display, local, window_title): LocalTarget = match target {
        CaptureTarget::Display { display_id } => {
            let display = find_display(display_id)?;
            let local = (0, 0, display.width as i64, display.height as i64);
            ("screen", display, local, None)
        }
        CaptureTarget::Region { display_id, rect } => {
            let display = find_display(display_id)?;
            let finite = rect.x.is_finite()
                && rect.y.is_finite()
                && rect.width.is_finite()
                && rect.height.is_finite();
            if !finite {
                return Err(StudioError::new("The region to record is not valid."));
            }
            // Clamp to the display. `as i64` saturates, so huge values are safe.
            let left = (rect.x.round() as i64).clamp(0, display.width as i64);
            let top = (rect.y.round() as i64).clamp(0, display.height as i64);
            let right = ((rect.x + rect.width).round() as i64).clamp(0, display.width as i64);
            let bottom = ((rect.y + rect.height).round() as i64).clamp(0, display.height as i64);
            ("region", display, (left, top, right - left, bottom - top), None)
        }
        CaptureTarget::Window { window_id } => resolve_window_target(&displays, window_id)?,
    };
    // H.264 with 4:2:0 chroma needs even sizes.
    let width = local.2 & !1;
    let height = local.3 & !1;
    if width < 16 || height < 16 {
        return Err(StudioError::new("The area to record is too small."));
    }
    let full_display =
        mode == "screen" && width == display.width as i64 && height == display.height as i64;
    let rect = RectPx {
        x: display.x.saturating_add(local.0 as i32),
        y: display.y.saturating_add(local.1 as i32),
        width: width as u32,
        height: height as u32,
    };
    // macOS reports the pointer in points; the other systems in physical pixels.
    let pointer_scale = if cfg!(target_os = "macos") && display.scale_factor > 0.0 {
        display.scale_factor
    } else {
        1.0
    };
    let pointer_rect = PointerRect {
        x: rect.x as f64 / pointer_scale,
        y: rect.y as f64 / pointer_scale,
        width: rect.width as f64 / pointer_scale,
        height: rect.height as f64 / pointer_scale,
    };
    Ok(ResolvedTarget {
        info: CaptureInfo {
            mode,
            rect,
            scale_factor: display.scale_factor,
            monitor_name: Some(display.name.clone()),
            window_title,
        },
        display,
        pointer_rect,
        local_x: local.0 as i32,
        local_y: local.1 as i32,
        full_display,
        display_count: displays.len(),
    })
}

// ---------------------------------------------------------------------------
// ffmpeg input arguments
// ---------------------------------------------------------------------------

/// One way to capture the target. Every string in it is built here from
/// numbers and fixed words; nothing comes from the webview as text.
#[derive(Clone, Debug)]
pub(crate) struct InputPlan {
    /// "ddagrab", "gdigrab", "avfoundation" or "x11grab".
    pub label: &'static str,
    /// Frame rate of the recording made with this plan. It can be lower than
    /// the rate that was asked for (gdigrab is capped).
    pub fps: u32,
    /// Input options and the `-i` argument.
    pub input_args: Vec<String>,
    /// Filters that must run before the color conversion (a crop).
    pub pre_filter: Option<String>,
}

fn strings(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| item.to_string()).collect()
}

/// The ways to capture the target, best first. The recorder tries them in
/// order and keeps the first that delivers a frame.
#[cfg(target_os = "windows")]
pub(crate) fn input_plans(target: &ResolvedTarget, fps: u32, draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    let rect = &target.info.rect;
    let mouse = if draw_mouse { 1 } else { 0 };
    let mut plans: Vec<InputPlan> = Vec::new();

    // ddagrab captures one output of the default adapter, addressed by its
    // DXGI index. The index is found by matching desktop rectangles, so a
    // second identical monitor is never recorded by mistake.
    let outputs = win::default_adapter_outputs();
    let left = rect.x as i64;
    let top = rect.y as i64;
    let right = left + rect.width as i64;
    let bottom = top + rect.height as i64;
    let containing = outputs.iter().find(|output| {
        !output.rotated
            && left >= output.rect.left as i64
            && top >= output.rect.top as i64
            && right <= output.rect.right as i64
            && bottom <= output.rect.bottom as i64
    });
    // (output index, offset inside the output, true when the whole output is captured)
    let dda: Option<(u32, i64, i64, bool)> = match containing {
        Some(output) => {
            let whole = left == output.rect.left as i64
                && top == output.rect.top as i64
                && right == output.rect.right as i64
                && bottom == output.rect.bottom as i64;
            Some((
                output.index,
                left - output.rect.left as i64,
                top - output.rect.top as i64,
                whole,
            ))
        }
        // No DXGI answer at all: with a single display, output 0 is that display.
        None if outputs.is_empty() && target.display_count == 1 && target.full_display => {
            Some((0, 0, 0, true))
        }
        None => None,
    };
    let display_allowed = target.display.is_primary || DDAGRAB_ON_SECONDARY_DISPLAYS;
    if let Some((index, offset_x, offset_y, whole)) = dda {
        if display_allowed && (whole || DDAGRAB_FOR_REGIONS) {
            // ddagrab only emits a frame when the screen changes (ffmpeg
            // 6.1.1 has no dup_frames option). The recorder's
            // `-fps_mode cfr -r <fps>` on the output makes the file constant
            // frame rate by repeating the last frame.
            let mut graph = format!("ddagrab=output_idx={index}:draw_mouse={mouse}:framerate={fps}");
            if !whole {
                graph.push_str(&format!(
                    ":video_size={}x{}:offset_x={}:offset_y={}",
                    rect.width, rect.height, offset_x, offset_y
                ));
            }
            // ddagrab gives GPU frames; bring them to system memory so every
            // encoder (hardware or libx264) takes them the same way.
            graph.push_str(",hwdownload,format=bgra");
            plans.push(InputPlan {
                label: "ddagrab",
                fps,
                input_args: vec!["-f".to_string(), "lavfi".to_string(), "-i".to_string(), graph],
                pre_filter: None,
            });
        }
    }

    // gdigrab takes virtual-desktop coordinates (negative left of or above the primary display).
    let gdi_fps = fps.min(GDIGRAB_MAX_FPS);
    plans.push(InputPlan {
        label: "gdigrab",
        fps: gdi_fps,
        input_args: vec![
            "-f".to_string(),
            "gdigrab".to_string(),
            "-framerate".to_string(),
            gdi_fps.to_string(),
            "-draw_mouse".to_string(),
            mouse.to_string(),
            "-offset_x".to_string(),
            rect.x.to_string(),
            "-offset_y".to_string(),
            rect.y.to_string(),
            "-video_size".to_string(),
            format!("{}x{}", rect.width, rect.height),
            "-i".to_string(),
            "desktop".to_string(),
        ],
        pre_filter: None,
    });
    Ok(plans)
}

#[cfg(target_os = "macos")]
pub(crate) fn input_plans(target: &ResolvedTarget, fps: u32, draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    // avfoundation names screens "Capture screen N", N being the index in
    // the active display list.
    let index = mac::screen_index_for(&target.display)
        .or(if target.display.is_primary { Some(0) } else { None })
        .ok_or_else(|| StudioError::new("That display was not found among the active screens."))?;
    let display_w = target.display.width.max(1) as f64;
    let display_h = target.display.height.max(1) as f64;
    // The crop is written as fractions of the input size, so it is right
    // whether avfoundation delivers pixels or points.
    let pre_filter = if target.full_display {
        "crop=floor(iw/2)*2:floor(ih/2)*2:0:0".to_string()
    } else {
        format!(
            "crop=floor(iw*{:.6}/2)*2:floor(ih*{:.6}/2)*2:floor(iw*{:.6}):floor(ih*{:.6})",
            target.info.rect.width as f64 / display_w,
            target.info.rect.height as f64 / display_h,
            target.local_x as f64 / display_w,
            target.local_y as f64 / display_h,
        )
    };
    Ok(vec![InputPlan {
        label: "avfoundation",
        fps,
        input_args: vec![
            "-f".to_string(),
            "avfoundation".to_string(),
            "-capture_cursor".to_string(),
            if draw_mouse { "1" } else { "0" }.to_string(),
            "-capture_mouse_clicks".to_string(),
            "0".to_string(),
            "-framerate".to_string(),
            fps.to_string(),
            "-i".to_string(),
            format!("Capture screen {index}:none"),
        ],
        pre_filter: Some(pre_filter),
    }])
}

#[cfg(target_os = "linux")]
pub(crate) fn input_plans(target: &ResolvedTarget, fps: u32, draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    let display = x11_display()
        .ok_or_else(|| StudioError::new("No X11 display was found, so the screen cannot be recorded."))?;
    let rect = &target.info.rect;
    Ok(vec![InputPlan {
        label: "x11grab",
        fps,
        input_args: vec![
            "-f".to_string(),
            "x11grab".to_string(),
            "-framerate".to_string(),
            fps.to_string(),
            "-draw_mouse".to_string(),
            if draw_mouse { "1" } else { "0" }.to_string(),
            "-video_size".to_string(),
            format!("{}x{}", rect.width, rect.height),
            "-i".to_string(),
            format!("{}+{},{}", display, rect.x.max(0), rect.y.max(0)),
        ],
        pre_filter: None,
    }])
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub(crate) fn input_plans(_target: &ResolvedTarget, _fps: u32, _draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    Err(StudioError::new("Screen recording is not available on this system."))
}

/// The `-vf` chain of a recording: the plan's crop, then RGB to BT.709
/// limited-range YUV in the pixel format the encoder takes. Without the
/// explicit matrix swscale converts with BT.601 and players that assume
/// BT.709 for HD video show shifted colors.
pub(crate) fn record_filter(plan: &InputPlan, encoder: Encoder) -> String {
    let convert = format!(
        "scale=out_color_matrix=bt709:out_range=tv,format={}",
        encoder.pixel_format()
    );
    match &plan.pre_filter {
        Some(pre) => format!("{pre},{convert}"),
        None => convert,
    }
}

// ---------------------------------------------------------------------------
// Encoder choice
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum EncoderKind {
    Nvenc,
    Qsv,
    Amf,
    VideoToolbox,
    X264,
}

/// The H.264 encoder of a recording and which of its two option sets is used.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Encoder {
    pub kind: EncoderKind,
    /// True when the full option set of a hardware encoder failed its test
    /// encode (an option this ffmpeg or driver does not know) and the lean
    /// set passed: only the encoder name and a bitrate. Never true for libx264.
    pub lean: bool,
}

impl Encoder {
    /// libx264, the encoder every full ffmpeg build has.
    pub(crate) const SOFTWARE: Encoder = Encoder {
        kind: EncoderKind::X264,
        lean: false,
    };

    pub(crate) fn is_hardware(self) -> bool {
        self.kind != EncoderKind::X264
    }

    /// The name ffmpeg knows the encoder by.
    pub(crate) fn name(self) -> &'static str {
        match self.kind {
            EncoderKind::Nvenc => "h264_nvenc",
            EncoderKind::Qsv => "h264_qsv",
            EncoderKind::Amf => "h264_amf",
            EncoderKind::VideoToolbox => "h264_videotoolbox",
            EncoderKind::X264 => "libx264",
        }
    }

    pub(crate) fn pixel_format(self) -> &'static str {
        match self.kind {
            EncoderKind::Qsv => "nv12",
            _ => "yuv420p",
        }
    }

    /// A generous bitrate that follows the pixel rate, for encoders or option
    /// sets without a constant-quality mode.
    fn bitrate_for(width: u32, height: u32, fps: u32) -> u64 {
        let pixels_per_second = width as u64 * height as u64 * fps as u64;
        (pixels_per_second / 10).clamp(8_000_000, 60_000_000)
    }

    /// Encoder options for a live recording: constant quality where the
    /// encoder has it, no B-frames, a keyframe every 30 frames (fast seeking
    /// in the editor), and as little output delay as the encoder allows,
    /// because the start time of the recording is derived from the moment
    /// ffmpeg reports its first written frame.
    pub(crate) fn record_args(self, width: u32, height: u32, fps: u32) -> Vec<String> {
        let mut args = if self.lean && self.is_hardware() {
            // The lean set: nothing but the encoder and a bitrate.
            let mut list = strings(&["-c:v", self.name(), "-b:v"]);
            list.push(Self::bitrate_for(width, height, fps).to_string());
            list
        } else {
            match self.kind {
                EncoderKind::X264 => strings(&[
                    "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-crf", "18",
                ]),
                EncoderKind::Nvenc => strings(&[
                    "-c:v", "h264_nvenc", "-rc", "constqp", "-qp", "20", "-delay", "0",
                ]),
                EncoderKind::Qsv => strings(&[
                    "-c:v", "h264_qsv", "-global_quality", "20", "-async_depth", "1",
                ]),
                EncoderKind::Amf => strings(&[
                    "-c:v", "h264_amf", "-rc", "cqp", "-qp_i", "20", "-qp_p", "22",
                ]),
                EncoderKind::VideoToolbox => {
                    // VideoToolbox has no constant-quality mode on every Mac,
                    // so a bitrate is used here too.
                    let mut list = strings(&["-c:v", "h264_videotoolbox", "-realtime", "1", "-b:v"]);
                    list.push(Self::bitrate_for(width, height, fps).to_string());
                    list
                }
            }
        };
        args.extend(self.common_args());
        args
    }

    /// Encoder options for work that is not live (import, camera track).
    pub(crate) fn transcode_args(self, width: u32, height: u32, fps: u32) -> Vec<String> {
        match self.kind {
            EncoderKind::X264 => {
                let mut args = strings(&["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"]);
                args.extend(self.common_args());
                args
            }
            _ => self.record_args(width, height, fps),
        }
    }

    fn common_args(self) -> Vec<String> {
        strings(&[
            "-pix_fmt",
            self.pixel_format(),
            "-g",
            "30",
            "-bf",
            "0",
            "-colorspace",
            "bt709",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            "-color_range",
            "tv",
        ])
    }
}

fn hardware_candidates() -> &'static [EncoderKind] {
    if cfg!(target_os = "windows") {
        &[EncoderKind::Nvenc, EncoderKind::Qsv, EncoderKind::Amf]
    } else if cfg!(target_os = "macos") {
        &[EncoderKind::VideoToolbox]
    } else {
        // h264_vaapi is not tried in v1.
        &[]
    }
}

/// The encoder that works with a given ffmpeg binary, found once per binary
/// and app run with a one-frame test encode and kept in memory.
pub struct EncoderCache(Mutex<HashMap<PathBuf, Encoder>>);

impl EncoderCache {
    pub fn new() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

impl Default for EncoderCache {
    fn default() -> Self {
        Self::new()
    }
}

/// Encodes one black 640x360 frame with the exact options a recording uses,
/// the constant frame rate output options included (`-fps_mode cfr -r 30`).
/// A missing encoder, a missing GPU or driver, or an option this ffmpeg does
/// not know all end in a failed exit, and the next candidate is tried.
async fn probe_encoder(ffmpeg: &Path, encoder: Encoder) -> bool {
    let mut cmd = ffmpeg_command(ffmpeg, StdinMode::Closed);
    cmd.args([
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=640x360:r=30",
        "-vf",
    ]);
    cmd.arg(format!("format={}", encoder.pixel_format()));
    cmd.arg("-an");
    cmd.args(encoder.record_args(640, 360, 30));
    cmd.args(["-fps_mode", "cfr", "-r", "30", "-frames:v", "1", "-f", "null", "-"]);
    // Hardware encoders can take seconds to start on a busy PC.
    match run_to_end(cmd, Duration::from_secs(15)).await {
        Ok(done) => done.success,
        Err(_) => false,
    }
}

/// The encoder for recordings made with this ffmpeg. Each hardware encoder
/// of the platform is tried with its full option set, then with its lean set
/// (encoder name and bitrate only), before the next one; libx264 is the
/// fallback. The answer is kept for the life of the app.
pub(crate) async fn choose_encoder(cache: &EncoderCache, ffmpeg: &Path) -> StudioResult<Encoder> {
    let cached = lock(&cache.0).get(ffmpeg).copied();
    if let Some(encoder) = cached {
        return Ok(encoder);
    }
    let mut chosen: Option<Encoder> = None;
    'candidates: for kind in hardware_candidates() {
        for lean in [false, true] {
            let candidate = Encoder { kind: *kind, lean };
            if probe_encoder(ffmpeg, candidate).await {
                chosen = Some(candidate);
                break 'candidates;
            }
        }
    }
    let encoder = match chosen {
        Some(encoder) => encoder,
        None => {
            if !probe_encoder(ffmpeg, Encoder::SOFTWARE).await {
                return Err(StudioError::new(
                    "This ffmpeg has no usable H.264 encoder (libx264 is missing). Use a full ffmpeg build.",
                ));
            }
            Encoder::SOFTWARE
        }
    };
    lock(&cache.0).insert(ffmpeg.to_path_buf(), encoder);
    Ok(encoder)
}

// ---------------------------------------------------------------------------
// Windows: window list, DPI awareness, DXGI outputs
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
pub(crate) mod win {
    use std::ffi::c_void;
    use std::path::Path;

    use super::{display_for_rect, CaptureDisplay, CaptureWindow};
    use crate::studio::{StudioError, StudioResult};

    /// Win32 RECT.
    #[repr(C)]
    #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
    pub(crate) struct Rect {
        pub left: i32,
        pub top: i32,
        pub right: i32,
        pub bottom: i32,
    }

    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOOLWINDOW: i32 = 0x0000_0080;
    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(callback: unsafe extern "system" fn(isize, isize) -> i32, lparam: isize) -> i32;
        fn IsWindow(hwnd: isize) -> i32;
        fn IsWindowVisible(hwnd: isize) -> i32;
        fn IsIconic(hwnd: isize) -> i32;
        fn GetWindowTextLengthW(hwnd: isize) -> i32;
        fn GetWindowTextW(hwnd: isize, text: *mut u16, max_count: i32) -> i32;
        fn GetWindowLongW(hwnd: isize, index: i32) -> i32;
        fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
        fn GetWindowThreadProcessId(hwnd: isize, process_id: *mut u32) -> u32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(hwnd: isize, attribute: u32, value: *mut c_void, size: u32) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, process_id: u32) -> isize;
        fn QueryFullProcessImageNameW(process: isize, flags: u32, name: *mut u16, size: *mut u32) -> i32;
        fn CloseHandle(handle: isize) -> i32;
        fn GetModuleHandleW(name: *const u16) -> isize;
        fn GetProcAddress(module: isize, name: *const u8) -> *const c_void;
    }

    #[link(name = "dxgi")]
    extern "system" {
        fn CreateDXGIFactory(riid: *const Guid, factory: *mut *mut c_void) -> i32;
    }

    /// Makes the calling thread per-monitor DPI aware, so user32 reports
    /// physical pixels on it whatever the awareness of the process is.
    /// `SetThreadDpiAwarenessContext` exists from Windows 10 1607 on, so it
    /// is looked up at run time instead of being imported (an import that is
    /// missing would stop the whole app from starting on an older Windows).
    pub(crate) fn ensure_thread_dpi_awareness() {
        type SetThreadDpiAwarenessContext = unsafe extern "system" fn(isize) -> isize;
        let module_name: Vec<u16> = "user32.dll\0".encode_utf16().collect();
        // SAFETY: `module_name` and the symbol name are NUL-terminated and
        // alive for the calls. user32.dll is always loaded in a GUI process,
        // so the module handle stays valid. The address returned for this
        // exact symbol name is a function with the documented signature
        // `DPI_AWARENESS_CONTEXT SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT)`,
        // both pointer-sized, which is what the function pointer type says.
        unsafe {
            let module = GetModuleHandleW(module_name.as_ptr());
            if module == 0 {
                return;
            }
            let address = GetProcAddress(module, b"SetThreadDpiAwarenessContext\0".as_ptr());
            if address.is_null() {
                return;
            }
            let set: SetThreadDpiAwarenessContext =
                std::mem::transmute::<*const c_void, SetThreadDpiAwarenessContext>(address);
            // -4 is DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, -3 is PER_MONITOR_AWARE.
            if set(-4) == 0 {
                set(-3);
            }
        }
    }

    unsafe extern "system" fn collect_window(hwnd: isize, lparam: isize) -> i32 {
        // SAFETY: `lparam` is the address of the `Vec<isize>` owned by
        // `top_level_windows`, which is alive and not touched by anything
        // else for the whole `EnumWindows` call.
        let list = &mut *(lparam as *mut Vec<isize>);
        if list.len() < 4096 {
            list.push(hwnd);
        }
        1
    }

    fn top_level_windows() -> Vec<isize> {
        let mut list: Vec<isize> = Vec::with_capacity(256);
        // SAFETY: the callback only uses `lparam` as the pointer to `list`
        // (see `collect_window`), and `EnumWindows` returns before `list` is
        // read or dropped.
        unsafe {
            EnumWindows(collect_window, &mut list as *mut Vec<isize> as isize);
        }
        list
    }

    fn window_rect(hwnd: isize) -> Option<Rect> {
        let mut rect = Rect::default();
        // SAFETY: both calls write one RECT (16 bytes) into `rect`, and the
        // size passed to DwmGetWindowAttribute is the size of that RECT.
        // An invalid `hwnd` makes the calls fail, it is not undefined behavior.
        unsafe {
            let hr = DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut rect as *mut Rect as *mut c_void,
                std::mem::size_of::<Rect>() as u32,
            );
            if (hr != 0 || rect.right <= rect.left) && GetWindowRect(hwnd, &mut rect) == 0 {
                return None;
            }
        }
        if rect.right > rect.left && rect.bottom > rect.top {
            Some(rect)
        } else {
            None
        }
    }

    fn window_title(hwnd: isize) -> String {
        // SAFETY: the buffer holds `buffer.len()` UTF-16 units and that
        // length is what GetWindowTextW is told, so it cannot write past it.
        unsafe {
            let length = GetWindowTextLengthW(hwnd);
            if length <= 0 {
                return String::new();
            }
            let mut buffer = vec![0u16; (length as usize).min(1023) + 1];
            let copied = GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32);
            let copied = (copied.max(0) as usize).min(buffer.len());
            String::from_utf16_lossy(&buffer[..copied])
        }
    }

    fn is_cloaked(hwnd: isize) -> bool {
        let mut cloaked: u32 = 0;
        // SAFETY: DWMWA_CLOAKED writes one 32-bit value, and `cloaked` is one.
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut c_void,
                std::mem::size_of::<u32>() as u32,
            )
        };
        hr == 0 && cloaked != 0
    }

    fn window_process_id(hwnd: isize) -> u32 {
        let mut process_id: u32 = 0;
        // SAFETY: the call writes one u32 into `process_id`.
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut process_id);
        }
        process_id
    }

    /// File name of the program that owns a window, without `.exe`.
    fn process_name(process_id: u32) -> String {
        // SAFETY: the handle returned by OpenProcess is checked, used for one
        // query and closed. The buffer holds `size` UTF-16 units as the call
        // is told, and the call sets `size` to the number of units written.
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process_id);
            if handle == 0 {
                return String::new();
            }
            let mut buffer = vec![0u16; 1024];
            let mut size = buffer.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size);
            CloseHandle(handle);
            if ok == 0 {
                return String::new();
            }
            let path = String::from_utf16_lossy(&buffer[..(size as usize).min(buffer.len())]);
            Path::new(&path)
                .file_stem()
                .map(|stem| stem.to_string_lossy().into_owned())
                .unwrap_or_default()
        }
    }

    /// Visible top-level windows of other programs, front to back.
    pub(crate) fn list_windows(displays: &[CaptureDisplay]) -> Vec<CaptureWindow> {
        ensure_thread_dpi_awareness();
        let own_process = std::process::id();
        let mut windows = Vec::new();
        for hwnd in top_level_windows() {
            // SAFETY: these calls only read window state and fail cleanly on
            // a window that has been closed since the enumeration.
            let (visible, iconic, ex_style) = unsafe {
                (
                    IsWindowVisible(hwnd) != 0,
                    IsIconic(hwnd) != 0,
                    GetWindowLongW(hwnd, GWL_EXSTYLE),
                )
            };
            if !visible || iconic || (ex_style & WS_EX_TOOLWINDOW) != 0 || is_cloaked(hwnd) {
                continue;
            }
            let process_id = window_process_id(hwnd);
            if process_id == own_process {
                continue;
            }
            let title = window_title(hwnd);
            if title.trim().is_empty() {
                continue;
            }
            let Some(rect) = window_rect(hwnd) else {
                continue;
            };
            let width = (rect.right - rect.left) as u32;
            let height = (rect.bottom - rect.top) as u32;
            if width < 48 || height < 48 {
                continue;
            }
            let Some(display) = display_for_rect(
                displays,
                rect.left as i64,
                rect.top as i64,
                rect.right as i64,
                rect.bottom as i64,
            ) else {
                continue;
            };
            windows.push(CaptureWindow {
                id: format!("hwnd:{:x}", hwnd as usize),
                title,
                app_name: process_name(process_id),
                x: rect.left,
                y: rect.top,
                width,
                height,
                display_id: display.id,
            });
        }
        windows
    }

    /// Bounds and title of a window from its id (`hwnd:<hex>`), read again
    /// at the moment a recording starts.
    pub(crate) fn window_bounds(window_id: &str) -> StudioResult<(Rect, String)> {
        let gone = || StudioError::new("That window is no longer open. Pick a window again.");
        let hex = window_id.strip_prefix("hwnd:").ok_or_else(gone)?;
        let hwnd = usize::from_str_radix(hex, 16).map_err(|_| gone())? as isize;
        // SAFETY: IsWindow and IsIconic accept any value and answer false for
        // one that is not a window.
        let (exists, iconic) = unsafe { (IsWindow(hwnd) != 0, IsIconic(hwnd) != 0) };
        if hwnd == 0 || !exists {
            return Err(gone());
        }
        if iconic {
            return Err(StudioError::new(
                "That window is minimized. Restore it, then start the recording.",
            ));
        }
        let rect = window_rect(hwnd).ok_or_else(gone)?;
        Ok((rect, window_title(hwnd)))
    }

    // ----- DXGI: which output index has which desktop rectangle -----

    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    /// IID_IDXGIFactory, 7b7166ec-21c7-44ae-b21a-c9ae321ae369
    const IID_IDXGI_FACTORY: Guid = Guid {
        data1: 0x7b71_66ec,
        data2: 0x21c7,
        data3: 0x44ae,
        data4: [0xb2, 0x1a, 0xc9, 0xae, 0x32, 0x1a, 0xe3, 0x69],
    };

    /// DXGI_OUTPUT_DESC
    #[repr(C)]
    struct OutputDesc {
        device_name: [u16; 32],
        desktop_coordinates: Rect,
        attached_to_desktop: i32,
        rotation: u32,
        monitor: isize,
    }

    pub(crate) struct DxgiOutput {
        pub index: u32,
        pub rect: Rect,
        /// True when the output is rotated; ddagrab is not used for those.
        pub rotated: bool,
    }

    /// `IDXGIFactory::EnumAdapters` and `IDXGIAdapter::EnumOutputs` have the same shape.
    type EnumChildFn = unsafe extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> i32;
    type GetDescFn = unsafe extern "system" fn(*mut c_void, *mut OutputDesc) -> i32;
    type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;

    /// Slot `index` of a COM object's method table.
    ///
    /// SAFETY (caller): `object` is a live COM interface pointer, whose first
    /// field is the pointer to its method table, and `index` is a slot that
    /// the interface has.
    unsafe fn method(object: *mut c_void, index: usize) -> *const c_void {
        let table = *(object as *const *const *const c_void);
        *table.add(index)
    }

    /// SAFETY (caller): `object` is a live COM interface pointer that the
    /// caller owns one reference to. Slot 2 of every COM interface is Release.
    unsafe fn release(object: *mut c_void) {
        let release: ReleaseFn = std::mem::transmute::<*const c_void, ReleaseFn>(method(object, 2));
        release(object);
    }

    /// The outputs of the default adapter (adapter 0), which is the adapter
    /// ffmpeg's ddagrab uses when it creates its own D3D11 device. An empty
    /// list means DXGI gave no answer and the caller falls back.
    pub(crate) fn default_adapter_outputs() -> Vec<DxgiOutput> {
        let mut outputs = Vec::new();
        // SAFETY: method table slots, in the order of dxgi.h:
        //   IUnknown: 0 QueryInterface, 1 AddRef, 2 Release
        //   IDXGIObject: 3 SetPrivateData, 4 SetPrivateDataInterface, 5 GetPrivateData, 6 GetParent
        //   IDXGIFactory: 7 EnumAdapters(UINT, IDXGIAdapter**)
        //   IDXGIAdapter: 7 EnumOutputs(UINT, IDXGIOutput**)
        //   IDXGIOutput: 7 GetDesc(DXGI_OUTPUT_DESC*)
        // Every pointer is checked for failure (negative HRESULT or null)
        // before it is used, every object obtained is released exactly once,
        // and `OutputDesc` has the layout of DXGI_OUTPUT_DESC (WCHAR[32],
        // RECT, BOOL, DXGI_MODE_ROTATION, HMONITOR), plain data for which
        // the all-zero value is valid.
        unsafe {
            let mut factory: *mut c_void = std::ptr::null_mut();
            if CreateDXGIFactory(&IID_IDXGI_FACTORY, &mut factory) < 0 || factory.is_null() {
                return outputs;
            }
            let enum_adapters: EnumChildFn =
                std::mem::transmute::<*const c_void, EnumChildFn>(method(factory, 7));
            let mut adapter: *mut c_void = std::ptr::null_mut();
            if enum_adapters(factory, 0, &mut adapter) >= 0 && !adapter.is_null() {
                let enum_outputs: EnumChildFn =
                    std::mem::transmute::<*const c_void, EnumChildFn>(method(adapter, 7));
                for index in 0..16u32 {
                    let mut output: *mut c_void = std::ptr::null_mut();
                    if enum_outputs(adapter, index, &mut output) < 0 || output.is_null() {
                        break;
                    }
                    let get_desc: GetDescFn =
                        std::mem::transmute::<*const c_void, GetDescFn>(method(output, 7));
                    let mut desc: OutputDesc = std::mem::zeroed();
                    if get_desc(output, &mut desc) >= 0 && desc.attached_to_desktop != 0 {
                        outputs.push(DxgiOutput {
                            index,
                            rect: desc.desktop_coordinates,
                            // 0 is unspecified, 1 is identity, 2 to 4 are rotations.
                            rotated: desc.rotation > 1,
                        });
                    }
                    release(output);
                }
                release(adapter);
            }
            release(factory);
        }
        outputs
    }
}

// ---------------------------------------------------------------------------
// macOS: screen recording permission and screen indices
// ---------------------------------------------------------------------------

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{c_char, c_void};

    use tauri::AppHandle;

    use super::CaptureDisplay;
    use crate::studio::app_data_dir;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGGetActiveDisplayList(max_displays: u32, active_displays: *mut u32, display_count: *mut u32) -> i32;
        fn CGDisplayBounds(display: u32) -> CGRect;
    }

    extern "C" {
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }

    /// RTLD_DEFAULT of macOS.
    const RTLD_DEFAULT: *mut c_void = -2isize as *mut c_void;

    type AccessFn = unsafe extern "C" fn() -> bool;

    /// `CGPreflightScreenCaptureAccess` and `CGRequestScreenCaptureAccess`
    /// exist from macOS 10.15 on. They are looked up at run time, so the app
    /// still starts on an older macOS (which has no such permission).
    fn access_fn(name: &'static [u8]) -> Option<AccessFn> {
        // SAFETY: `name` is a NUL-terminated symbol name. A non-null result
        // is the address of the CoreGraphics function of that name, and both
        // functions have the signature `bool f(void)`.
        unsafe {
            let address = dlsym(RTLD_DEFAULT, name.as_ptr() as *const c_char);
            if address.is_null() {
                None
            } else {
                Some(std::mem::transmute::<*mut c_void, AccessFn>(address))
            }
        }
    }

    /// True when Backstage may record the screen. Never shows a prompt.
    pub(super) fn preflight() -> bool {
        match access_fn(b"CGPreflightScreenCaptureAccess\0") {
            // SAFETY: see `access_fn`.
            Some(function) => unsafe { function() },
            None => true,
        }
    }

    /// Asks for the permission. macOS shows its prompt only the first time.
    pub(super) fn request() -> bool {
        match access_fn(b"CGRequestScreenCaptureAccess\0") {
            // SAFETY: see `access_fn`.
            Some(function) => unsafe { function() },
            None => true,
        }
    }

    fn marker(app: &AppHandle) -> Option<std::path::PathBuf> {
        app_data_dir(app)
            .ok()
            .map(|dir| dir.join("studio-screen-permission-asked"))
    }

    /// Remembers that the system prompt has been shown, which is the only way
    /// to tell "denied" from "not asked yet".
    pub(super) fn mark_asked(app: &AppHandle) {
        if let Some(path) = marker(app) {
            if let Some(parent) = path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = std::fs::write(path, b"1");
        }
    }

    pub(super) fn was_asked(app: &AppHandle) -> bool {
        marker(app).map(|path| path.exists()).unwrap_or(false)
    }

    /// Index of a display in the active display list, which is the N of
    /// avfoundation's "Capture screen N". Matched by bounds in points.
    pub(super) fn screen_index_for(display: &CaptureDisplay) -> Option<usize> {
        let mut ids = [0u32; 16];
        let mut count: u32 = 0;
        // SAFETY: the call writes at most 16 ids into `ids` and the number of
        // ids into `count`.
        let status = unsafe { CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count) };
        if status != 0 {
            return None;
        }
        let scale = if display.scale_factor > 0.0 {
            display.scale_factor
        } else {
            1.0
        };
        let want_x = display.x as f64 / scale;
        let want_y = display.y as f64 / scale;
        let want_w = display.width as f64 / scale;
        let want_h = display.height as f64 / scale;
        for (index, id) in ids.iter().take((count as usize).min(ids.len())).enumerate() {
            // SAFETY: `id` came from CGGetActiveDisplayList. The call returns
            // a CGRect by value.
            let bounds = unsafe { CGDisplayBounds(*id) };
            let close = |a: f64, b: f64| (a - b).abs() <= 2.0;
            if close(bounds.origin.x, want_x)
                && close(bounds.origin.y, want_y)
                && close(bounds.size.width, want_w)
                && close(bounds.size.height, want_h)
            {
                return Some(index);
            }
        }
        None
    }
}
#[cfg(test)] #[path = "capture_tests.rs"] mod tests;

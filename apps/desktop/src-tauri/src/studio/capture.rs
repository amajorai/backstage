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

mod capabilities;
mod encoder;
#[cfg(any(target_os = "macos", test))]
mod frame_clock;
mod input;
#[cfg(target_os = "macos")]
pub(crate) mod screen_stream;
mod target;

pub use encoder::*;
pub(crate) use input::*;
pub(crate) use target::*;
use capabilities::*;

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
// Windows: window list, DPI awareness, DXGI outputs
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
#[path = "capture/windows.rs"]
pub(crate) mod win;

// ---------------------------------------------------------------------------
// macOS: screen recording permission and screen indices
// ---------------------------------------------------------------------------

#[cfg(target_os = "macos")]
#[path = "capture/macos.rs"]
mod mac;
#[cfg(test)] #[path = "capture_tests.rs"] mod tests;

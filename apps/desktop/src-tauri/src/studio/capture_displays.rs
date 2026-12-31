//! Which display a recording takes, and the area that was used last.
//!
//! The user picks a display in the toolbar, the area picker or the tray
//! menu. The choice is kept (key `captureDisplay` of `private_settings`) and
//! is used for recordings of a display or an area. With no choice, or while
//! the chosen display is unplugged, it is the display under the pointer. A
//! screenshot and the window pick always take the display under the pointer.

use std::collections::HashMap;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use super::capture::{ensure_capture_allowed, list_displays, CaptureDisplay, RectPx};
use super::capture_image::{encode_png, BgraImage};
use super::{screen_grab, StudioError, StudioResult};
use crate::private_settings::{self, CAPTURE_DISPLAY_KEY};

/// Tells `main` that the tray menu or the area picker changed the display.
pub const DISPLAY_CHOICE_EVENT: &str = "capture-display-choice";

/// Width of a preview in the display picker.
const PREVIEW_WIDTH: u32 = 320;
/// The smallest area a recording takes, in physical pixels.
const MIN_AREA: u32 = 16;

/// A display as it is remembered: its id, and what finds it again after the
/// layout changed.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct SavedDisplay {
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    /// The monitor itself on its connector (Windows). Its name there,
    /// `\\.\DISPLAY2`, can be another one after it was unplugged. Empty where
    /// the system gives none, and in what older versions saved.
    pub monitor: String,
}

/// Physical pixels from the display's top-left corner.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct SavedRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct SavedArea {
    pub display: SavedDisplay,
    pub rect: SavedRect,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Saved {
    pub display: Option<SavedDisplay>,
    pub area: Option<SavedArea>,
}

/// What the webview shows. `chosen` is null for "the display under the
/// pointer", also while the chosen display is unplugged.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DisplayChoice {
    pub chosen: Option<String>,
    /// The remembered display is not connected now.
    pub unplugged: bool,
    /// The display a recording takes right now.
    pub current: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DisplayPreview {
    pub id: String,
    /// "DELL U2720Q", or "Main display" when the system gives no name.
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub is_primary: bool,
    /// A small PNG of the screen, or null when it could not be grabbed.
    pub data_url: Option<String>,
}

// ---------------------------------------------------------------------------
// Pure helpers (tested in `capture_displays_tests.rs`)
// ---------------------------------------------------------------------------

impl SavedDisplay {
    /// `monitors` are the connected ones by device name, see `monitor_paths`.
    pub fn new(display: &CaptureDisplay, monitors: &HashMap<String, String>) -> Self {
        Self {
            id: display.id.clone(),
            name: display.name.clone(),
            width: display.width,
            height: display.height,
            monitor: monitors.get(&display.name).cloned().unwrap_or_default(),
        }
    }
}

/// The remembered display among the connected ones: the same monitor, the
/// same id, or the same name and size when it only moved in the layout.
pub fn find_saved<'a>(
    saved: &SavedDisplay,
    displays: &'a [CaptureDisplay],
    monitors: &HashMap<String, String>,
) -> Option<&'a CaptureDisplay> {
    let same_monitor = |d: &&CaptureDisplay| !saved.monitor.is_empty() && monitors.get(&d.name) == Some(&saved.monitor);
    displays.iter().find(same_monitor).or_else(|| displays.iter().find(|d| d.id == saved.id)).or_else(|| {
        displays
            .iter()
            .find(|d| d.name == saved.name && d.width == saved.width && d.height == saved.height)
    })
}

/// The part of a remembered area that is on the display. None when too
/// little is left to record.
pub fn area_on(rect: SavedRect, display: &CaptureDisplay) -> Option<RectPx> {
    let (max_x, max_y) = (i64::from(display.width), i64::from(display.height));
    let left = i64::from(rect.x).clamp(0, max_x);
    let top = i64::from(rect.y).clamp(0, max_y);
    let right = (i64::from(rect.x) + i64::from(rect.width)).clamp(left, max_x);
    let bottom = (i64::from(rect.y) + i64::from(rect.height)).clamp(top, max_y);
    let area = RectPx {
        x: left as i32,
        y: top as i32,
        width: (right - left) as u32,
        height: (bottom - top) as u32,
    };
    (area.width >= MIN_AREA && area.height >= MIN_AREA).then_some(area)
}

/// A display's name for people: the monitor's own name, else its place.
pub fn display_title(display: &CaptureDisplay, index: usize, names: &HashMap<String, String>) -> String {
    match names.get(&display.name) {
        Some(name) => name.clone(),
        None if display.is_primary => "Main display".to_string(),
        None => format!("Display {}", index + 1),
    }
}

/// Scales an image down to at most `max_width`, averaging the pixels.
pub fn thumbnail(image: &BgraImage, max_width: u32) -> StudioResult<BgraImage> {
    if image.width <= max_width {
        return Ok(image.clone());
    }
    let width = max_width.max(1);
    let scaled = (u64::from(image.height) * u64::from(width) / u64::from(image.width)).max(1);
    let height = scaled as u32;
    let span = |index: u32, from: u32, to: u32| {
        let start = (u64::from(index) * u64::from(from) / u64::from(to)) as usize;
        let end = (u64::from(index + 1) * u64::from(from) / u64::from(to)) as usize;
        start..end.max(start + 1)
    };
    let stride = image.width as usize * 4;
    let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
    for y in 0..height {
        for x in 0..width {
            let mut sum = [0u64; 3];
            let mut count = 0u64;
            for row in span(y, image.height, height) {
                for column in span(x, image.width, width) {
                    let at = row * stride + column * 4;
                    for (total, value) in sum.iter_mut().zip(&image.pixels[at..at + 3]) {
                        *total += u64::from(*value);
                    }
                    count += 1;
                }
            }
            pixels.extend(sum.map(|total| (total / count.max(1)) as u8));
            pixels.push(255);
        }
    }
    BgraImage::new(width, height, pixels)
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

fn load(app: &AppHandle) -> Saved {
    super::app_data_dir(app)
        .ok()
        .and_then(|dir| private_settings::get(&dir, CAPTURE_DISPLAY_KEY))
        .and_then(|value| serde_json::from_value(value).ok())
        .unwrap_or_default()
}

fn save(app: &AppHandle, saved: &Saved) -> StudioResult<()> {
    let value = serde_json::to_value(saved).map_err(|e| StudioError::new(e.to_string()))?;
    let dir = super::app_data_dir(app)?;
    private_settings::update(&dir, |values| {
        values.insert(CAPTURE_DISPLAY_KEY.to_string(), value);
    })
    .map_err(|e| StudioError::new(format!("Cannot save the display: {e}")))
}

/// The display under the mouse pointer (physical px), the primary display
/// when the pointer is on none.
pub(crate) fn display_under_cursor(app: &AppHandle) -> StudioResult<CaptureDisplay> {
    let displays = list_displays(app)?;
    let cursor = app.cursor_position().ok();
    let under = cursor.and_then(|point| {
        displays.iter().find(|d| {
            point.x >= d.x as f64
                && point.y >= d.y as f64
                && point.x < d.x as f64 + d.width as f64
                && point.y < d.y as f64 + d.height as f64
        })
    });
    under
        .or_else(|| displays.iter().find(|d| d.is_primary))
        .or_else(|| displays.first())
        .cloned()
        .ok_or_else(|| StudioError::new("No display was found."))
}

/// The display a recording of a display or an area takes.
pub(crate) fn recording_display(app: &AppHandle) -> StudioResult<CaptureDisplay> {
    if let Some(saved) = load(app).display {
        let displays = list_displays(app)?;
        if let Some(display) = find_saved(&saved, &displays, &monitor_paths()) {
            return Ok(display.clone());
        }
    }
    display_under_cursor(app)
}

pub(crate) fn choice(app: &AppHandle) -> StudioResult<DisplayChoice> {
    let saved = load(app).display;
    let displays = list_displays(app)?;
    let found = saved.as_ref().and_then(|saved| find_saved(saved, &displays, &monitor_paths()));
    Ok(DisplayChoice {
        chosen: found.map(|display| display.id.clone()),
        unplugged: saved.is_some() && found.is_none(),
        current: match found {
            Some(display) => display.id.clone(),
            None => display_under_cursor(app)?.id,
        },
    })
}

/// Remembers the display for recordings; `None` for the one under the
/// pointer. Tells the main window and the tray menu.
pub(crate) fn choose(app: &AppHandle, display_id: Option<&str>) -> StudioResult<DisplayChoice> {
    let mut saved = load(app);
    saved.display = match display_id {
        None => None,
        Some(id) => {
            let displays = list_displays(app)?;
            let display = displays
                .iter()
                .find(|display| display.id == id)
                .ok_or_else(|| StudioError::new("That display is not connected any more. Pick another one."))?;
            Some(SavedDisplay::new(display, &monitor_paths()))
        }
    };
    save(app, &saved)?;
    let choice = choice(app)?;
    let _ = app.emit_to("main", DISPLAY_CHOICE_EVENT, &choice);
    super::tray::refresh(app);
    Ok(choice)
}

/// Remembers the area for "the last area again". Best effort: a failed save
/// must not stop the screenshot or the recording.
pub(crate) fn remember_area(app: &AppHandle, display: &CaptureDisplay, rect: SavedRect) {
    if area_on(rect, display).is_none() {
        return;
    }
    let mut saved = load(app);
    let area = Some(SavedArea { display: SavedDisplay::new(display, &monitor_paths()), rect });
    if saved.area == area {
        return;
    }
    saved.area = area;
    if let Err(error) = save(app, &saved) {
        eprintln!("[capture] the area could not be remembered: {error}");
    }
}

/// The last area and its display, when that display is connected.
pub(crate) fn last_area(app: &AppHandle) -> StudioResult<Option<(CaptureDisplay, RectPx)>> {
    let Some(area) = load(app).area else {
        return Ok(None);
    };
    let displays = list_displays(app)?;
    Ok(find_saved(&area.display, &displays, &monitor_paths())
        .and_then(|display| area_on(area.rect, display).map(|rect| (display.clone(), rect))))
}

// ---------------------------------------------------------------------------
// Monitor names
// ---------------------------------------------------------------------------

/// A connected monitor: its device name (`\\.\DISPLAY1`), its own name, and
/// the path that stays the same while it is on the same connector.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
struct Monitor {
    device: String,
    name: String,
    path: String,
}

/// The monitors' own names by device name. Empty where the system gives none;
/// the picker then says "Main display", "Display 2".
pub(crate) fn monitor_names() -> HashMap<String, String> {
    monitors().into_iter().filter(|m| !m.name.is_empty()).map(|m| (m.device, m.name)).collect()
}

/// The monitors' paths by device name, to find a remembered monitor again.
fn monitor_paths() -> HashMap<String, String> {
    monitors().into_iter().filter(|m| !m.path.is_empty()).map(|m| (m.device, m.path)).collect()
}

#[cfg(target_os = "windows")]
fn monitors() -> Vec<Monitor> {
    use windows::Win32::Devices::Display::{
        DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
        DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME, DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO,
        DISPLAYCONFIG_SOURCE_DEVICE_NAME, DISPLAYCONFIG_TARGET_DEVICE_NAME, QDC_ONLY_ACTIVE_PATHS,
    };

    fn text(units: &[u16]) -> String {
        let end = units.iter().position(|unit| *unit == 0).unwrap_or(units.len());
        String::from_utf16_lossy(&units[..end]).trim().to_string()
    }

    let mut found = Vec::new();
    let (mut path_count, mut mode_count) = (0u32, 0u32);
    // SAFETY: both counts are valid for writes.
    if unsafe { GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count) }.0 != 0 {
        return found;
    }
    let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); path_count as usize];
    let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); mode_count as usize];
    // SAFETY: the buffers hold as many entries as the counts say.
    let status = unsafe {
        QueryDisplayConfig(
            QDC_ONLY_ACTIVE_PATHS,
            &mut path_count,
            paths.as_mut_ptr(),
            &mut mode_count,
            modes.as_mut_ptr(),
            None,
        )
    };
    if status.0 != 0 {
        return found;
    }
    for path in paths.iter().take(path_count as usize) {
        let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
        source.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
        source.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
        source.header.adapterId = path.sourceInfo.adapterId;
        source.header.id = path.sourceInfo.id;
        let mut target = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
        target.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
        target.header.size = std::mem::size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32;
        target.header.adapterId = path.targetInfo.adapterId;
        target.header.id = path.targetInfo.id;
        // SAFETY: each header is the first field of a struct of the size it
        // states, so the call writes inside that struct.
        let known = unsafe {
            DisplayConfigGetDeviceInfo(std::ptr::from_mut(&mut source).cast()) == 0
                && DisplayConfigGetDeviceInfo(std::ptr::from_mut(&mut target).cast()) == 0
        };
        if known {
            found.push(Monitor {
                device: text(&source.viewGdiDeviceName),
                name: text(&target.monitorFriendlyDeviceName),
                path: text(&target.monitorDevicePath),
            });
        }
    }
    found
}

#[cfg(not(target_os = "windows"))]
fn monitors() -> Vec<Monitor> {
    Vec::new()
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

fn preview(display: &CaptureDisplay) -> StudioResult<String> {
    let image = thumbnail(&screen_grab::grab_display(display)?, PREVIEW_WIDTH)?;
    Ok(format!("data:image/png;base64,{}", STANDARD.encode(encode_png(&image)?)))
}

/// Every display with its name, size and a small picture of what is on it,
/// for the toolbar's display picker.
#[tauri::command]
pub async fn studio_capture_display_previews(app: AppHandle) -> StudioResult<Vec<DisplayPreview>> {
    ensure_capture_allowed(&app)?;
    let displays = list_displays(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let names = monitor_names();
        displays
            .iter()
            .enumerate()
            .map(|(index, display)| DisplayPreview {
                id: display.id.clone(),
                name: display_title(display, index, &names),
                width: display.width,
                height: display.height,
                is_primary: display.is_primary,
                data_url: preview(display).ok(),
            })
            .collect()
    })
    .await
    .map_err(|e| StudioError::new(format!("The displays could not be shown: {e}")))
}

#[tauri::command]
pub async fn studio_capture_display_get(app: AppHandle) -> StudioResult<DisplayChoice> {
    choice(&app)
}

#[tauri::command]
pub async fn studio_capture_display_set(app: AppHandle, display_id: Option<String>) -> StudioResult<DisplayChoice> {
    choose(&app, display_id.as_deref())
}

/// The recorder started on an area: keep it for "the last area again".
#[tauri::command]
pub async fn studio_capture_area_remember(app: AppHandle, display_id: String, rect: SavedRect) -> StudioResult<()> {
    if let Some(display) = list_displays(&app)?.iter().find(|display| display.id == display_id) {
        remember_area(&app, display, rect);
    }
    Ok(())
}

#[cfg(test)]
#[path = "capture_displays_tests.rs"]
mod tests;

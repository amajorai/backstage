//! What to record: a display, a window or an area, as pixels of one display.

use super::*;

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

pub(super) type LocalTarget = (&'static str, CaptureDisplay, (i64, i64, i64, i64), Option<String>);

#[cfg(target_os = "windows")]
pub(super) fn resolve_window_target(displays: &[CaptureDisplay], window_id: &str) -> StudioResult<LocalTarget> {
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
pub(super) fn resolve_window_target(_displays: &[CaptureDisplay], _window_id: &str) -> StudioResult<LocalTarget> {
    Err(StudioError::new(
        "Recording a single window works only on Windows. Record a display or a region.",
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

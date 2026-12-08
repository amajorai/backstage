//! Sharp window icons on Windows at every display scale.
//!
//! Tauri builds the window icon from the first image in `icons/icon.ico` and
//! hands it to Windows as the small icon only, so the taskbar, Alt-Tab and
//! the title bar stretch one fixed size. The exe already embeds the whole
//! `icon.ico` as resource 32512 (`tauri-build`), with every size from 16 to
//! 256 px. This loads the small and the big icon at the exact pixel sizes
//! Windows asks for at the window's current DPI and sets both, again whenever
//! the window moves to a display with another scale.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use windows::core::PCWSTR;
use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows::Win32::UI::WindowsAndMessaging::{
    LoadImageW, SendMessageW, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_DEFAULTCOLOR, SM_CXICON,
    SM_CXSMICON, WM_SETICON,
};

/// The icon group `tauri-build` embeds `icons/icon.ico` under.
const APP_ICON_RESOURCE: u16 = 32512;

/// Icon handles by pixel size, loaded once and kept for the life of the app.
/// At most a few sizes (one pair per display scale in use).
fn loaded_icons() -> &'static Mutex<HashMap<i32, isize>> {
    static ICONS: OnceLock<Mutex<HashMap<i32, isize>>> = OnceLock::new();
    ICONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn icon_at(size: i32) -> Option<isize> {
    let mut icons = loaded_icons().lock().ok()?;
    if let Some(handle) = icons.get(&size) {
        return Some(*handle);
    }
    // SAFETY: plain Win32 calls. The module handle of the running exe stays
    // valid for the life of the process, and the resource id is an ordinal.
    let handle = unsafe {
        let module = GetModuleHandleW(PCWSTR::null()).ok()?;
        LoadImageW(
            Some(HINSTANCE(module.0)),
            PCWSTR(APP_ICON_RESOURCE as usize as *const u16),
            IMAGE_ICON,
            size,
            size,
            LR_DEFAULTCOLOR,
        )
        .ok()?
    };
    let raw = handle.0 as isize;
    icons.insert(size, raw);
    Some(raw)
}

/// The small and big icon sizes, in pixels, for a display at `dpi`.
fn icon_sizes(dpi: u32) -> (i32, i32) {
    // SAFETY: reads system metrics only.
    unsafe {
        (
            GetSystemMetricsForDpi(SM_CXSMICON, dpi),
            GetSystemMetricsForDpi(SM_CXICON, dpi),
        )
    }
}

/// Sets the small and big icon of the window from the exe's icon, at the
/// sizes its current display scale asks for. Does nothing when the window
/// handle or the icon resource is not there.
pub fn apply(hwnd: tauri::Result<HWND>) {
    let Ok(hwnd) = hwnd else {
        return;
    };
    // SAFETY: the handle comes from a live Tauri window.
    let dpi = unsafe { GetDpiForWindow(hwnd) };
    if dpi == 0 {
        return;
    }
    let (small, big) = icon_sizes(dpi);
    for (kind, size) in [(ICON_SMALL, small), (ICON_BIG, big)] {
        if let Some(icon) = icon_at(size) {
            // SAFETY: WM_SETICON takes an icon handle that outlives the
            // window; these are never destroyed.
            unsafe {
                SendMessageW(
                    hwnd,
                    WM_SETICON,
                    Some(WPARAM(kind as usize)),
                    Some(LPARAM(icon)),
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::icon_sizes;

    #[test]
    fn icon_sizes_follow_the_display_scale() {
        // 96 dpi is 100 percent; small icons are 16 px and big ones 32 px there,
        // and both grow with the scale.
        let (small_100, big_100) = icon_sizes(96);
        assert_eq!((small_100, big_100), (16, 32));
        let (small_150, big_150) = icon_sizes(144);
        assert_eq!((small_150, big_150), (24, 48));
    }
}

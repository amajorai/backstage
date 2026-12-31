//! Screen recording permission and devices on macOS.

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
/// avfoundation's "Capture screen N", and its CoreGraphics ID. Matched by
/// bounds in points.
pub(super) fn screen_for(display: &CaptureDisplay) -> Option<(usize, u32)> {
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
            return Some((index, *id));
        }
    }
    None
}

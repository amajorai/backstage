//! The pointer source on Linux.

use std::ffi::{c_char, c_int, c_uint, c_ulong, c_void};

use super::Sample;

const BUTTON1_MASK: c_uint = 1 << 8;
const BUTTON2_MASK: c_uint = 1 << 9;
const BUTTON3_MASK: c_uint = 1 << 10;

#[link(name = "X11")]
extern "C" {
    fn XOpenDisplay(name: *const c_char) -> *mut c_void;
    fn XCloseDisplay(display: *mut c_void) -> c_int;
    fn XDefaultRootWindow(display: *mut c_void) -> c_ulong;
    fn XQueryPointer(
        display: *mut c_void,
        window: c_ulong,
        root_return: *mut c_ulong,
        child_return: *mut c_ulong,
        root_x_return: *mut c_int,
        root_y_return: *mut c_int,
        win_x_return: *mut c_int,
        win_y_return: *mut c_int,
        mask_return: *mut c_uint,
    ) -> c_int;
}

/// Owns one X11 connection, opened, used and closed on the tracker thread only.
pub(super) struct PointerSource {
    display: *mut c_void,
    root: c_ulong,
}

impl PointerSource {
    pub(super) fn open() -> Option<Self> {
        // SAFETY: XOpenDisplay(NULL) opens the display named by DISPLAY
        // and returns null on failure, which is checked. The root window
        // is asked from that live connection.
        unsafe {
            let display = XOpenDisplay(std::ptr::null());
            if display.is_null() {
                return None;
            }
            let root = XDefaultRootWindow(display);
            Some(Self { display, root })
        }
    }

    pub(super) fn sample(&mut self) -> Option<Sample> {
        let mut root_return: c_ulong = 0;
        let mut child_return: c_ulong = 0;
        let mut root_x: c_int = 0;
        let mut root_y: c_int = 0;
        let mut win_x: c_int = 0;
        let mut win_y: c_int = 0;
        let mut mask: c_uint = 0;
        // SAFETY: `self.display` is the live connection opened in `open`
        // and used only on this thread. Every out pointer points at a
        // local of the type Xlib writes.
        let on_screen = unsafe {
            XQueryPointer(
                self.display,
                self.root,
                &mut root_return,
                &mut child_return,
                &mut root_x,
                &mut root_y,
                &mut win_x,
                &mut win_y,
                &mut mask,
            )
        };
        if on_screen == 0 {
            return None;
        }
        Some(Sample {
            x: root_x as f64,
            y: root_y as f64,
            // X11 numbers the buttons 1 left, 2 middle, 3 right.
            down: [
                (mask & BUTTON1_MASK) != 0,
                (mask & BUTTON3_MASK) != 0,
                (mask & BUTTON2_MASK) != 0,
            ],
            tapped: [false; 3],
        })
    }
}

impl Drop for PointerSource {
    fn drop(&mut self) {
        // SAFETY: closes the connection opened in `open`, once.
        unsafe {
            XCloseDisplay(self.display);
        }
    }
}

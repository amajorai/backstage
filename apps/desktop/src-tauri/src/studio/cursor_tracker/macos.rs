//! The pointer source on macOS.

use std::ffi::c_void;

use super::Sample;

#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint {
    x: f64,
    y: f64,
}

/// kCGEventSourceStateCombinedSessionState
const COMBINED_SESSION_STATE: i32 = 0;

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventCreate(source: *const c_void) -> *mut c_void;
    fn CGEventGetLocation(event: *mut c_void) -> CGPoint;
    fn CGEventSourceButtonState(state_id: i32, button: u32) -> bool;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(object: *const c_void);
}

pub(super) struct PointerSource;

impl PointerSource {
    pub(super) fn open() -> Option<Self> {
        Some(Self)
    }

    pub(super) fn sample(&mut self) -> Option<Sample> {
        // SAFETY: CGEventCreate(NULL) returns a new event (or null) that
        // this code owns and releases once. CGEventGetLocation reads the
        // pointer location from it, in global display points with the
        // origin at the top-left of the main display. The button state
        // calls take plain integers (0 left, 1 right, 2 center) and only
        // read state. None of this needs the Accessibility permission
        // and none of it observes the keyboard.
        unsafe {
            let event = CGEventCreate(std::ptr::null());
            if event.is_null() {
                return None;
            }
            let location = CGEventGetLocation(event);
            CFRelease(event as *const c_void);
            Some(Sample {
                x: location.x,
                y: location.y,
                down: [
                    CGEventSourceButtonState(COMBINED_SESSION_STATE, 0),
                    CGEventSourceButtonState(COMBINED_SESSION_STATE, 1),
                    CGEventSourceButtonState(COMBINED_SESSION_STATE, 2),
                ],
                tapped: [false; 3],
            })
        }
    }
}

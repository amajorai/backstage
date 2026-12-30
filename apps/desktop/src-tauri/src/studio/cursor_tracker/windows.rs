//! The pointer source on Windows.

use super::Sample;
use crate::studio::capture::win::ensure_thread_dpi_awareness;

#[repr(C)]
struct Point {
    x: i32,
    y: i32,
}

const VK_LBUTTON: i32 = 0x01;
const VK_RBUTTON: i32 = 0x02;
const VK_MBUTTON: i32 = 0x04;
const SM_SWAPBUTTON: i32 = 23;

#[link(name = "user32")]
extern "system" {
    fn GetCursorPos(point: *mut Point) -> i32;
    fn GetAsyncKeyState(key: i32) -> i16;
    fn GetSystemMetrics(index: i32) -> i32;
}

#[link(name = "winmm")]
extern "system" {
    fn timeBeginPeriod(period: u32) -> u32;
    fn timeEndPeriod(period: u32) -> u32;
}

pub(super) struct PointerSource {
    /// True when the user swapped the primary and secondary button.
    swapped: bool,
}

impl PointerSource {
    pub(super) fn open() -> Option<Self> {
        ensure_thread_dpi_awareness();
        // SAFETY: both calls take plain integers. timeBeginPeriod(1) asks
        // for 1 ms timer resolution so the 120 Hz sleep is kept; it is
        // paired with timeEndPeriod(1) in Drop.
        let swapped = unsafe {
            timeBeginPeriod(1);
            GetSystemMetrics(SM_SWAPBUTTON) != 0
        };
        Some(Self { swapped })
    }

    pub(super) fn sample(&mut self) -> Option<Sample> {
        let mut point = Point { x: 0, y: 0 };
        // SAFETY: GetCursorPos writes one POINT into `point`.
        // GetAsyncKeyState takes a virtual key code and reads state only.
        // The three codes asked for are the mouse buttons, no keyboard key.
        let (ok, left, right, middle) = unsafe {
            (
                GetCursorPos(&mut point) != 0,
                GetAsyncKeyState(VK_LBUTTON),
                GetAsyncKeyState(VK_RBUTTON),
                GetAsyncKeyState(VK_MBUTTON),
            )
        };
        if !ok {
            // No access to the input desktop (lock screen, UAC prompt).
            return None;
        }
        let is_down = |state: i16| (state as u16 & 0x8000) != 0;
        let was_tapped = |state: i16| (state as u16 & 0x0001) != 0;
        // GetAsyncKeyState reports the physical buttons. With swapped
        // buttons the physical right button is the primary ("left") one.
        let (primary, secondary) = if self.swapped { (right, left) } else { (left, right) };
        Some(Sample {
            x: point.x as f64,
            y: point.y as f64,
            down: [is_down(primary), is_down(secondary), is_down(middle)],
            tapped: [was_tapped(primary), was_tapped(secondary), was_tapped(middle)],
        })
    }
}

impl Drop for PointerSource {
    fn drop(&mut self) {
        // SAFETY: pairs with the timeBeginPeriod(1) in `open`.
        unsafe {
            timeEndPeriod(1);
        }
    }
}

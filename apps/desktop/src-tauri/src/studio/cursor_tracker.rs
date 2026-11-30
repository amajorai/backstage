//! Cursor telemetry for a recording.
//!
//! The system cursor is not drawn into the video. A thread samples the
//! global pointer position and the left, right and middle button state at
//! 120 Hz and writes `cursor.json` in the `CursorTrackFile` shape of
//! `studio/types.ts`, so the editor draws its own smooth cursor.
//!
//! What is read: pointer position and three mouse buttons, by polling.
//! No keyboard state is read and no hook of any kind is installed.
//!
//! Clock: samples are stamped on a monotonic clock that starts with the
//! tracker. The recorder declares "spans": for each video segment, the
//! instant of its first frame and the source time at which it starts. When
//! the file is written, a sample inside a span gets
//! `base + (t - span start)` and a sample outside every span (before the
//! first frame, during a pause) is dropped. So times are milliseconds on the
//! same clock as the video's source time, with paused spans removed.
//!
//! DPI on Windows: the thread is per-monitor DPI aware (see
//! `capture::win::ensure_thread_dpi_awareness`; the Tauri process is too), so
//! `GetCursorPos` returns physical virtual-desktop pixels, the same space as
//! `CaptureInfo.rect`. No conversion is needed.

use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use super::{lock, StudioError, StudioResult};

/// The captured rectangle in the coordinate space of the pointer API:
/// physical pixels on Windows and X11, points on macOS.
#[derive(Clone, Copy, Debug)]
pub struct PointerRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

const SAMPLE_HZ: u64 = 120;
const FLUSH_EVERY: Duration = Duration::from_secs(10);
/// About seven hours of constant movement. Beyond it moves are not stored.
const MAX_MOVES: usize = 3_000_000;
const BUTTON_NAMES: [&str; 3] = ["left", "right", "middle"];

#[derive(Clone, Copy, Debug)]
struct Span {
    /// Monotonic milliseconds (tracker clock) of the segment's first frame.
    start_ms: f64,
    /// End on the tracker clock; None while the segment is being recorded.
    end_ms: Option<f64>,
    /// Source time at which the segment starts.
    base_ms: f64,
}

struct Shared {
    stop: AtomicBool,
    active: AtomicBool,
    write_on_exit: AtomicBool,
    epoch: Instant,
    spans: Mutex<Vec<Span>>,
    rect: PointerRect,
    path: PathBuf,
}

#[derive(Default)]
struct TrackData {
    /// (tracker ms, x, y), x and y normalized to the captured rectangle.
    moves: Vec<(f64, f64, f64)>,
    /// (tracker ms, x, y, button index, pressed)
    clicks: Vec<(f64, f64, f64, u8, bool)>,
}

/// One reading of the pointer. Button order: left, right, middle.
struct Sample {
    x: f64,
    y: f64,
    down: [bool; 3],
    /// Pressed and released again since the last reading (Windows only).
    tapped: [bool; 3],
}

pub(crate) struct CursorTracker {
    shared: Arc<Shared>,
    thread: Option<JoinHandle<()>>,
}

impl CursorTracker {
    /// Starts the sampling thread. Fails when the pointer cannot be read on
    /// this system (for example no X11 display); the recording then goes on
    /// without cursor telemetry.
    pub(crate) fn start(path: PathBuf, rect: PointerRect) -> StudioResult<Self> {
        if !(rect.width > 0.0 && rect.height > 0.0) {
            return Err(StudioError::new("The captured area has no size."));
        }
        let shared = Arc::new(Shared {
            stop: AtomicBool::new(false),
            active: AtomicBool::new(true),
            write_on_exit: AtomicBool::new(false),
            epoch: Instant::now(),
            spans: Mutex::new(Vec::new()),
            rect,
            path,
        });
        let (ready_tx, ready_rx) = mpsc::channel::<bool>();
        let for_thread = shared.clone();
        let thread = std::thread::Builder::new()
            .name("studio-cursor".to_string())
            .spawn(move || run(for_thread, ready_tx))
            .map_err(|e| StudioError::new(format!("Cannot start the cursor tracker: {e}")))?;
        match ready_rx.recv_timeout(Duration::from_secs(2)) {
            Ok(true) => Ok(Self {
                shared,
                thread: Some(thread),
            }),
            _ => {
                shared.stop.store(true, Ordering::SeqCst);
                Err(StudioError::new("The pointer position cannot be read on this system."))
            }
        }
    }

    /// False while the recording is paused: nothing is stored then.
    pub(crate) fn set_active(&self, active: bool) {
        self.shared.active.store(active, Ordering::SeqCst);
    }

    /// Declares a video segment: `first_frame` is the instant its first
    /// frame was captured and `base_ms` the source time at which it starts.
    pub(crate) fn open_span(&self, first_frame: Instant, base_ms: f64) {
        let start_ms = first_frame
            .saturating_duration_since(self.shared.epoch)
            .as_secs_f64()
            * 1000.0;
        lock(&self.shared.spans).push(Span {
            start_ms,
            end_ms: None,
            base_ms,
        });
    }

    /// Ends the open span `duration_ms` after its start (the real length of
    /// the video segment), so no cursor sample lies beyond the video.
    pub(crate) fn close_span(&self, duration_ms: f64) {
        let mut spans = lock(&self.shared.spans);
        if let Some(span) = spans.last_mut() {
            if span.end_ms.is_none() {
                span.end_ms = Some(span.start_ms + duration_ms.max(0.0));
            }
        }
    }

    /// Stops the thread and waits for it. With `write` the final
    /// `cursor.json` is written first. Returns true when the file exists.
    /// Blocks for a few milliseconds plus the write; call it off the async
    /// runtime's worker threads when the track may be large.
    pub(crate) fn finish(mut self, write: bool) -> bool {
        self.shared.write_on_exit.store(write, Ordering::SeqCst);
        self.shared.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        write && self.shared.path.is_file()
    }
}

impl Drop for CursorTracker {
    fn drop(&mut self) {
        // A tracker that is dropped without `finish` just ends its thread.
        self.shared.stop.store(true, Ordering::SeqCst);
    }
}

fn run(shared: Arc<Shared>, ready: mpsc::Sender<bool>) {
    let Some(mut source) = platform::PointerSource::open() else {
        let _ = ready.send(false);
        return;
    };
    let _ = ready.send(true);

    let mut data = TrackData::default();
    let period = Duration::from_nanos(1_000_000_000 / SAMPLE_HZ);
    let mut next_tick = Instant::now();
    let mut last_flush = Instant::now();
    let mut last_position: Option<(f64, f64)> = None;
    let mut down = [false; 3];
    let mut was_active = false;

    while !shared.stop.load(Ordering::Relaxed) {
        let active = shared.active.load(Ordering::Relaxed);
        if active {
            if let Some(sample) = source.sample() {
                let t = shared.epoch.elapsed().as_secs_f64() * 1000.0;
                let x = (sample.x - shared.rect.x) / shared.rect.width;
                let y = (sample.y - shared.rect.y) / shared.rect.height;
                if x.is_finite() && y.is_finite() {
                    // Consecutive identical positions are dropped.
                    if last_position != Some((sample.x, sample.y)) {
                        if data.moves.len() < MAX_MOVES {
                            data.moves.push((t, x, y));
                        }
                        last_position = Some((sample.x, sample.y));
                    }
                    for button in 0..3 {
                        if sample.down[button] != down[button] {
                            data.clicks.push((t, x, y, button as u8, sample.down[button]));
                            down[button] = sample.down[button];
                        } else if was_active && sample.tapped[button] && !down[button] {
                            // A click shorter than one sampling period.
                            data.clicks.push((t, x, y, button as u8, true));
                            data.clicks.push((t, x, y, button as u8, false));
                        }
                    }
                }
            }
        }
        was_active = active;

        // A partial file every 10 seconds, so a crash keeps the data.
        if last_flush.elapsed() >= FLUSH_EVERY {
            let _ = write_file(&shared, &data);
            last_flush = Instant::now();
        }

        next_tick += period;
        let now = Instant::now();
        if next_tick > now {
            std::thread::sleep(next_tick - now);
        } else {
            next_tick = now;
        }
    }

    drop(source);
    if shared.write_on_exit.load(Ordering::SeqCst) {
        let _ = write_file(&shared, &data);
    }
}

/// Source time of a tracker time, or None when it lies outside every span.
fn map_time(spans: &[Span], t: f64, now_ms: f64) -> Option<f64> {
    for span in spans {
        let end = span.end_ms.unwrap_or(now_ms);
        if t >= span.start_ms && t <= end {
            return Some(span.base_ms + (t - span.start_ms));
        }
    }
    None
}

/// Moves in source time. Each span starts with the last position known
/// before it, so a cursor that rests when a segment starts is still there.
fn map_moves(moves: &[(f64, f64, f64)], spans: &[Span], now_ms: f64) -> Vec<(f64, f64, f64)> {
    let mut out: Vec<(f64, f64, f64)> = Vec::with_capacity(moves.len() + spans.len());
    let mut index = 0usize;
    let mut last: Option<(f64, f64)> = None;
    for span in spans {
        let end = span.end_ms.unwrap_or(now_ms);
        while index < moves.len() && moves[index].0 < span.start_ms {
            last = Some((moves[index].1, moves[index].2));
            index += 1;
        }
        if let Some((x, y)) = last {
            out.push((span.base_ms, x, y));
        }
        while index < moves.len() && moves[index].0 <= end {
            let (t, x, y) = moves[index];
            out.push((span.base_ms + (t - span.start_ms), x, y));
            last = Some((x, y));
            index += 1;
        }
    }
    out
}

/// `{"schemaVersion":1,"moves":[[tMs,x,y],...],"clicks":[[tMs,x,y,"left",1],...]}`
/// Written by hand with fixed decimals: a tenth of a millisecond for time and
/// five decimals for positions keep a long recording small.
fn build_json(data: &TrackData, spans: &[Span], now_ms: f64) -> String {
    let moves = map_moves(&data.moves, spans, now_ms);
    let mut json = String::with_capacity(moves.len() * 30 + data.clicks.len() * 40 + 64);
    json.push_str("{\"schemaVersion\":1,\"moves\":[");
    let mut first = true;
    for (t, x, y) in &moves {
        if !(t.is_finite() && x.is_finite() && y.is_finite()) {
            continue;
        }
        if !first {
            json.push(',');
        }
        first = false;
        let _ = write!(json, "[{:.1},{:.5},{:.5}]", t.max(0.0), x, y);
    }
    json.push_str("],\"clicks\":[");
    first = true;
    for (t, x, y, button, pressed) in &data.clicks {
        let Some(source_ms) = map_time(spans, *t, now_ms) else {
            continue;
        };
        if !(source_ms.is_finite() && x.is_finite() && y.is_finite()) {
            continue;
        }
        let name = BUTTON_NAMES[(*button as usize).min(2)];
        if !first {
            json.push(',');
        }
        first = false;
        let _ = write!(
            json,
            "[{:.1},{:.5},{:.5},\"{}\",{}]",
            source_ms.max(0.0),
            x,
            y,
            name,
            if *pressed { 1 } else { 0 }
        );
    }
    json.push_str("]}");
    json
}

fn write_file(shared: &Shared, data: &TrackData) -> std::io::Result<()> {
    let spans: Vec<Span> = lock(&shared.spans).clone();
    if spans.is_empty() {
        // No frame was recorded yet, so there is no source time to map to.
        return Ok(());
    }
    let now_ms = shared.epoch.elapsed().as_secs_f64() * 1000.0;
    let json = build_json(data, &spans, now_ms);
    // Write beside the target and rename, so a reader never sees half a file.
    let mut tmp = shared.path.clone();
    tmp.set_extension("json.tmp");
    std::fs::write(&tmp, json.as_bytes())?;
    std::fs::rename(&tmp, &shared.path)
}

// ---------------------------------------------------------------------------
// Pointer sources, one per platform, plain FFI
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
mod platform {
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
}

#[cfg(target_os = "macos")]
mod platform {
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
}

#[cfg(target_os = "linux")]
mod platform {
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
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
mod platform {
    use super::Sample;

    pub(super) struct PointerSource;

    impl PointerSource {
        pub(super) fn open() -> Option<Self> {
            None
        }

        pub(super) fn sample(&mut self) -> Option<Sample> {
            None
        }
    }
}
#[cfg(test)] #[path = "cursor_tracker_tests.rs"] mod tests;

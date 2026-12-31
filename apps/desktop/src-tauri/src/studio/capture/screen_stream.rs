//! Pictures of a display through ScreenCaptureKit, for the recorder on macOS.
//!
//! ffmpeg's avfoundation input records everything on the display: macOS no
//! longer honours the sharing type that `content_protected` sets on a window,
//! and that input has no list of windows to leave out. ScreenCaptureKit has
//! one, so this module captures the display without the toolbar and the
//! overlay and writes the pictures to ffmpeg's stdin as raw NV12 at a
//! constant frame rate. Pausing and encoding stay as they are.
//!
//! The framework came with macOS 12.3. It is loaded at run time, so the app
//! still starts on an older macOS, where the recorder uses avfoundation.

use std::fs::File;
use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use tokio::process::ChildStdin;

use super::frame_clock::FrameClock;
use crate::studio::{lock, now_epoch_ms};

mod kit;
pub(crate) use kit::window_number;
pub(super) use kit::available;
use kit::{Picture, Stream};

/// How long frames that are already due may still be written after a stop.
const LAST_FRAMES: Duration = Duration::from_secs(1);
/// A running stream reports about once a frame, also when nothing changed.
/// After this long without a word it is woken up.
const SILENCE: Duration = Duration::from_millis(100);
/// The longest wait between two attempts to wake it.
const LONGEST_WAIT: Duration = Duration::from_secs(1);

/// What to capture. `area` is in points inside the display, `width` and
/// `height` are the pixels of the recording.
#[derive(Clone, Debug)]
pub(crate) struct ScreenRequest {
    pub display_id: u32,
    pub area: (f64, f64, f64, f64),
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub draw_mouse: bool,
}

// ---------------------------------------------------------------------------
// The windows to leave out
// ---------------------------------------------------------------------------

struct OwnWindows {
    hide: bool,
    numbers: Vec<u32>,
}

static OWN_WINDOWS: Mutex<OwnWindows> = Mutex::new(OwnWindows { hide: true, numbers: Vec::new() });
/// Goes up with every change, so a running recording follows it.
static CHANGES: AtomicU64 = AtomicU64::new(1);

/// Leaves the capture windows out of recordings, or lets them show.
pub(crate) fn hide_own_windows(hide: bool) {
    lock(&OWN_WINDOWS).hide = hide;
    CHANGES.fetch_add(1, Ordering::SeqCst);
}

/// Adds a capture window by its `kit::window_number`.
pub(crate) fn add_own_window(number: u32) {
    lock(&OWN_WINDOWS).numbers.push(number);
    CHANGES.fetch_add(1, Ordering::SeqCst);
}

fn left_out(number: u32) -> bool {
    let own = lock(&OWN_WINDOWS);
    own.hide && own.numbers.contains(&number)
}

// ---------------------------------------------------------------------------
// ffmpeg's stdin
// ---------------------------------------------------------------------------

#[derive(Default)]
struct State {
    /// The newest picture that is not written yet.
    picture: Option<Picture>,
    /// When the stream last said something, also "nothing changed".
    heard: Option<Instant>,
    stop: Option<Instant>,
    /// macOS ended the capture, or it could not start.
    error: Option<String>,
    /// The moment of frame 0, on both clocks.
    first: Option<(Instant, f64)>,
}

#[derive(Default)]
struct Shared {
    state: Mutex<State>,
    changed: Condvar,
}

impl Shared {
    fn change(&self, change: impl FnOnce(&mut State)) {
        change(&mut lock(&self.state));
        self.changed.notify_all();
    }

    /// The stream reported that nothing changed.
    fn heard(&self) {
        lock(&self.state).heard = Some(Instant::now());
    }

    fn fail(&self, message: String) {
        self.change(|state| {
            state.error.get_or_insert(message);
        });
    }
}

/// Notices a stream that has gone silent. On a screen where nothing moves,
/// macOS 26 stops reporting when another app opens a window, and the window
/// would be missing until something else changes.
struct Watch {
    heard: Instant,
    next: Instant,
    wait: Duration,
}

impl Watch {
    fn new(now: Instant) -> Self {
        Self { heard: now, next: now + SILENCE, wait: SILENCE }
    }

    /// True when the stream is to be woken up now.
    fn is_silent(&mut self, heard: Instant, now: Instant) -> bool {
        if heard > self.heard {
            *self = Self { heard, next: heard + SILENCE, wait: SILENCE };
        }
        if now < self.next {
            return false;
        }
        self.next = now + self.wait;
        self.wait = (self.wait * 2).min(LONGEST_WAIT);
        true
    }
}

/// Writes frames until the recording is stopped, the capture ends or ffmpeg
/// closes the pipe. Dropping `pipe` tells ffmpeg that the video is complete.
fn write_frames(request: &ScreenRequest, shared: &Shared, stream: &mut Stream, mut pipe: File) {
    let (width, height) = (request.width as usize, request.height as usize);
    let mut frame = vec![0u8; width * height * 3 / 2];
    let waiting = |state: &mut State| state.picture.is_none() && state.stop.is_none() && state.error.is_none();
    let first = {
        let state = lock(&shared.state);
        let mut state = shared.changed.wait_while(state, waiting).unwrap_or_else(|e| e.into_inner());
        state.picture.take()
    };
    let Some(first) = first else {
        return;
    };
    let mut arrived = first.arrived;
    first.copy_to(&mut frame, width, height);
    drop(first);
    // This returns once ffmpeg has started and read the picture, which is
    // much larger than the pipe. Frame 0 is that moment.
    if pipe.write_all(&frame).is_err() {
        return;
    }
    let began = Instant::now();
    shared.change(|state| {
        state.first = Some((began, now_epoch_ms()));
        arrived = state.picture.as_ref().map_or(arrived, |picture| picture.arrived);
    });
    let clock = FrameClock::new(began, arrived, request.fps);
    let mut watch = Watch::new(began);
    for number in 1u64.. {
        stream.follow_windows();
        let due = clock.due(number);
        let (picture, heard) = {
            let mut state = lock(&shared.state);
            loop {
                let now = Instant::now();
                if state.error.is_some() {
                    return;
                }
                if let Some(stop) = state.stop {
                    if clock.is_after(number, stop) || now > stop + LAST_FRAMES {
                        return;
                    }
                    break;
                }
                if now >= due {
                    break;
                }
                state = match shared.changed.wait_timeout(state, due - now) {
                    Ok((state, _)) => state,
                    Err(poisoned) => poisoned.into_inner().0,
                };
            }
            (state.picture.take(), state.heard)
        };
        if watch.is_silent(heard.unwrap_or(began), Instant::now()) {
            stream.wake();
        }
        if let Some(picture) = picture {
            picture.copy_to(&mut frame, width, height);
        }
        if pipe.write_all(&frame).is_err() {
            return;
        }
    }
}

/// The capture of one segment, on its own thread.
pub(crate) struct ScreenFeed {
    shared: Arc<Shared>,
}

impl ScreenFeed {
    /// Starts capturing into `stdin` of an ffmpeg that reads `input_args`.
    /// Without a picture the pipe is closed, so ffmpeg ends by itself.
    pub(crate) fn start(request: ScreenRequest, stdin: ChildStdin) -> Result<Self, String> {
        let pipe = File::from(stdin.into_owned_fd().map_err(|e| format!("ffmpeg's input could not be used: {e}"))?);
        let shared = Arc::new(Shared::default());
        let for_thread = shared.clone();
        std::thread::Builder::new()
            .name("screen-stream".to_string())
            .spawn(move || {
                objc2::rc::autoreleasepool(|_| match Stream::start(&request, &for_thread) {
                    Ok(mut stream) => {
                        write_frames(&request, &for_thread, &mut stream, pipe);
                        stream.stop();
                    }
                    Err(message) => for_thread.fail(message),
                })
            })
            .map_err(|e| format!("The screen capture could not start: {e}"))?;
        Ok(Self { shared })
    }

    /// The moment of frame 0: the instant and the milliseconds since 1970.
    pub(crate) fn first_frame(&self) -> Option<(Instant, f64)> {
        lock(&self.shared.state).first
    }

    pub(crate) fn error(&self) -> Option<String> {
        lock(&self.shared.state).error.clone()
    }

    /// Ends the video at this moment. ffmpeg then finishes the file.
    pub(crate) fn stop(&self) {
        self.shared.change(|state| {
            state.stop.get_or_insert_with(Instant::now);
        });
    }
}

impl Drop for ScreenFeed {
    fn drop(&mut self) {
        self.stop();
    }
}

/// The input options of an ffmpeg that reads the frames of `request`.
pub(super) fn input_args(request: &ScreenRequest) -> Vec<String> {
    let size = format!("{}x{}", request.width, request.height);
    let rate = request.fps.to_string();
    super::input::strings(&[
        "-f", "rawvideo", "-pixel_format", "nv12", "-video_size", &size, "-framerate", &rate, "-i", "pipe:0",
    ])
}

/// Says what the pictures are, so the conversion to BT.709 changes nothing.
pub(super) const TAGS: &str = "setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_silent_stream_is_woken_up_less_and_less_often() {
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);
        let mut watch = Watch::new(start);
        let woken: Vec<u64> = (0..4000).step_by(10).filter(|ms| watch.is_silent(start, at(*ms))).collect();
        assert_eq!(woken, [100, 200, 400, 800, 1600, 2600, 3600]);
        // One that reports is left alone, and the next silence is short again.
        assert!((4000..6000).step_by(10).all(|ms| !watch.is_silent(at(ms - 30), at(ms))));
        assert!(watch.is_silent(at(5960), at(6060)));
    }
}

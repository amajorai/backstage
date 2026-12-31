//! The calls to ScreenCaptureKit, CoreMedia and CoreVideo.

use std::ffi::{c_char, c_int, c_void, CStr};
use std::sync::atomic::Ordering;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use block2::{DynBlock, RcBlock};
use objc2::encode::{Encode, Encoding};
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, AnyProtocol, NSObject};
use objc2::{define_class, msg_send, AllocAnyThread, ClassType, DefinedClass};
use objc2_core_foundation::{CFString, CGPoint, CGRect, CGSize};

use super::{left_out, ScreenRequest, Shared, CHANGES};

/// How long macOS may take to answer one request.
const ANSWER: Duration = Duration::from_secs(5);
/// `kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange`: NV12, limited range.
const NV12: u32 = u32::from_be_bytes(*b"420v");
/// Pictures macOS prepares ahead. One is kept here until the next one comes.
const QUEUE_DEPTH: isize = 5;

#[link(name = "CoreMedia", kind = "framework")]
extern "C" {
    fn CMSampleBufferGetImageBuffer(sample: *mut c_void) -> *mut c_void;
}

#[link(name = "CoreVideo", kind = "framework")]
extern "C" {
    static kCVImageBufferYCbCrMatrix_ITU_R_709_2: *const CFString;
    fn CVBufferRetain(buffer: *mut c_void) -> *mut c_void;
    fn CVBufferRelease(buffer: *mut c_void);
    fn CVPixelBufferLockBaseAddress(buffer: *mut c_void, flags: u64) -> i32;
    fn CVPixelBufferUnlockBaseAddress(buffer: *mut c_void, flags: u64) -> i32;
    fn CVPixelBufferGetBaseAddressOfPlane(buffer: *mut c_void, plane: usize) -> *const u8;
    fn CVPixelBufferGetBytesPerRowOfPlane(buffer: *mut c_void, plane: usize) -> usize;
    fn CVPixelBufferGetHeightOfPlane(buffer: *mut c_void, plane: usize) -> usize;
}

extern "C" {
    fn dlopen(path: *const c_char, mode: c_int) -> *mut c_void;
    fn dispatch_queue_create(label: *const c_char, attributes: *mut c_void) -> *mut AnyObject;
}

const READ_ONLY: u64 = 1;
const RTLD_LAZY: c_int = 1;

/// `CMTime` of CoreMedia.
#[repr(C)]
#[derive(Clone, Copy)]
struct Time {
    value: i64,
    timescale: i32,
    flags: u32,
    epoch: i64,
}

// SAFETY: the same fields in the same order as the anonymous C struct CMTime.
unsafe impl Encode for Time {
    const ENCODING: Encoding = Encoding::Struct("?", &[i64::ENCODING, i32::ENCODING, u32::ENCODING, i64::ENCODING]);
}

/// The length of one of `fps` frames.
fn one_of(fps: i32) -> Time {
    Time { value: 1, timescale: fps, flags: 1, epoch: 0 }
}

/// True on a macOS with ScreenCaptureKit (12.3 and later).
pub(in crate::studio::capture) fn available() -> bool {
    static LOADED: OnceLock<bool> = OnceLock::new();
    *LOADED.get_or_init(|| {
        let path = c"/System/Library/Frameworks/ScreenCaptureKit.framework/ScreenCaptureKit";
        // SAFETY: `path` ends with a NUL. A framework that is not there gives null.
        let handle = unsafe { dlopen(path.as_ptr(), RTLD_LAZY) };
        !handle.is_null() && AnyClass::get(c"SCStream").is_some()
    })
}

/// The number of a window for `add_own_window`. Call it on the main thread.
///
/// # Safety
/// `ns_window` must be null or point to a live `NSWindow`.
pub(crate) unsafe fn window_number(ns_window: *mut c_void) -> Option<u32> {
    let window = (ns_window as *mut AnyObject).as_ref()?;
    let number: isize = msg_send![window, windowNumber];
    u32::try_from(number).ok()
}

fn class(name: &CStr) -> Result<&'static AnyClass, String> {
    AnyClass::get(name).ok_or_else(|| format!("{} is missing on this macOS.", name.to_string_lossy()))
}

/// The sentence of an `NSError`.
///
/// # Safety
/// `error` must be null or an `NSError`.
unsafe fn sentence(error: *mut AnyObject) -> String {
    let Some(error) = error.as_ref() else {
        return "macOS gave no reason.".to_string();
    };
    let text: Option<Retained<AnyObject>> = msg_send![error, localizedDescription];
    let bytes: *const c_char = match text.as_ref() {
        Some(text) => msg_send![&**text, UTF8String],
        None => std::ptr::null(),
    };
    if bytes.is_null() {
        return "macOS gave no reason.".to_string();
    }
    CStr::from_ptr(bytes).to_string_lossy().into_owned()
}

/// An object that is handed from the thread of a completion handler to the
/// one that waits for it. ScreenCaptureKit's objects may be used on any thread.
struct Handed(Retained<AnyObject>);
// SAFETY: see above; only one thread holds it at a time.
unsafe impl Send for Handed {}

fn wait_for<T>(answer: &mpsc::Receiver<Result<T, String>>) -> Result<T, String> {
    match answer.recv_timeout(ANSWER) {
        Ok(answer) => answer,
        Err(RecvTimeoutError::Timeout) => Err("macOS did not answer in time.".to_string()),
        Err(RecvTimeoutError::Disconnected) => Err("macOS gave no answer.".to_string()),
    }
}

/// Runs a call that ends with a handler for an `NSError`, and waits for it.
fn wait_done(call: impl FnOnce(&DynBlock<dyn Fn(*mut AnyObject)>)) -> Result<(), String> {
    let (send, answer) = mpsc::channel();
    let done = RcBlock::new(move |error: *mut AnyObject| {
        // SAFETY: the handler gets an NSError or null.
        let result = if error.is_null() { Ok(()) } else { Err(unsafe { sentence(error) }) };
        let _ = send.send(result);
    });
    call(&done);
    wait_for(&answer)
}

// ---------------------------------------------------------------------------
// The pictures
// ---------------------------------------------------------------------------

/// A pixel buffer that is kept until it is dropped.
pub(super) struct Picture {
    buffer: *mut c_void,
    pub(super) arrived: Instant,
}
// SAFETY: a CVPixelBuffer may be used and released on any thread.
unsafe impl Send for Picture {}

impl Picture {
    /// Copies the picture into `frame` as NV12 without padding.
    pub(super) fn copy_to(&self, frame: &mut [u8], width: usize, height: usize) {
        // SAFETY: the buffer is retained by `self` and locked while its
        // planes are read, and no row past the height of a plane is read.
        // Both planes of NV12 have `width` bytes in a row, and a row is never
        // longer than the bytes per row.
        unsafe {
            if CVPixelBufferLockBaseAddress(self.buffer, READ_ONLY) != 0 {
                return;
            }
            let (luma, chroma) = frame.split_at_mut(width * height);
            for (plane, target) in [luma, chroma].into_iter().enumerate() {
                let base = CVPixelBufferGetBaseAddressOfPlane(self.buffer, plane);
                let stride = CVPixelBufferGetBytesPerRowOfPlane(self.buffer, plane);
                let rows = CVPixelBufferGetHeightOfPlane(self.buffer, plane);
                if base.is_null() || stride < width {
                    continue;
                }
                for (row, line) in target.chunks_exact_mut(width).enumerate().take(rows) {
                    line.copy_from_slice(std::slice::from_raw_parts(base.add(row * stride), width));
                }
            }
            CVPixelBufferUnlockBaseAddress(self.buffer, READ_ONLY);
        }
    }
}

impl Drop for Picture {
    fn drop(&mut self) {
        // SAFETY: `buffer` was retained when the picture was made.
        unsafe { CVBufferRelease(self.buffer) }
    }
}

define_class!(
    // SAFETY: NSObject has no rules for its subclasses, and Output has no Drop.
    #[unsafe(super(NSObject))]
    #[name = "BackstageScreenOutput"]
    #[ivars = Arc<Shared>]
    struct Output;

    impl Output {
        #[unsafe(method(stream:didOutputSampleBuffer:ofType:))]
        fn output(&self, _stream: *mut AnyObject, sample: *mut c_void, _kind: isize) {
            // SAFETY: `sample` is a CMSampleBuffer for the length of the call.
            // One without a picture says that nothing on the display changed.
            let buffer = unsafe { CMSampleBufferGetImageBuffer(sample) };
            if buffer.is_null() {
                self.ivars().heard();
                return;
            }
            // SAFETY: a live pixel buffer; `Picture` releases it.
            let buffer = unsafe { CVBufferRetain(buffer) };
            let picture = Picture { buffer, arrived: Instant::now() };
            self.ivars().change(|state| {
                state.heard = Some(picture.arrived);
                state.picture = Some(picture);
            });
        }

        #[unsafe(method(stream:didStopWithError:))]
        fn stopped(&self, _stream: *mut AnyObject, error: *mut AnyObject) {
            // SAFETY: the delegate gets an NSError.
            self.ivars().fail(unsafe { sentence(error) });
        }
    }
);

impl Output {
    fn create(shared: Arc<Shared>) -> Retained<Self> {
        for name in [c"SCStreamOutput", c"SCStreamDelegate"] {
            if let Some(protocol) = AnyProtocol::get(name) {
                let class: *const AnyClass = Self::class();
                // SAFETY: a registered class and protocol. Adding one that is
                // already there does nothing.
                unsafe { objc2::ffi::class_addProtocol(class.cast_mut(), protocol) };
            }
        }
        let output = Self::alloc().set_ivars(shared);
        // SAFETY: the signature of NSObject's init.
        unsafe { msg_send![super(output), init] }
    }
}

// ---------------------------------------------------------------------------
// The stream
// ---------------------------------------------------------------------------

/// The display without the windows that are to be left out now.
fn content_filter(display_id: u32) -> Result<Retained<AnyObject>, String> {
    let (send, answer) = mpsc::channel();
    let done = RcBlock::new(move |content: *mut AnyObject, error: *mut AnyObject| {
        // SAFETY: the handler gets the content, or null and an NSError.
        let result = unsafe { Retained::retain(content).map(Handed).ok_or_else(|| sentence(error)) };
        let _ = send.send(result);
    });
    let handler: &DynBlock<dyn Fn(*mut AnyObject, *mut AnyObject)> = &done;
    let shareable = class(c"SCShareableContent")?;
    // SAFETY: the selectors, arguments and results are those of the headers
    // SCShareableContent.h and SCStream.h (macOS 12.3) and of NSArray.
    unsafe {
        // Hidden windows too: the countdown may appear after the start.
        let _: () = msg_send![
            shareable,
            getShareableContentExcludingDesktopWindows: false,
            onScreenWindowsOnly: false,
            completionHandler: handler
        ];
        let Handed(content) = wait_for(&answer)?;
        let displays: Retained<AnyObject> = msg_send![&*content, displays];
        let count: usize = msg_send![&*displays, count];
        let display = (0..count)
            .map(|index| -> Retained<AnyObject> { msg_send![&*displays, objectAtIndex: index] })
            .find(|display| {
                let id: u32 = msg_send![&**display, displayID];
                id == display_id
            })
            .ok_or("The display is not connected any more.")?;
        let hidden: Retained<AnyObject> = msg_send![class(c"NSMutableArray")?, new];
        let windows: Retained<AnyObject> = msg_send![&*content, windows];
        let count: usize = msg_send![&*windows, count];
        for index in 0..count {
            let window: Retained<AnyObject> = msg_send![&*windows, objectAtIndex: index];
            let number: u32 = msg_send![&*window, windowID];
            if left_out(number) {
                let _: () = msg_send![&*hidden, addObject: &*window];
            }
        }
        let filter: Allocated<AnyObject> = msg_send![class(c"SCContentFilter")?, alloc];
        let filter: Option<Retained<AnyObject>> =
            msg_send![filter, initWithDisplay: &*display, excludingWindows: &*hidden];
        filter.ok_or_else(|| "The display could not be captured.".to_string())
    }
}

pub(super) struct Stream {
    stream: Retained<AnyObject>,
    /// The stream does not keep its output and delegate alive.
    _output: Retained<Output>,
    setup: Retained<AnyObject>,
    fps: i32,
    /// How often it was woken up.
    wakes: u32,
    display_id: u32,
    changes: u64,
}

impl Stream {
    pub(super) fn start(request: &ScreenRequest, shared: &Arc<Shared>) -> Result<Self, String> {
        let changes = CHANGES.load(Ordering::SeqCst);
        let filter = content_filter(request.display_id)?;
        let output = Output::create(shared.clone());
        let (x, y, width, height) = request.area;
        let area = CGRect { origin: CGPoint { x, y }, size: CGSize { width, height } };
        let fps = request.fps.max(1) as i32;
        // SAFETY: the selectors and types of SCStream.h (macOS 12.3).
        let (stream, setup) = unsafe {
            let setup: Retained<AnyObject> = msg_send![class(c"SCStreamConfiguration")?, new];
            let _: () = msg_send![&*setup, setWidth: request.width as usize];
            let _: () = msg_send![&*setup, setHeight: request.height as usize];
            let _: () = msg_send![&*setup, setSourceRect: area];
            let _: () = msg_send![&*setup, setMinimumFrameInterval: one_of(fps)];
            let _: () = msg_send![&*setup, setPixelFormat: NV12];
            let _: () = msg_send![&*setup, setColorMatrix: kCVImageBufferYCbCrMatrix_ITU_R_709_2];
            let _: () = msg_send![&*setup, setShowsCursor: request.draw_mouse];
            let _: () = msg_send![&*setup, setQueueDepth: QUEUE_DEPTH];
            let stream: Allocated<AnyObject> = msg_send![class(c"SCStream")?, alloc];
            let stream: Option<Retained<AnyObject>> =
                msg_send![stream, initWithFilter: &*filter, configuration: &*setup, delegate: &*output];
            let stream = stream.ok_or("The screen capture could not be set up.")?;
            let queue = Retained::from_raw(dispatch_queue_create(c"backstage.screen".as_ptr(), std::ptr::null_mut()))
                .ok_or("The screen capture got no queue.")?;
            let mut error: *mut AnyObject = std::ptr::null_mut();
            // 0 is SCStreamOutputTypeScreen.
            let added: bool = msg_send![
                &*stream,
                addStreamOutput: &*output,
                type: 0isize,
                sampleHandlerQueue: &*queue,
                error: &mut error
            ];
            if !added {
                return Err(sentence(error));
            }
            (stream, setup)
        };
        // SAFETY: the handler takes an NSError or null.
        wait_done(|done| unsafe { msg_send![&*stream, startCaptureWithCompletionHandler: done] })?;
        Ok(Self { stream, _output: output, setup, fps, wakes: 0, display_id: request.display_id, changes })
    }

    /// Follows the setting and new capture windows while it runs.
    pub(super) fn follow_windows(&mut self) {
        let changes = CHANGES.load(Ordering::SeqCst);
        if changes == self.changes {
            return;
        }
        self.changes = changes;
        let updated = content_filter(self.display_id).and_then(|filter| {
            // SAFETY: as above.
            wait_done(|done| unsafe {
                msg_send![&*self.stream, updateContentFilter: &*filter, completionHandler: done]
            })
        });
        if let Err(message) = updated {
            eprintln!("The recording keeps showing the same windows: {message}");
        }
    }

    /// Gets a silent stream to report again. Only a change of its setup does
    /// that; the same setup or filter once more does not. So the interval
    /// goes to one frame a second more and back.
    pub(super) fn wake(&mut self) {
        self.wakes += 1;
        let interval = one_of(self.fps + (self.wakes % 2) as i32);
        let nobody: Option<&DynBlock<dyn Fn(*mut AnyObject)>> = None;
        // SAFETY: as above; the handler may be left out.
        unsafe {
            let _: () = msg_send![&*self.setup, setMinimumFrameInterval: interval];
            let _: () = msg_send![&*self.stream, updateConfiguration: &*self.setup, completionHandler: nobody];
        }
    }

    pub(super) fn stop(self) {
        // An error here says that it has already ended.
        // SAFETY: as above.
        let _ = wait_done(|done| unsafe { msg_send![&*self.stream, stopCaptureWithCompletionHandler: done] });
    }
}

//! Grabs one display into memory as a top-down BGRA image, for screenshots.
//! No ffmpeg, no encode: the overlay shows the frame as it is and the PNG is
//! made only for the part the user keeps.
//!
//! - Windows: GDI BitBlt from the screen DC into a 32-bit top-down DIB
//!   section (raw FFI like `capture.rs`). Coordinates are physical desktop
//!   pixels; the grabbing thread is made per-monitor DPI aware first.
//! - macOS: the built-in `screencapture -x` of the display's rectangle in
//!   points (it asks for the Screen Recording permission itself), decoded
//!   with the `png` crate.
//! - Linux X11: XGetImage of the root window through Xlib (already linked by
//!   `cursor_tracker.rs`). A Wayland session is refused earlier by
//!   `capture::ensure_capture_allowed` with the recorder's sentence.

use super::capture::CaptureDisplay;
use super::capture_image::BgraImage;
use super::StudioResult;

/// The whole display, in physical desktop pixels.
pub(crate) fn grab_display(display: &CaptureDisplay) -> StudioResult<BgraImage> {
    platform::grab(display)
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
pub(crate) mod platform {
    use std::ffi::c_void;

    use super::super::capture::win::ensure_thread_dpi_awareness;
    use super::{BgraImage, CaptureDisplay, StudioResult};
    use crate::studio::capture_image::make_opaque;
    use crate::studio::StudioError;

    pub(crate) const SRCCOPY: u32 = 0x00CC_0020;
    /// Also copies layered windows. Measured in `screen_grab_tests.rs`. With
    /// DWM composition (every Windows from 8 on) layered windows are in the
    /// grab without it too, and BitBlt is faster without it, so it is not used.
    #[cfg(test)]
    pub(crate) const CAPTUREBLT: u32 = 0x4000_0000;
    /// The raster operation screenshots use (see `CAPTUREBLT`).
    pub(crate) const GRAB_ROP: u32 = SRCCOPY;

    pub(super) const DIB_RGB_COLORS: u32 = 0;

    #[repr(C)]
    struct BitmapInfoHeader {
        size: u32,
        width: i32,
        height: i32,
        planes: u16,
        bit_count: u16,
        compression: u32,
        size_image: u32,
        x_pels_per_meter: i32,
        y_pels_per_meter: i32,
        clr_used: u32,
        clr_important: u32,
    }

    /// BITMAPINFO with its one (unused) color table entry.
    #[repr(C)]
    pub(super) struct BitmapInfo {
        header: BitmapInfoHeader,
        colors: [u32; 1],
    }

    impl BitmapInfo {
        /// A 32-bit BI_RGB bitmap of `width` x `height` with top-down rows.
        pub(super) fn top_down_32(width: u32, height: u32) -> Self {
            BitmapInfo {
                header: BitmapInfoHeader {
                    size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                    width: width as i32,
                    // Negative: top-down rows.
                    height: -(height as i32),
                    planes: 1,
                    bit_count: 32,
                    compression: 0,
                    size_image: 0,
                    x_pels_per_meter: 0,
                    y_pels_per_meter: 0,
                    clr_used: 0,
                    clr_important: 0,
                },
                colors: [0],
            }
        }
    }

    // Shared with `screen_grab_tests.rs`, so each function is declared once.
    #[link(name = "user32")]
    extern "system" {
        pub(super) fn GetDC(hwnd: isize) -> isize;
        pub(super) fn ReleaseDC(hwnd: isize, dc: isize) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        pub(super) fn CreateCompatibleDC(dc: isize) -> isize;
        pub(super) fn DeleteDC(dc: isize) -> i32;
        pub(super) fn CreateDIBSection(
            dc: isize,
            info: *const BitmapInfo,
            usage: u32,
            bits: *mut *mut c_void,
            section: isize,
            offset: u32,
        ) -> isize;
        pub(super) fn SelectObject(dc: isize, object: isize) -> isize;
        pub(super) fn DeleteObject(object: isize) -> i32;
        #[allow(clippy::too_many_arguments)]
        fn BitBlt(dest: isize, x: i32, y: i32, cx: i32, cy: i32, src: isize, x1: i32, y1: i32, rop: u32) -> i32;
        fn GdiFlush() -> i32;
    }

    pub(crate) fn grab(display: &CaptureDisplay) -> StudioResult<BgraImage> {
        grab_rect(display.x, display.y, display.width, display.height, GRAB_ROP)
    }

    /// The GDI objects of one grab, released in reverse order on drop.
    struct Gdi {
        screen: isize,
        memory: isize,
        bitmap: isize,
        previous: isize,
    }

    impl Drop for Gdi {
        fn drop(&mut self) {
            // SAFETY: every handle was returned by the matching create call
            // in `grab_rect` and is released exactly once here; a zero handle
            // is skipped. The old bitmap is selected back before the DIB
            // section is deleted, as GDI requires.
            unsafe {
                if self.memory != 0 && self.previous != 0 {
                    SelectObject(self.memory, self.previous);
                }
                if self.bitmap != 0 {
                    DeleteObject(self.bitmap);
                }
                if self.memory != 0 {
                    DeleteDC(self.memory);
                }
                if self.screen != 0 {
                    ReleaseDC(0, self.screen);
                }
            }
        }
    }

    /// Copies a rectangle of the virtual desktop (physical pixels) with the
    /// given raster operation. Public in the crate for the measurement test.
    pub(crate) fn grab_rect(x: i32, y: i32, width: u32, height: u32, rop: u32) -> StudioResult<BgraImage> {
        if width == 0 || height == 0 || width > 32_768 || height > 32_768 {
            return Err(StudioError::new("The display has no usable size."));
        }
        ensure_thread_dpi_awareness();
        let failed = |step: &str| StudioError::new(format!("The screen could not be captured ({step} failed)."));
        let info = BitmapInfo::top_down_32(width, height);
        let byte_len = width as usize * height as usize * 4;
        let mut bits: *mut c_void = std::ptr::null_mut();
        let mut gdi = Gdi { screen: 0, memory: 0, bitmap: 0, previous: 0 };
        // SAFETY: plain GDI calls on handles this function owns (`gdi`
        // releases them on every path). `info` is a valid 32-bit BI_RGB
        // BITMAPINFO for `width` x `height`, so CreateDIBSection allocates
        // exactly `byte_len` bytes of pixels at `bits`. GdiFlush makes
        // BitBlt's writes visible before the bytes are read, and the slice
        // covers exactly that allocation, which lives until `gdi` drops.
        unsafe {
            gdi.screen = GetDC(0);
            if gdi.screen == 0 {
                return Err(failed("GetDC"));
            }
            gdi.memory = CreateCompatibleDC(gdi.screen);
            if gdi.memory == 0 {
                return Err(failed("CreateCompatibleDC"));
            }
            gdi.bitmap = CreateDIBSection(gdi.memory, &info, DIB_RGB_COLORS, &mut bits, 0, 0);
            if gdi.bitmap == 0 || bits.is_null() {
                return Err(failed("CreateDIBSection"));
            }
            gdi.previous = SelectObject(gdi.memory, gdi.bitmap);
            if gdi.previous == 0 {
                return Err(failed("SelectObject"));
            }
            if BitBlt(gdi.memory, 0, 0, width as i32, height as i32, gdi.screen, x, y, rop) == 0 {
                return Err(failed("BitBlt"));
            }
            GdiFlush();
            let source = std::slice::from_raw_parts(bits as *const u8, byte_len);
            let mut pixels = Vec::with_capacity(byte_len);
            pixels.extend_from_slice(source);
            make_opaque(&mut pixels);
            BgraImage::new(width, height, pixels)
        }
    }
}

// ---------------------------------------------------------------------------
// macOS
// ---------------------------------------------------------------------------

#[cfg(target_os = "macos")]
mod platform {
    use std::process::{Command, Stdio};

    use super::{BgraImage, CaptureDisplay, StudioResult};
    use crate::studio::capture_image::decode_png;
    use crate::studio::StudioError;

    pub(super) fn grab(display: &CaptureDisplay) -> StudioResult<BgraImage> {
        // `screencapture -R` takes global points; a display's physical
        // position and size are its points times its own scale factor.
        let scale = if display.scale_factor > 0.0 { display.scale_factor } else { 1.0 };
        // One argument, so a negative x of a display left of the main one
        // can never be read as an option.
        let region = format!(
            "-R{},{},{},{}",
            (display.x as f64 / scale).round() as i64,
            (display.y as f64 / scale).round() as i64,
            (display.width as f64 / scale).round() as i64,
            (display.height as f64 / scale).round() as i64,
        );
        let folder = tempfile::tempdir()
            .map_err(|e| StudioError::new(format!("Cannot create a temporary folder: {e}")))?;
        let file = folder.path().join("grab.png");
        // A fixed program; every argument is built here from numbers and a
        // path this function made. No shell.
        let status = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-t", "png"])
            .arg(&region)
            .arg(&file)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| StudioError::new(format!("Cannot run screencapture: {e}")))?;
        if !status.success() || !file.is_file() {
            return Err(StudioError::new(
                "The screen could not be captured. Allow Backstage in System Settings, Privacy and Security, Screen Recording.",
            ));
        }
        let bytes = std::fs::read(&file)
            .map_err(|e| StudioError::new(format!("Cannot read the captured screen: {e}")))?;
        decode_png(&bytes)
    }
}

// ---------------------------------------------------------------------------
// Linux (X11)
// ---------------------------------------------------------------------------

#[cfg(target_os = "linux")]
mod platform {
    use std::ffi::{c_char, c_int, c_uint, c_ulong, c_void};

    use super::{BgraImage, CaptureDisplay, StudioResult};
    use crate::studio::StudioError;

    const Z_PIXMAP: c_int = 2;
    const LSB_FIRST: c_int = 0;

    /// The function table at the end of XImage (`struct funcs` of Xlib.h).
    /// Only `destroy_image` is called; the rest is there for the layout.
    #[allow(dead_code)]
    #[repr(C)]
    struct XImageFuncs {
        create_image: *const c_void,
        destroy_image: Option<unsafe extern "C" fn(*mut XImage) -> c_int>,
        get_pixel: *const c_void,
        put_pixel: *const c_void,
        sub_image: *const c_void,
        add_pixel: *const c_void,
    }

    /// XImage of Xlib.h, field for field (some only for the layout).
    #[allow(dead_code)]
    #[repr(C)]
    struct XImage {
        width: c_int,
        height: c_int,
        xoffset: c_int,
        format: c_int,
        data: *mut c_char,
        byte_order: c_int,
        bitmap_unit: c_int,
        bitmap_bit_order: c_int,
        bitmap_pad: c_int,
        depth: c_int,
        bytes_per_line: c_int,
        bits_per_pixel: c_int,
        red_mask: c_ulong,
        green_mask: c_ulong,
        blue_mask: c_ulong,
        obdata: *mut c_char,
        f: XImageFuncs,
    }

    #[link(name = "X11")]
    extern "C" {
        fn XOpenDisplay(name: *const c_char) -> *mut c_void;
        fn XCloseDisplay(display: *mut c_void) -> c_int;
        fn XDefaultRootWindow(display: *mut c_void) -> c_ulong;
        #[allow(clippy::too_many_arguments)]
        fn XGetImage(
            display: *mut c_void,
            drawable: c_ulong,
            x: c_int,
            y: c_int,
            width: c_uint,
            height: c_uint,
            plane_mask: c_ulong,
            format: c_int,
        ) -> *mut XImage;
    }

    /// Bit position and width of a channel mask, e.g. 0xff0000 is (16, 8).
    fn mask_shift(mask: c_ulong) -> (u32, u32) {
        if mask == 0 {
            return (0, 0);
        }
        (mask.trailing_zeros(), (mask >> mask.trailing_zeros()).trailing_ones())
    }

    fn channel(value: u32, mask: c_ulong, (shift, bits): (u32, u32)) -> u8 {
        if bits == 0 {
            return 0;
        }
        let raw = (value as u64 & mask as u64) >> shift;
        if bits >= 8 {
            (raw >> (bits - 8)) as u8
        } else {
            ((raw * 255) / ((1u64 << bits) - 1)) as u8
        }
    }

    pub(super) fn grab(display: &CaptureDisplay) -> StudioResult<BgraImage> {
        if display.width == 0 || display.height == 0 {
            return Err(StudioError::new("The display has no usable size."));
        }
        // SAFETY: the connection is checked for null and closed once at the
        // end. XGetImage returns null or an XImage that Xlib allocated; its
        // fields are read through the struct above, which has the layout of
        // Xlib.h, and `data` holds `bytes_per_line * height` bytes. The image
        // is freed through its own destroy function, as XDestroyImage does.
        unsafe {
            let connection = XOpenDisplay(std::ptr::null());
            if connection.is_null() {
                return Err(StudioError::new(
                    "No X11 display was found (DISPLAY is not set), so the screen cannot be captured.",
                ));
            }
            let root = XDefaultRootWindow(connection);
            let image = XGetImage(
                connection,
                root,
                display.x,
                display.y,
                display.width,
                display.height,
                !0,
                Z_PIXMAP,
            );
            if image.is_null() {
                XCloseDisplay(connection);
                return Err(StudioError::new("The screen could not be captured (XGetImage failed)."));
            }
            let result = convert(&*image);
            if let Some(destroy) = (*image).f.destroy_image {
                destroy(image);
            }
            XCloseDisplay(connection);
            result
        }
    }

    /// 32-bit ZPixmap to BGRA, any channel masks and either byte order.
    fn convert(image: &XImage) -> StudioResult<BgraImage> {
        if image.bits_per_pixel != 32 || image.data.is_null() || image.width <= 0 || image.height <= 0 {
            return Err(StudioError::new(format!(
                "This X11 screen uses {} bits per pixel, which screenshots do not support.",
                image.bits_per_pixel
            )));
        }
        let width = image.width as usize;
        let height = image.height as usize;
        let stride = image.bytes_per_line as usize;
        // SAFETY: Xlib allocated `bytes_per_line * height` bytes at `data`.
        let data = unsafe { std::slice::from_raw_parts(image.data as *const u8, stride * height) };
        let red = mask_shift(image.red_mask);
        let green = mask_shift(image.green_mask);
        let blue = mask_shift(image.blue_mask);
        let mut pixels = Vec::with_capacity(width * height * 4);
        for row in data.chunks_exact(stride).take(height) {
            for bytes in row[..width * 4].chunks_exact(4) {
                let quad = [bytes[0], bytes[1], bytes[2], bytes[3]];
                let value = if image.byte_order == LSB_FIRST {
                    u32::from_le_bytes(quad)
                } else {
                    u32::from_be_bytes(quad)
                };
                pixels.extend_from_slice(&[
                    channel(value, image.blue_mask, blue),
                    channel(value, image.green_mask, green),
                    channel(value, image.red_mask, red),
                    255,
                ]);
            }
        }
        BgraImage::new(width as u32, height as u32, pixels)
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
mod platform {
    use super::{BgraImage, CaptureDisplay, StudioResult};
    use crate::studio::StudioError;

    pub(super) fn grab(_display: &CaptureDisplay) -> StudioResult<BgraImage> {
        Err(StudioError::new("Screenshots are not available on this system."))
    }
}

#[cfg(test)]
#[path = "screen_grab_tests.rs"]
mod tests;

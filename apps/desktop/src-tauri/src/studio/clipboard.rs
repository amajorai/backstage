//! Puts a screenshot on the system clipboard.
//!
//! - Windows: CF_DIB (bottom-up 32-bit rows, what most apps paste) and the
//!   registered "PNG" format (what browsers, Office and chat apps prefer),
//!   both set in one clipboard session, raw FFI. Works from memory, so it
//!   runs at the same time as the file write.
//! - macOS: `osascript` reads the saved file as `«class PNGf»`. The path is
//!   passed as a script argument (`on run argv`), never put into the script.
//! - Linux: `xclip -selection clipboard -t image/png -i <file>` when xclip
//!   is installed; otherwise the screenshot is not copied and the caller
//!   reports why.
//!
//! Every function here blocks: call it from a blocking thread.

use std::path::Path;

use super::capture_image::BgraImage;

/// Copies an image. Windows uses the pixels and the PNG bytes; macOS and
/// Linux read the saved file at `path`, which must exist already. The error
/// is a sentence for the user.
pub(crate) fn copy_image(image: &BgraImage, png: &[u8], path: &Path) -> Result<(), String> {
    platform::copy(image, png, path)
}

/// Copies a screenshot that is already saved (`studio_screenshot_copy`).
pub(crate) fn copy_saved_file(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let png = std::fs::read(path).map_err(|e| format!("The screenshot could not be read: {e}"))?;
        let image = super::capture_image::decode_png(&png).map_err(|e| e.to_string())?;
        platform::copy(&image, &png, path)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let empty = BgraImage {
            width: 0,
            height: 0,
            pixels: Vec::new(),
        };
        platform::copy(&empty, &[], path)
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::ffi::c_void;
    use std::path::Path;
    use std::time::Duration;

    use super::BgraImage;
    use crate::studio::capture_image::dib_bottom_up;

    const CF_DIB: u32 = 8;
    const GMEM_MOVEABLE: u32 = 0x0002;

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(owner: isize) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(format: u32, memory: isize) -> isize;
        fn RegisterClipboardFormatW(name: *const u16) -> u32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(flags: u32, bytes: usize) -> isize;
        fn GlobalLock(memory: isize) -> *mut c_void;
        fn GlobalUnlock(memory: isize) -> i32;
        fn GlobalFree(memory: isize) -> isize;
    }

    /// Closes the clipboard when the copy ends, on every path.
    struct Session;

    impl Drop for Session {
        fn drop(&mut self) {
            // SAFETY: only created after OpenClipboard succeeded.
            unsafe {
                CloseClipboard();
            }
        }
    }

    /// Another app can hold the clipboard for a moment; try for about 250 ms.
    fn open() -> Result<Session, String> {
        for _ in 0..25 {
            // SAFETY: OpenClipboard(NULL) takes no pointer. It associates
            // the clipboard with the current task, which is enough to set data.
            if unsafe { OpenClipboard(0) } != 0 {
                return Ok(Session);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        Err("Another app is using the clipboard. Try Copy again.".to_string())
    }

    /// Hands `bytes` to the clipboard under `format`. On success the
    /// clipboard owns the memory; on failure it is freed here.
    fn put(format: u32, bytes: &[u8]) -> Result<(), String> {
        let failed = || "The clipboard did not take the image.".to_string();
        // SAFETY: GlobalAlloc returns a movable block of at least
        // `bytes.len()` bytes (or 0, checked). It is locked, filled with
        // exactly that many bytes and unlocked before SetClipboardData. The
        // clipboard owns the block when SetClipboardData succeeds; otherwise
        // it is freed once here.
        unsafe {
            let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            if memory == 0 {
                return Err(failed());
            }
            let target = GlobalLock(memory);
            if target.is_null() {
                GlobalFree(memory);
                return Err(failed());
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), target as *mut u8, bytes.len());
            GlobalUnlock(memory);
            if SetClipboardData(format, memory) == 0 {
                GlobalFree(memory);
                return Err(failed());
            }
        }
        Ok(())
    }

    pub(super) fn copy(image: &BgraImage, png: &[u8], _path: &Path) -> Result<(), String> {
        let dib = dib_bottom_up(image);
        let name: Vec<u16> = "PNG\0".encode_utf16().collect();
        // SAFETY: `name` is a NUL-terminated UTF-16 string alive for the call.
        let png_format = unsafe { RegisterClipboardFormatW(name.as_ptr()) };
        let _session = open()?;
        // SAFETY: the clipboard is open (`_session`).
        if unsafe { EmptyClipboard() } == 0 {
            return Err("The clipboard could not be cleared.".to_string());
        }
        put(CF_DIB, &dib)?;
        if png_format != 0 && !png.is_empty() {
            // The DIB is already there, so a failed PNG still leaves a
            // pasteable image; only the DIB decides success.
            let _ = put(png_format, png);
        }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use std::path::Path;
    use std::process::{Command, Stdio};

    use super::BgraImage;

    pub(super) fn copy(_image: &BgraImage, _png: &[u8], path: &Path) -> Result<(), String> {
        // The script is fixed text; the file path arrives as `item 1 of argv`.
        let output = Command::new("/usr/bin/osascript")
            .args([
                "-e",
                "on run argv",
                "-e",
                "set the clipboard to (read (POSIX file (item 1 of argv)) as «class PNGf»)",
                "-e",
                "end run",
            ])
            .arg(path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .output()
            .map_err(|e| format!("Cannot run osascript to copy the screenshot: {e}"))?;
        if output.status.success() {
            Ok(())
        } else {
            Err("macOS did not let Backstage copy the screenshot to the clipboard.".to_string())
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};

    use super::BgraImage;

    /// `xclip` from PATH, looked up without a shell.
    fn find_xclip() -> Option<PathBuf> {
        let paths = std::env::var_os("PATH")?;
        std::env::split_paths(&paths)
            .map(|dir| dir.join("xclip"))
            .find(|candidate| candidate.is_file())
    }

    pub(super) fn copy(_image: &BgraImage, _png: &[u8], path: &Path) -> Result<(), String> {
        let Some(xclip) = find_xclip() else {
            return Err("Install xclip to copy screenshots to the clipboard. The file was saved.".to_string());
        };
        // xclip forks a child that serves the selection and the parent exits
        // at once. All streams are null so the child holds none of ours.
        let status = Command::new(xclip)
            .args(["-selection", "clipboard", "-t", "image/png", "-i"])
            .arg(path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| format!("Cannot run xclip to copy the screenshot: {e}"))?;
        if status.success() {
            Ok(())
        } else {
            Err("xclip could not copy the screenshot to the clipboard.".to_string())
        }
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
mod platform {
    use std::path::Path;

    use super::BgraImage;

    pub(super) fn copy(_image: &BgraImage, _png: &[u8], _path: &Path) -> Result<(), String> {
        Err("Copying images is not available on this system.".to_string())
    }
}

#[cfg(test)]
#[path = "clipboard_tests.rs"]
mod tests;

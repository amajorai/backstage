// Real-screen checks of `screen_grab.rs`. They need a desktop session, so
// they are ignored by default. Run them by hand, best in release:
//   cargo test --release --features bria --lib screen_grab -- --ignored --nocapture

#[cfg(target_os = "windows")]
mod windows {
    use std::ffi::c_void;
    use std::time::Instant;

    use crate::studio::capture::win::ensure_thread_dpi_awareness;
    use crate::studio::capture::RectPx;
    use crate::studio::capture_image::{crop, encode_png};
    use crate::studio::clipboard::copy_image;
    use crate::studio::screen_grab::platform::{grab_rect, CAPTUREBLT, GRAB_ROP, SRCCOPY};
    use crate::studio::screenshot_files::write_new_file;
    use crate::studio::elapsed_ms;

    #[link(name = "user32")]
    extern "system" {
        fn GetSystemMetrics(index: i32) -> i32;
        fn GetDC(hwnd: isize) -> isize;
        fn ReleaseDC(hwnd: isize, dc: isize) -> i32;
        #[allow(clippy::too_many_arguments)]
        fn CreateWindowExW(
            ex_style: u32,
            class: *const u16,
            title: *const u16,
            style: u32,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            parent: isize,
            menu: isize,
            instance: isize,
            param: *const c_void,
        ) -> isize;
        fn DestroyWindow(hwnd: isize) -> i32;
        fn ShowWindow(hwnd: isize, command: i32) -> i32;
        #[allow(clippy::too_many_arguments)]
        fn UpdateLayeredWindow(
            hwnd: isize,
            dst_dc: isize,
            dst_point: *const [i32; 2],
            size: *const [i32; 2],
            src_dc: isize,
            src_point: *const [i32; 2],
            key: u32,
            blend: *const [u8; 4],
            flags: u32,
        ) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateCompatibleDC(dc: isize) -> isize;
        fn DeleteDC(dc: isize) -> i32;
        fn CreateDIBSection(dc: isize, info: *const [u32; 11], usage: u32, bits: *mut *mut c_void, section: isize, offset: u32) -> isize;
        fn SelectObject(dc: isize, object: isize) -> isize;
        fn DeleteObject(object: isize) -> i32;
    }

    fn primary_size() -> (u32, u32) {
        ensure_thread_dpi_awareness();
        // SAFETY: plain integer queries (SM_CXSCREEN, SM_CYSCREEN).
        unsafe { (GetSystemMetrics(0) as u32, GetSystemMetrics(1) as u32) }
    }

    fn median(mut values: Vec<f64>) -> f64 {
        values.sort_by(|a, b| a.total_cmp(b));
        values[values.len() / 2]
    }

    #[test]
    #[ignore = "grabs the real screen, sets the clipboard and writes a temp file; run by hand"]
    fn measure_screenshot_pipeline() {
        let (width, height) = primary_size();
        println!("[measure] primary display {width} x {height}, build {}", if cfg!(debug_assertions) { "debug" } else { "release" });
        for (name, rop) in [("SRCCOPY", SRCCOPY), ("SRCCOPY|CAPTUREBLT", SRCCOPY | CAPTUREBLT)] {
            let _ = grab_rect(0, 0, width, height, rop).unwrap();
            let runs: Vec<f64> = (0..7)
                .map(|_| {
                    let t = Instant::now();
                    let image = grab_rect(0, 0, width, height, rop).unwrap();
                    assert_eq!(image.pixels.len(), width as usize * height as usize * 4);
                    elapsed_ms(t)
                })
                .collect();
            println!("[measure] grab {name}: median {:.1} ms, min {:.1} ms", median(runs.clone()), runs.iter().cloned().fold(f64::MAX, f64::min));
        }

        let started = Instant::now();
        let t = Instant::now();
        let frame = grab_rect(0, 0, width, height, GRAB_ROP).unwrap();
        let grab_ms = elapsed_ms(t);
        let area = RectPx {
            x: (width.saturating_sub(1920) / 2) as i32,
            y: (height.saturating_sub(1080) / 2) as i32,
            width: width.min(1920),
            height: height.min(1080),
        };
        let t = Instant::now();
        let part = crop(&frame, &area);
        let crop_ms = elapsed_ms(t);
        let t = Instant::now();
        let png = encode_png(&part).unwrap();
        let encode_ms = elapsed_ms(t);
        let t = Instant::now();
        copy_image(&part, &png, std::path::Path::new("")).unwrap();
        let copy_ms = elapsed_ms(t);
        let commit_to_clipboard = crop_ms + encode_ms + copy_ms;
        let folder = tempfile::tempdir().unwrap();
        let t = Instant::now();
        write_new_file(folder.path(), "Backstage Screenshot measure", &png).unwrap();
        let save_ms = elapsed_ms(t);
        println!(
            "[measure] area {}x{}: grab {grab_ms:.1} ms, crop {crop_ms:.1} ms, encode {encode_ms:.1} ms ({} KB), copy {copy_ms:.1} ms, save {save_ms:.1} ms, commit to clipboard {commit_to_clipboard:.1} ms, total {:.1} ms",
            part.width,
            part.height,
            png.len() / 1024,
            elapsed_ms(started)
        );

        let t = Instant::now();
        let full_png = encode_png(&frame).unwrap();
        let full_encode = elapsed_ms(t);
        let t = Instant::now();
        write_new_file(folder.path(), "Backstage Screenshot measure full", &full_png).unwrap();
        let full_save = elapsed_ms(t);
        println!(
            "[measure] full {width}x{height}: grab {grab_ms:.1} ms, encode {full_encode:.1} ms ({} KB), save {full_save:.1} ms, grab to file {:.1} ms",
            full_png.len() / 1024,
            grab_ms + full_encode + full_save
        );
    }

    /// A topmost layered popup filled with one opaque color through
    /// UpdateLayeredWindow, so no message loop is needed to paint it.
    struct LayeredWindow(isize);

    impl LayeredWindow {
        fn open(x: i32, y: i32, size: i32, bgra: [u8; 4]) -> Self {
            const WS_POPUP: u32 = 0x8000_0000;
            const WS_EX_LAYERED: u32 = 0x0008_0000;
            const WS_EX_TOPMOST: u32 = 0x0000_0008;
            const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
            const WS_EX_NOACTIVATE: u32 = 0x0800_0000;
            let class: Vec<u16> = "Static\0".encode_utf16().collect();
            let title: Vec<u16> = "\0".encode_utf16().collect();
            // SAFETY: test-only GDI and window calls with handles created
            // here and released here; the DIB section has `size * size` 32-bit
            // pixels, which is what the slice covers.
            unsafe {
                let hwnd = CreateWindowExW(
                    WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                    class.as_ptr(),
                    title.as_ptr(),
                    WS_POPUP,
                    x,
                    y,
                    size,
                    size,
                    0,
                    0,
                    0,
                    std::ptr::null(),
                );
                assert_ne!(hwnd, 0, "CreateWindowExW failed");
                let screen = GetDC(0);
                let memory = CreateCompatibleDC(screen);
                let header: [u32; 11] = [40, size as u32, (-size) as u32, 1 | (32 << 16), 0, 0, 0, 0, 0, 0, 0];
                let mut bits: *mut c_void = std::ptr::null_mut();
                let bitmap = CreateDIBSection(memory, &header, 0, &mut bits, 0, 0);
                assert!(bitmap != 0 && !bits.is_null());
                let pixels = std::slice::from_raw_parts_mut(bits as *mut u8, (size * size * 4) as usize);
                for pixel in pixels.chunks_exact_mut(4) {
                    pixel.copy_from_slice(&bgra);
                }
                let previous = SelectObject(memory, bitmap);
                let blend = [0u8, 0, 255, 1];
                let ok = UpdateLayeredWindow(hwnd, screen, &[x, y], &[size, size], memory, &[0, 0], 0, &blend, 2);
                assert_ne!(ok, 0, "UpdateLayeredWindow failed");
                ShowWindow(hwnd, 4);
                SelectObject(memory, previous);
                DeleteObject(bitmap);
                DeleteDC(memory);
                ReleaseDC(0, screen);
                Self(hwnd)
            }
        }
    }

    impl Drop for LayeredWindow {
        fn drop(&mut self) {
            // SAFETY: the window was created by `open` on this thread.
            unsafe {
                DestroyWindow(self.0);
            }
        }
    }

    #[test]
    #[ignore = "shows a window on the real screen; run by hand"]
    fn layered_windows_are_in_the_grab() {
        ensure_thread_dpi_awareness();
        let magenta = [255u8, 0, 255, 255];
        let window = LayeredWindow::open(120, 120, 160, magenta);
        std::thread::sleep(std::time::Duration::from_millis(400));
        for (name, rop) in [("SRCCOPY", SRCCOPY), ("SRCCOPY|CAPTUREBLT", SRCCOPY | CAPTUREBLT)] {
            let image = grab_rect(180, 180, 16, 16, rop).unwrap();
            let all = image.pixels.chunks_exact(4).all(|p| p == magenta);
            println!("[measure] layered window visible with {name}: {all}");
            if rop == GRAB_ROP {
                assert!(all, "the raster operation screenshots use must show layered windows");
            }
        }
        drop(window);
    }
}

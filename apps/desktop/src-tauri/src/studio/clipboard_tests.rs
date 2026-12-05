// `clipboard.rs` against the real clipboard. Ignored by default (it replaces
// what the user copied); run by hand:
//   cargo test --features bria --lib clipboard -- --ignored --nocapture

#[cfg(target_os = "windows")]
#[test]
#[ignore = "replaces the clipboard contents; run by hand"]
fn copy_puts_a_dib_and_a_png_on_the_clipboard() {
    use super::copy_image;
    use crate::studio::capture_image::{encode_png, BgraImage};

    #[link(name = "user32")]
    extern "system" {
        fn IsClipboardFormatAvailable(format: u32) -> i32;
        fn RegisterClipboardFormatW(name: *const u16) -> u32;
    }

    let pixels: Vec<u8> = (0..64 * 32).flat_map(|i| [i as u8, 0x40, 0x80, 255]).collect();
    let image = BgraImage::new(64, 32, pixels).unwrap();
    let png = encode_png(&image).unwrap();
    copy_image(&image, &png, std::path::Path::new("")).unwrap();
    let name: Vec<u16> = "PNG\0".encode_utf16().collect();
    // SAFETY: plain queries; `name` is NUL-terminated and alive for the call.
    let (dib, png_available) = unsafe {
        let png_format = RegisterClipboardFormatW(name.as_ptr());
        (IsClipboardFormatAvailable(8) != 0, IsClipboardFormatAvailable(png_format) != 0)
    };
    assert!(dib, "CF_DIB is on the clipboard");
    assert!(png_available, "PNG is on the clipboard");
}

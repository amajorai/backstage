// Pure pixel work of `capture_image.rs`.

use super::*;

/// A width x height image where every pixel encodes its own position.
fn pattern(width: u32, height: u32) -> BgraImage {
    let mut pixels = Vec::new();
    for y in 0..height {
        for x in 0..width {
            pixels.extend_from_slice(&[x as u8, y as u8, (x ^ y) as u8, 255]);
        }
    }
    BgraImage::new(width, height, pixels).unwrap()
}

fn rect(x: f64, y: f64, width: f64, height: f64) -> RectInput {
    RectInput { x, y, width, height }
}

#[test]
fn new_checks_the_pixel_count() {
    assert!(BgraImage::new(2, 2, vec![0; 16]).is_ok());
    assert!(BgraImage::new(2, 2, vec![0; 15]).is_err());
    assert!(BgraImage::new(0, 2, Vec::new()).is_err());
}

#[test]
fn make_opaque_sets_every_alpha() {
    let mut pixels = vec![1, 2, 3, 0, 4, 5, 6, 7];
    make_opaque(&mut pixels);
    assert_eq!(pixels, vec![1, 2, 3, 255, 4, 5, 6, 255]);
}

#[test]
fn crop_rect_rounds_and_clamps_to_the_frame() {
    let r = crop_rect(&rect(10.4, 20.6, 100.0, 50.0), 1920, 1080, 1920, 1080).unwrap();
    assert_eq!(r, RectPx { x: 10, y: 21, width: 100, height: 50 });
    let r = crop_rect(&rect(-50.0, -50.0, 100.0, 100.0), 1920, 1080, 1920, 1080).unwrap();
    assert_eq!(r, RectPx { x: 0, y: 0, width: 50, height: 50 });
    let r = crop_rect(&rect(1900.0, 1000.0, 500.0, 500.0), 1920, 1080, 1920, 1080).unwrap();
    assert_eq!(r, RectPx { x: 1900, y: 1000, width: 20, height: 80 });
}

#[test]
fn crop_rect_takes_a_drag_up_and_left() {
    let r = crop_rect(&rect(300.0, 200.0, -100.0, -50.0), 1920, 1080, 1920, 1080).unwrap();
    assert_eq!(r, RectPx { x: 200, y: 150, width: 100, height: 50 });
}

#[test]
fn crop_rect_scales_to_a_frame_of_another_size() {
    // A display that says 1440x900 but delivered a 2880x1800 frame.
    let r = crop_rect(&rect(100.0, 100.0, 200.0, 100.0), 1440, 900, 2880, 1800).unwrap();
    assert_eq!(r, RectPx { x: 200, y: 200, width: 400, height: 200 });
}

#[test]
fn crop_rect_refuses_empty_and_invalid_input() {
    assert!(crop_rect(&rect(10.0, 10.0, 0.0, 10.0), 100, 100, 100, 100).is_none());
    assert!(crop_rect(&rect(200.0, 10.0, 10.0, 10.0), 100, 100, 100, 100).is_none());
    assert!(crop_rect(&rect(f64::NAN, 0.0, 10.0, 10.0), 100, 100, 100, 100).is_none());
    assert!(crop_rect(&rect(0.0, 0.0, f64::INFINITY, 10.0), 100, 100, 100, 100).is_none());
    assert!(crop_rect(&rect(0.0, 0.0, 10.0, 10.0), 0, 100, 100, 100).is_none());
    // Huge values saturate instead of overflowing.
    let r = crop_rect(&rect(-1e300, -1e300, 2e300, 2e300), 100, 100, 100, 100).unwrap();
    assert_eq!(r, RectPx { x: 0, y: 0, width: 100, height: 100 });
}

#[test]
fn crop_copies_the_right_pixels() {
    let image = pattern(8, 6);
    let part = crop(&image, &RectPx { x: 2, y: 3, width: 4, height: 2 });
    assert_eq!((part.width, part.height), (4, 2));
    assert_eq!(&part.pixels[0..4], &[2, 3, 2 ^ 3, 255]);
    let last = part.pixels.len() - 4;
    assert_eq!(&part.pixels[last..], &[5, 4, 5 ^ 4, 255]);
}

#[test]
fn crop_clamps_a_rect_outside_the_image() {
    let image = pattern(8, 6);
    let part = crop(&image, &RectPx { x: 7, y: 5, width: 10, height: 10 });
    assert_eq!((part.width, part.height), (1, 1));
    assert_eq!(&part.pixels, &[7, 5, 7 ^ 5, 255]);
}

#[test]
fn whole_rect_is_recognized() {
    let image = pattern(8, 6);
    assert!(is_whole(&image, &RectPx { x: 0, y: 0, width: 8, height: 6 }));
    assert!(!is_whole(&image, &RectPx { x: 0, y: 0, width: 8, height: 5 }));
}

#[test]
fn png_round_trip_keeps_every_pixel() {
    let image = pattern(37, 23);
    let png = encode_png(&image).unwrap();
    assert_eq!(&png[0..8], b"\x89PNG\r\n\x1a\n");
    let back = decode_png(&png).unwrap();
    assert_eq!(back, image);
}

#[test]
fn decode_png_reads_rgba_and_grayscale() {
    for (color, channels) in [(png::ColorType::Rgba, 4usize), (png::ColorType::Grayscale, 1)] {
        let mut bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut bytes, 2, 1);
            encoder.set_color(color);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().unwrap();
            let data: Vec<u8> = (0..2 * channels).map(|i| (i * 40) as u8).collect();
            writer.write_image_data(&data).unwrap();
        }
        let image = decode_png(&bytes).unwrap();
        assert_eq!((image.width, image.height), (2, 1));
        assert!(image.pixels.chunks_exact(4).all(|p| p[3] == 255));
        if channels == 1 {
            assert_eq!(&image.pixels[4..8], &[40, 40, 40, 255]);
        } else {
            // RGBA (0, 40, 80, _) becomes BGRA (80, 40, 0, 255).
            assert_eq!(&image.pixels[0..4], &[80, 40, 0, 255]);
        }
    }
}

#[test]
fn decode_png_refuses_garbage() {
    assert!(decode_png(b"not a png").is_err());
}

#[test]
fn bmp_file_is_a_top_down_32_bit_bitmap() {
    let image = pattern(3, 2);
    let bmp = bmp_file(&image);
    assert_eq!(&bmp[0..2], b"BM");
    assert_eq!(u32::from_le_bytes(bmp[2..6].try_into().unwrap()) as usize, bmp.len());
    assert_eq!(u32::from_le_bytes(bmp[10..14].try_into().unwrap()) as usize, BMP_HEADER_LEN);
    assert_eq!(u32::from_le_bytes(bmp[14..18].try_into().unwrap()), 40);
    assert_eq!(i32::from_le_bytes(bmp[18..22].try_into().unwrap()), 3);
    assert_eq!(i32::from_le_bytes(bmp[22..26].try_into().unwrap()), -2);
    assert_eq!(u16::from_le_bytes(bmp[28..30].try_into().unwrap()), 32);
    assert_eq!(&bmp[BMP_HEADER_LEN..], &image.pixels[..]);
}

#[test]
fn dib_rows_are_bottom_up() {
    let image = pattern(2, 3);
    let dib = dib_bottom_up(&image);
    assert_eq!(i32::from_le_bytes(dib[8..12].try_into().unwrap()), 3);
    let rows = &dib[40..];
    // The first stored row is the last image row (y = 2).
    assert_eq!(&rows[0..4], &[0, 2, 2, 255]);
    assert_eq!(&rows[rows.len() - 8..rows.len() - 4], &[0, 0, 0, 255]);
}

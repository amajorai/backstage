//! Pixel work for screenshots, all in memory: the image type every capture
//! module shares, cropping, PNG encode and decode, the BMP the overlay shows
//! and the DIB the Windows clipboard takes.
//!
//! Pixels are BGRA, 8 bits per channel, rows top-down and packed (stride is
//! `width * 4`), alpha 255. That is the layout GDI hands out, so a grab on
//! Windows needs no conversion at all.

use super::capture::{RectInput, RectPx};
use super::{StudioError, StudioResult};

/// A captured image: top-down BGRA rows, alpha 255.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BgraImage {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

impl BgraImage {
    /// An image from BGRA pixels. The pixel count must match the size.
    pub fn new(width: u32, height: u32, pixels: Vec<u8>) -> StudioResult<Self> {
        if width == 0 || height == 0 || pixels.len() != width as usize * height as usize * 4 {
            return Err(StudioError::new("The captured image has no pixels or a wrong size."));
        }
        Ok(Self { width, height, pixels })
    }

    fn stride(&self) -> usize {
        self.width as usize * 4
    }
}

/// Sets the alpha byte of every BGRA pixel to 255. Screen pixels carry no
/// meaningful alpha (GDI leaves it 0), and PNG viewers would show them clear.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn make_opaque(pixels: &mut [u8]) {
    for pixel in pixels.chunks_exact_mut(4) {
        pixel[3] = 255;
    }
}

// ---------------------------------------------------------------------------
// Crop
// ---------------------------------------------------------------------------

/// The pixel rectangle of an image for a rectangle the overlay sent in
/// physical pixels relative to the display's top-left. When the frame has a
/// different size than the display said (a Retina grab on macOS can), the
/// rectangle is scaled to the frame. None when nothing is left after the
/// clamp to the frame.
pub(crate) fn crop_rect(
    rect: &RectInput,
    display_width: u32,
    display_height: u32,
    image_width: u32,
    image_height: u32,
) -> Option<RectPx> {
    let finite = rect.x.is_finite() && rect.y.is_finite() && rect.width.is_finite() && rect.height.is_finite();
    if !finite || display_width == 0 || display_height == 0 {
        return None;
    }
    let scale_x = image_width as f64 / display_width as f64;
    let scale_y = image_height as f64 / display_height as f64;
    // A negative size is a drag up or to the left; normalize it.
    let (x0, x1) = order(rect.x, rect.x + rect.width);
    let (y0, y1) = order(rect.y, rect.y + rect.height);
    // `as i64` saturates, so huge values are safe.
    let left = ((x0 * scale_x).round() as i64).clamp(0, image_width as i64);
    let top = ((y0 * scale_y).round() as i64).clamp(0, image_height as i64);
    let right = ((x1 * scale_x).round() as i64).clamp(0, image_width as i64);
    let bottom = ((y1 * scale_y).round() as i64).clamp(0, image_height as i64);
    if right <= left || bottom <= top {
        return None;
    }
    Some(RectPx {
        x: left as i32,
        y: top as i32,
        width: (right - left) as u32,
        height: (bottom - top) as u32,
    })
}

fn order(a: f64, b: f64) -> (f64, f64) {
    if a <= b {
        (a, b)
    } else {
        (b, a)
    }
}

/// True when the rectangle is the whole image, so no copy is needed.
pub(crate) fn is_whole(image: &BgraImage, rect: &RectPx) -> bool {
    rect.x == 0 && rect.y == 0 && rect.width == image.width && rect.height == image.height
}

/// Copies a rectangle out of an image. `rect` must lie inside the image
/// (`crop_rect` guarantees that); it is clamped again here anyway.
pub(crate) fn crop(image: &BgraImage, rect: &RectPx) -> BgraImage {
    if image.width == 0 || image.height == 0 {
        return image.clone();
    }
    let left = (rect.x.max(0) as u32).min(image.width - 1);
    let top = (rect.y.max(0) as u32).min(image.height - 1);
    let width = rect.width.clamp(1, image.width - left);
    let height = rect.height.clamp(1, image.height - top);
    let row_bytes = width as usize * 4;
    let mut pixels = Vec::with_capacity(row_bytes * height as usize);
    let stride = image.stride();
    for row in top..top + height {
        let start = row as usize * stride + left as usize * 4;
        pixels.extend_from_slice(&image.pixels[start..start + row_bytes]);
    }
    BgraImage { width, height, pixels }
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

/// Encodes an image as an 8-bit RGB PNG at the fast compression level
/// (fdeflate). Screen pixels are opaque, so the alpha channel is left out:
/// a quarter less data to filter and compress.
pub(crate) fn encode_png(image: &BgraImage) -> StudioResult<Vec<u8>> {
    let failed = |e: png::EncodingError| StudioError::new(format!("The PNG could not be encoded: {e}"));
    let mut rgb = Vec::with_capacity(image.width as usize * image.height as usize * 3);
    for pixel in image.pixels.chunks_exact(4) {
        rgb.extend_from_slice(&[pixel[2], pixel[1], pixel[0]]);
    }
    let mut out = Vec::with_capacity(rgb.len() / 3 + 1024);
    {
        let mut encoder = png::Encoder::new(&mut out, image.width, image.height);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(failed)?;
        writer.write_image_data(&rgb).map_err(failed)?;
        writer.finish().map_err(failed)?;
    }
    Ok(out)
}

/// Decodes a PNG (any color type and depth) into a BGRA image. Used by the
/// macOS grab and the Windows clipboard; Linux needs it only in tests.
#[cfg_attr(target_os = "linux", allow(dead_code))]
pub(crate) fn decode_png(bytes: &[u8]) -> StudioResult<BgraImage> {
    let failed = |e: png::DecodingError| StudioError::new(format!("The PNG could not be read: {e}"));
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    // 16-bit to 8-bit, palette and low bit depths to full channels.
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().map_err(failed)?;
    let mut buffer = vec![0u8; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buffer).map_err(failed)?;
    let channels = match info.color_type {
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        png::ColorType::Indexed => {
            return Err(StudioError::new("The PNG uses a palette that could not be expanded."));
        }
    };
    let width = info.width as usize;
    let mut pixels = Vec::with_capacity(width * info.height as usize * 4);
    for row in buffer.chunks_exact(info.line_size).take(info.height as usize) {
        for source in row[..width * channels].chunks_exact(channels) {
            let (r, g, b) = match channels {
                1 | 2 => (source[0], source[0], source[0]),
                _ => (source[0], source[1], source[2]),
            };
            pixels.extend_from_slice(&[b, g, r, 255]);
        }
    }
    BgraImage::new(info.width, info.height, pixels)
}

// ---------------------------------------------------------------------------
// BMP and DIB
// ---------------------------------------------------------------------------

/// Size of BITMAPFILEHEADER plus BITMAPINFOHEADER.
pub(crate) const BMP_HEADER_LEN: usize = 14 + 40;

/// BITMAPINFOHEADER for 32-bit BI_RGB pixels. A negative height means the
/// rows are stored top-down.
fn info_header(width: u32, height: i32) -> [u8; 40] {
    let mut header = [0u8; 40];
    let image_bytes = width.saturating_mul(height.unsigned_abs()).saturating_mul(4);
    header[0..4].copy_from_slice(&40u32.to_le_bytes());
    header[4..8].copy_from_slice(&(width as i32).to_le_bytes());
    header[8..12].copy_from_slice(&height.to_le_bytes());
    header[12..14].copy_from_slice(&1u16.to_le_bytes());
    header[14..16].copy_from_slice(&32u16.to_le_bytes());
    // 16..20 compression BI_RGB (0).
    header[20..24].copy_from_slice(&image_bytes.to_le_bytes());
    // 2835 pixels per meter is 72 dpi.
    header[24..28].copy_from_slice(&2835i32.to_le_bytes());
    header[28..32].copy_from_slice(&2835i32.to_le_bytes());
    header
}

/// A complete top-down 32-bit BMP file, which every webview decodes without
/// any compression work: the frozen frame the overlay shows.
pub(crate) fn bmp_file(image: &BgraImage) -> Vec<u8> {
    let total = BMP_HEADER_LEN + image.pixels.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"BM");
    out.extend_from_slice(&(total.min(u32::MAX as usize) as u32).to_le_bytes());
    out.extend_from_slice(&[0, 0, 0, 0]);
    out.extend_from_slice(&(BMP_HEADER_LEN as u32).to_le_bytes());
    out.extend_from_slice(&info_header(image.width, -(image.height as i32)));
    out.extend_from_slice(&image.pixels);
    out
}

/// The CF_DIB form of an image: BITMAPINFOHEADER and bottom-up 32-bit rows,
/// which is what most Windows apps read when they paste.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) fn dib_bottom_up(image: &BgraImage) -> Vec<u8> {
    let mut out = Vec::with_capacity(40 + image.pixels.len());
    out.extend_from_slice(&info_header(image.width, image.height as i32));
    let stride = image.stride();
    for row in image.pixels.chunks_exact(stride).rev() {
        out.extend_from_slice(row);
    }
    out
}

#[cfg(test)]
#[path = "capture_image_tests.rs"]
mod tests;

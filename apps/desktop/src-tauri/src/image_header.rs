//! What kind of image a file is, read from its header and checked against
//! its extension. Shared by every place Rust takes an image file it did not
//! make: an agent tool's image (`tools::files`) and an old project's
//! background image (`studio::background_image`).
//!
//! The checks go past the first bytes, so a file that only starts like an
//! image (a text file that begins with `BM`, say) is not taken for one.

/// An image format Backstage reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ImageKind {
    Png,
    Jpeg,
    Gif,
    Webp,
    Bmp,
}

/// The sizes a BMP info header can have (core, v1 to v5 and the two Adobe
/// variants).
const BMP_INFO_HEADER_SIZES: &[u32] = &[12, 40, 52, 56, 64, 108, 124];

impl ImageKind {
    pub(crate) fn mime(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Gif => "image/gif",
            Self::Webp => "image/webp",
            Self::Bmp => "image/bmp",
        }
    }

    /// The kind a lower case file extension names.
    pub(crate) fn from_extension(extension: &str) -> Option<Self> {
        match extension {
            "png" => Some(Self::Png),
            "jpg" | "jpeg" => Some(Self::Jpeg),
            "gif" => Some(Self::Gif),
            "webp" => Some(Self::Webp),
            "bmp" => Some(Self::Bmp),
            _ => None,
        }
    }
}

/// The kind of image `bytes`, a whole file, hold, from a full header check:
/// - PNG: the signature and an `IHDR` chunk of 13 bytes first;
/// - JPEG: start of image followed by a marker;
/// - GIF: `GIF87a` or `GIF89a` and the screen descriptor;
/// - WebP: a RIFF header whose size fits the file, `WEBP` and a `VP8`,
///   `VP8L` or `VP8X` chunk;
/// - BMP: `BM`, a file size field equal to the file length, zero reserved
///   fields, a pixel offset inside the file and a known info header size.
pub(crate) fn kind_of(bytes: &[u8]) -> Option<ImageKind> {
    if is_png(bytes) {
        return Some(ImageKind::Png);
    }
    if bytes.len() >= 4 && bytes.starts_with(&[0xFF, 0xD8, 0xFF]) && bytes[3] >= 0xC0 {
        return Some(ImageKind::Jpeg);
    }
    if bytes.len() >= 13 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        return Some(ImageKind::Gif);
    }
    if is_webp(bytes) {
        return Some(ImageKind::Webp);
    }
    if is_bmp(bytes) {
        return Some(ImageKind::Bmp);
    }
    None
}

/// The kind of image `bytes` hold when it is the kind `extension` (any case)
/// names, so a file must be what its name says.
pub(crate) fn kind_matching_extension(bytes: &[u8], extension: &str) -> Option<ImageKind> {
    let named = ImageKind::from_extension(&extension.to_ascii_lowercase())?;
    kind_of(bytes).filter(|kind| *kind == named)
}

fn u32_le(bytes: &[u8], at: usize) -> Option<u32> {
    let field: [u8; 4] = bytes.get(at..at + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(field))
}

fn is_png(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A])
        && bytes.get(8..12) == Some([0, 0, 0, 13].as_slice())
        && bytes.get(12..16) == Some(b"IHDR".as_slice())
}

fn is_webp(bytes: &[u8]) -> bool {
    let Some(riff_size) = u32_le(bytes, 4) else {
        return false;
    };
    bytes.starts_with(b"RIFF")
        && bytes.get(8..12) == Some(b"WEBP".as_slice())
        && bytes.get(12..15) == Some(b"VP8".as_slice())
        && u64::from(riff_size) + 8 <= bytes.len() as u64
}

fn is_bmp(bytes: &[u8]) -> bool {
    let (Some(file_size), Some(reserved), Some(pixel_offset), Some(info_size)) =
        (u32_le(bytes, 2), u32_le(bytes, 6), u32_le(bytes, 10), u32_le(bytes, 14))
    else {
        return false;
    };
    bytes.starts_with(b"BM")
        && file_size as usize == bytes.len()
        && reserved == 0
        && (pixel_offset as usize) < bytes.len()
        && BMP_INFO_HEADER_SIZES.contains(&info_size)
}

#[cfg(test)]
#[path = "image_header_tests.rs"]
mod tests;

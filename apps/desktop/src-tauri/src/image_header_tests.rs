//! Tests for `image_header`.

use super::*;

/// The smallest PNG header: signature and an `IHDR` chunk.
fn png() -> Vec<u8> {
    let mut bytes = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13];
    bytes.extend_from_slice(b"IHDR");
    bytes.extend_from_slice(&[0; 17]);
    bytes
}

/// A BMP of `len` bytes with a valid file header and a v1 info header.
fn bmp(len: u32) -> Vec<u8> {
    let mut bytes = b"BM".to_vec();
    bytes.extend_from_slice(&len.to_le_bytes());
    bytes.extend_from_slice(&[0; 4]);
    bytes.extend_from_slice(&54u32.to_le_bytes());
    bytes.extend_from_slice(&40u32.to_le_bytes());
    bytes.resize(len as usize, 0);
    bytes
}

fn webp() -> Vec<u8> {
    let mut bytes = b"RIFF".to_vec();
    bytes.extend_from_slice(&12u32.to_le_bytes());
    bytes.extend_from_slice(b"WEBPVP8 ");
    bytes.extend_from_slice(&[0; 4]);
    bytes
}

#[test]
fn every_kind_is_known_by_its_full_header() {
    assert_eq!(kind_of(&png()), Some(ImageKind::Png));
    assert_eq!(kind_of(&[0xFF, 0xD8, 0xFF, 0xE0, 0, 16]), Some(ImageKind::Jpeg));
    assert_eq!(kind_of(b"GIF89a\x01\x00\x01\x00\x00\x00\x00"), Some(ImageKind::Gif));
    assert_eq!(kind_of(&webp()), Some(ImageKind::Webp));
    assert_eq!(kind_of(&bmp(70)), Some(ImageKind::Bmp));
}

#[test]
fn a_file_that_only_starts_like_an_image_is_not_one() {
    // `BM` with a size field that is not the file length, as any text file
    // starting with those letters has.
    assert_eq!(kind_of(b"BMW parts list, page 1 of 3, kept for the garage"), None);
    let mut wrong_size = bmp(70);
    wrong_size.push(0);
    assert_eq!(kind_of(&wrong_size), None);
    let mut reserved = bmp(70);
    reserved[6] = 1;
    assert_eq!(kind_of(&reserved), None);
    // A PNG signature without its header chunk, a JPEG start without a
    // marker, a GIF without its screen descriptor.
    assert_eq!(kind_of(&png()[..12]), None);
    assert_eq!(kind_of(&[0xFF, 0xD8, 0xFF]), None);
    assert_eq!(kind_of(b"GIF89a"), None);
    // A RIFF file that is not a WebP, and a WebP cut short.
    assert_eq!(kind_of(b"RIFF\x04\x00\x00\x00AVI LIST"), None);
    assert_eq!(kind_of(&webp()[..18]), None);
    assert_eq!(kind_of(b"-----BEGIN OPENSSH PRIVATE KEY-----"), None);
    assert_eq!(kind_of(b""), None);
}

#[test]
fn the_extension_must_name_the_kind_the_header_shows() {
    assert_eq!(kind_matching_extension(&png(), "PNG"), Some(ImageKind::Png));
    assert_eq!(kind_matching_extension(&[0xFF, 0xD8, 0xFF, 0xE1], "jpeg"), Some(ImageKind::Jpeg));
    assert_eq!(kind_matching_extension(&png(), "jpg"), None);
    assert_eq!(kind_matching_extension(&png(), "txt"), None);
    assert_eq!(kind_matching_extension(&bmp(70), "bmp"), Some(ImageKind::Bmp));
}

//! Tests of the embedding models on this computer.

use super::*;
use image::{ExtendedColorType, ImageEncoder, Rgb, RgbImage};

/// Encode a solid-color 64×64 image as lossless WebP — the same container
/// format preview thumbnails are stored in (`canvas.toDataURL("image/webp")`).
fn solid_webp(r: u8, g: u8, b: u8) -> Vec<u8> {
    let img = RgbImage::from_pixel(64, 64, Rgb([r, g, b]));
    let mut buf = Vec::new();
    image::codecs::webp::WebPEncoder::new_lossless(&mut buf)
        .write_image(img.as_raw(), 64, 64, ExtendedColorType::Rgb8)
        .expect("encode webp fixture");
    buf
}

fn cosine(a: &[f32], b: &[f32]) -> f32 {
    let dot: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    let na: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let nb: f32 = b.iter().map(|x| x * x).sum::<f32>().sqrt();
    dot / (na * nb)
}

/// The progress is the size of the model folder, read while the download
/// still writes. Windows lists such a file with 0 bytes until it is closed.
#[test]
fn the_size_counts_a_file_that_is_still_being_written() {
    use std::io::Write;
    let dir = tempfile::tempdir().unwrap();
    let blobs = dir.path().join("blobs");
    std::fs::create_dir(&blobs).unwrap();
    std::fs::write(dir.path().join("config.json"), [0u8; 10]).unwrap();
    let mut part = std::fs::File::create(blobs.join("model.part")).unwrap();
    part.write_all(&[0u8; 4096]).unwrap();
    assert_eq!(dir_size(dir.path()), 4106);
    part.write_all(&[0u8; 4096]).unwrap();
    assert_eq!(dir_size(dir.path()), 8202);
}

/// Acceptance test for the local embedding feature. Proves the three things
/// builds can't: (1) both models emit 768-dim vectors matching the vec0
/// schema, (2) fastembed actually decodes WebP previews, (3) a text query
/// retrieves the matching image (alignment + `search_query:` prefix work).
///
/// Ignored by default: downloads ~700 MB of models on first run.
/// Run with: `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml -- --ignored --nocapture`
#[test]
#[ignore = "downloads about 700 MB of models; run by hand"]
fn nomic_embeds_dims_webp_and_alignment() {
    let cache = std::env::temp_dir().join("bs_embed_acceptance_test");

    let mut image_model = ImageEmbedding::try_new(
        ImageInitOptions::new(ImageEmbeddingModel::NomicEmbedVisionV15)
            .with_cache_dir(cache.clone()),
    )
    .expect("load nomic-embed-vision");
    let mut text_model = TextEmbedding::try_new(
        TextInitOptions::new(EmbeddingModel::NomicEmbedTextV15).with_cache_dir(cache),
    )
    .expect("load nomic-embed-text");

    // (2) WebP must decode and (1) the vector must be 768-dim.
    let red_webp = solid_webp(220, 20, 20);
    let image_embeddings = image_model
        .embed_bytes(&[red_webp.as_slice()], None)
        .expect("embed webp image (decode path)");
    let image_vec = &image_embeddings[0];
    assert_eq!(image_vec.len(), 768, "image embedding must be 768-dim");

    let text_embeddings = text_model
        .embed(
            vec![
                "search_query: a solid red image".to_string(),
                "search_query: a solid blue image".to_string(),
            ],
            None,
        )
        .expect("embed text queries");
    assert_eq!(text_embeddings[0].len(), 768, "text embedding must be 768-dim");

    // (3) The red image must align more with the "red" caption than "blue".
    let sim_red = cosine(image_vec, &text_embeddings[0]);
    let sim_blue = cosine(image_vec, &text_embeddings[1]);
    println!("cosine(red image, 'red') = {sim_red}; cosine(red image, 'blue') = {sim_blue}");
    assert!(
        sim_red > sim_blue,
        "text→image alignment broken: red image should match 'red' caption more than 'blue' (red={sim_red}, blue={sim_blue})"
    );
}

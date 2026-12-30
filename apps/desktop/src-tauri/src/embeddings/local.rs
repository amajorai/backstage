//! The embedding models on this computer: download, load, use, unload.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use fastembed::{
    EmbeddingModel, ImageEmbedding, ImageEmbeddingModel, ImageInitOptions, TextEmbedding,
    TextInitOptions,
};
use tauri::{AppHandle, Emitter, Manager};

use super::*;

/// Approximate combined on-disk size of the two models, used only as the
/// denominator for the download progress bar (text ~522 MB + vision ~357 MB).
const EMBED_MODELS_TOTAL_BYTES: u64 = 922_514_521;

// ── Local embedding engine (fastembed / ONNX, in-process) ────────────────────
//
// nomic-embed-vision-v1.5 embeds image thumbnails and nomic-embed-text-v1.5
// embeds text queries; both are 768-dim and share an aligned space. Models are
// loaded lazily on first use and dropped after an idle timeout to free RAM.

const MODEL_MARKER: &str = ".models-installed";

/// Lazily-loaded embedding models plus idle-unload bookkeeping. Held in Tauri
/// managed state. The models are kept behind individual mutexes so a text query
/// and an image embed don't block each other unnecessarily.
pub struct LocalEmbedder {
    text: Mutex<Option<TextEmbedding>>,
    image: Mutex<Option<ImageEmbedding>>,
    last_used: Mutex<Instant>,
    /// Seconds of inactivity before models are unloaded. 0 = never unload.
    idle_secs: Mutex<u64>,
    cache_dir: PathBuf,
}

impl LocalEmbedder {
    pub fn new(cache_dir: PathBuf, idle_secs: u64) -> Self {
        Self {
            text: Mutex::new(None),
            image: Mutex::new(None),
            last_used: Mutex::new(Instant::now()),
            idle_secs: Mutex::new(idle_secs),
            cache_dir,
        }
    }

    fn touch(&self) {
        if let Ok(mut t) = self.last_used.lock() {
            *t = Instant::now();
        }
    }

    fn new_text_model(&self) -> Result<TextEmbedding, String> {
        TextEmbedding::try_new(
            TextInitOptions::new(EmbeddingModel::NomicEmbedTextV15)
                .with_cache_dir(self.cache_dir.clone())
                .with_show_download_progress(true),
        )
        .map_err(|e| format!("Failed to load text embedding model: {e}"))
    }

    fn new_image_model(&self) -> Result<ImageEmbedding, String> {
        ImageEmbedding::try_new(
            ImageInitOptions::new(ImageEmbeddingModel::NomicEmbedVisionV15)
                .with_cache_dir(self.cache_dir.clone())
                .with_show_download_progress(true),
        )
        .map_err(|e| format!("Failed to load image embedding model: {e}"))
    }
}

fn marker_path(cache_dir: &Path) -> PathBuf {
    cache_dir.join(MODEL_MARKER)
}

/// Recursively sum the byte size of every file under `dir`. Used to derive
/// download progress without depending on fastembed/hf-hub internals. Each file
/// is asked for its size: Windows lists a file that is still being written with
/// its old size, which kept the progress at 0%. Links are not counted, the file
/// they point to is.
fn dir_size(dir: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            total += dir_size(&entry.path());
        } else if let Ok(meta) = std::fs::metadata(entry.path()) {
            total += meta.len();
        }
    }
    total
}

#[tauri::command]
pub fn embedding_model_status(state: State<LocalEmbedder>) -> Result<serde_json::Value, String> {
    let installed = marker_path(&state.cache_dir).exists();
    let loaded = state
        .text
        .lock()
        .map(|t| t.is_some())
        .unwrap_or(false)
        || state.image.lock().map(|i| i.is_some()).unwrap_or(false);
    Ok(serde_json::json!({ "installed": installed, "loaded": loaded }))
}

/// Download (or warm) both embedding models. fastembed pulls the ONNX weights +
/// tokenizer from HuggingFace into `cache_dir` on first construction; subsequent
/// calls are fast. Progress is printed by fastembed to stderr, so the UI shows a
/// "started/finished" spinner around this call.
#[tauri::command]
pub async fn download_embedding_models(
    app: AppHandle,
    state: State<'_, LocalEmbedder>,
) -> Result<(), String> {
    let cache_dir = state.cache_dir.clone();
    std::fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;

    let _ = app.emit("embedding-download-started", ());

    let cd_text = cache_dir.clone();
    let cd_image = cache_dir.clone();

    // Poll the cache directory size while fastembed downloads, emitting a real
    // percentage. fastembed only prints progress to stderr, so this is how the
    // UI gets a moving bar without depending on its internals.
    let done = Arc::new(AtomicBool::new(false));
    let poll_done = Arc::clone(&done);
    let poll_dir = cache_dir.clone();
    let poll_app = app.clone();
    let poller = tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(400));
        loop {
            ticker.tick().await;
            if poll_done.load(Ordering::Relaxed) {
                break;
            }
            // Hold just under 100% until the download truly finishes.
            let downloaded =
                dir_size(&poll_dir).min(EMBED_MODELS_TOTAL_BYTES - 1);
            let _ = poll_app.emit(
                "embedding-download-progress",
                serde_json::json!({
                    "downloaded": downloaded,
                    "total": EMBED_MODELS_TOTAL_BYTES,
                }),
            );
        }
    });

    // fastembed construction is blocking (downloads + initializes ONNX sessions).
    let result =
        tauri::async_runtime::spawn_blocking(move || -> Result<(TextEmbedding, ImageEmbedding), String> {
            let text = TextEmbedding::try_new(
                TextInitOptions::new(EmbeddingModel::NomicEmbedTextV15)
                    .with_cache_dir(cd_text)
                    .with_show_download_progress(true),
            )
            .map_err(|e| format!("Failed to download text model: {e}"))?;
            let image = ImageEmbedding::try_new(
                ImageInitOptions::new(ImageEmbeddingModel::NomicEmbedVisionV15)
                    .with_cache_dir(cd_image)
                    .with_show_download_progress(true),
            )
            .map_err(|e| format!("Failed to download image model: {e}"))?;
            Ok((text, image))
        })
        .await;

    // Stop the poller no matter how the download ended.
    done.store(true, Ordering::Relaxed);
    let _ = poller.await;

    let (text_model, image_model) = result.map_err(|e| e.to_string())??;

    // Warm the state with the freshly loaded models and mark as installed.
    if let Ok(mut t) = state.text.lock() {
        *t = Some(text_model);
    }
    if let Ok(mut i) = state.image.lock() {
        *i = Some(image_model);
    }
    std::fs::write(marker_path(&cache_dir), b"").map_err(|e| e.to_string())?;
    state.touch();

    // Final 100% tick, then a completion signal.
    let _ = app.emit(
        "embedding-download-progress",
        serde_json::json!({
            "downloaded": EMBED_MODELS_TOTAL_BYTES,
            "total": EMBED_MODELS_TOTAL_BYTES,
        }),
    );
    let _ = app.emit("embedding-download-finished", ());
    Ok(())
}

/// Embed a single image (data URL or raw base64) into a 768-dim vector using
/// nomic-embed-vision-v1.5.
#[tauri::command]
pub fn embed_image(state: State<LocalEmbedder>, data_url: String) -> Result<Vec<f32>, String> {
    let base64_data = data_url
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&data_url);
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data)
        .map_err(|e| format!("Invalid image data: {e}"))?;

    let mut guard = state.image.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        *guard = Some(state.new_image_model()?);
    }
    let model = guard.as_mut().ok_or("Image model unavailable")?;

    let embeddings = model
        .embed_bytes(&[bytes.as_slice()], None)
        .map_err(|e| format!("Image embedding failed: {e}"))?;
    drop(guard);
    state.touch();

    embeddings
        .into_iter()
        .next()
        .ok_or_else(|| "Image embedding produced no output".to_string())
}

/// Embed a text query into a 768-dim vector using nomic-embed-text-v1.5.
/// nomic's retrieval convention prefixes queries with `search_query: `, which is
/// what aligns text vectors with nomic-embed-vision image vectors.
#[tauri::command]
pub fn embed_text(state: State<LocalEmbedder>, text: String) -> Result<Vec<f32>, String> {
    let prefixed = format!("search_query: {text}");

    let mut guard = state.text.lock().map_err(|e| e.to_string())?;
    if guard.is_none() {
        *guard = Some(state.new_text_model()?);
    }
    let model = guard.as_mut().ok_or("Text model unavailable")?;

    let embeddings = model
        .embed(vec![prefixed], None)
        .map_err(|e| format!("Text embedding failed: {e}"))?;
    drop(guard);
    state.touch();

    embeddings
        .into_iter()
        .next()
        .ok_or_else(|| "Text embedding produced no output".to_string())
}

/// Update the idle-unload timeout (seconds; 0 = never unload).
#[tauri::command]
pub fn set_embedding_idle_timeout(state: State<LocalEmbedder>, secs: u64) -> Result<(), String> {
    if let Ok(mut s) = state.idle_secs.lock() {
        *s = secs;
    }
    Ok(())
}

/// Drop loaded models from memory immediately.
#[tauri::command]
pub fn unload_embedding_models(state: State<LocalEmbedder>) -> Result<(), String> {
    if let Ok(mut t) = state.text.lock() {
        *t = None;
    }
    if let Ok(mut i) = state.image.lock() {
        *i = None;
    }
    Ok(())
}

/// Background loop: unload models after the configured idle period. Spawned once
/// at startup. Checks every 30s; a timeout of 0 disables unloading.
pub fn spawn_idle_unloader(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(30));
        loop {
            ticker.tick().await;
            let state = app.state::<LocalEmbedder>();
            let idle_secs = state.idle_secs.lock().map(|s| *s).unwrap_or(0);
            if idle_secs == 0 {
                continue;
            }
            let idle_for = state
                .last_used
                .lock()
                .map(|t| t.elapsed().as_secs())
                .unwrap_or(0);
            if idle_for < idle_secs {
                continue;
            }
            let text_loaded = state.text.lock().map(|t| t.is_some()).unwrap_or(false);
            let image_loaded = state.image.lock().map(|i| i.is_some()).unwrap_or(false);
            if text_loaded || image_loaded {
                if let Ok(mut t) = state.text.lock() {
                    *t = None;
                }
                if let Ok(mut i) = state.image.lock() {
                    *i = None;
                }
            }
        }
    });
}

#[cfg(test)]
#[path = "local_tests.rs"]
mod tests;

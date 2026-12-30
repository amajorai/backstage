//! From a grabbed frame to a screenshot: crop, PNG, clipboard and file.
//! `screenshot.rs` decides what is grabbed and when.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::capture::RectPx;
use super::capture_image::{crop, encode_png, is_whole, BgraImage};
use super::capture_settings::{load, CaptureSettings};
use super::screenshot_files::{base_name, local_now, save_folder, write_new_file};
use super::{capture_log, clipboard, elapsed_ms, uuid_v4, StudioError, StudioResult};

pub const SCREENSHOT_TAKEN_EVENT: &str = "capture-screenshot-taken";

#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotTimings {
    pub grab_ms: f64,
    pub crop_ms: f64,
    pub encode_ms: f64,
    pub copy_ms: f64,
    pub save_ms: f64,
    pub total_ms: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotResult {
    pub id: String,
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub copied: bool,
    pub copy_error: Option<String>,
    pub timings: ScreenshotTimings,
}

/// Copies when the setting asks for it; (copied, error, ms).
fn copy_step(settings: &CaptureSettings, image: &BgraImage, png: &[u8], path: &Path, started: Instant) -> (bool, Option<String>, f64) {
    if !settings.copy_to_clipboard {
        return (false, None, 0.0);
    }
    let t = Instant::now();
    let outcome = clipboard::copy_image(image, png, path);
    let ms = elapsed_ms(t);
    capture_log("copy", ms);
    capture_log("clipboard-ready", elapsed_ms(started));
    match outcome {
        Ok(()) => (true, None, ms),
        Err(error) => (false, Some(error), ms),
    }
}

fn save_step(folder: &Path, png: &[u8], started: Instant) -> StudioResult<(PathBuf, f64)> {
    let t = Instant::now();
    let path = write_new_file(folder, &base_name(&local_now()), png)
        .map_err(|e| StudioError::new(format!("The screenshot could not be saved: {e}")))?;
    let ms = elapsed_ms(t);
    capture_log("save", ms);
    capture_log("file-written", elapsed_ms(started));
    Ok((path, ms))
}

/// The blocking part of a screenshot. `started` is when the user acted
/// (commit, or the display shortcut).
fn pipeline(
    frame: &BgraImage,
    rect: Option<RectPx>,
    settings: &CaptureSettings,
    folder: &Path,
    grab_ms: f64,
    started: Instant,
) -> StudioResult<ScreenshotResult> {
    let t = Instant::now();
    let cropped = rect.filter(|rect| !is_whole(frame, rect)).map(|rect| crop(frame, &rect));
    let image = cropped.as_ref().unwrap_or(frame);
    let crop_ms = elapsed_ms(t);
    capture_log("crop", crop_ms);

    let t = Instant::now();
    let png = encode_png(image)?;
    let encode_ms = elapsed_ms(t);
    capture_log("encode", encode_ms);

    // Windows copies from memory, in parallel with the write. macOS and
    // Linux hand the written file to the clipboard tool.
    let ((path, save_ms), (copied, copy_error, copy_ms)) = if cfg!(target_os = "windows") {
        std::thread::scope(|scope| {
            let copy = scope.spawn(|| copy_step(settings, image, &png, folder, started));
            let saved = save_step(folder, &png, started);
            let copy = copy
                .join()
                .unwrap_or_else(|_| (false, Some("Copying to the clipboard failed.".to_string()), 0.0));
            saved.map(|saved| (saved, copy))
        })?
    } else {
        let saved = save_step(folder, &png, started)?;
        let copy = copy_step(settings, image, &png, &saved.0, started);
        (saved, copy)
    };
    let total_ms = elapsed_ms(started);
    capture_log("total", total_ms);
    Ok(ScreenshotResult {
        id: uuid_v4(),
        path: path.to_string_lossy().into_owned(),
        width: image.width,
        height: image.height,
        copied,
        copy_error,
        timings: ScreenshotTimings { grab_ms, crop_ms, encode_ms, copy_ms, save_ms, total_ms },
    })
}

/// Runs the pipeline off the async threads and tells every window.
pub(crate) async fn finish(app: &AppHandle, frame: Arc<BgraImage>, rect: Option<RectPx>, grab_ms: f64, started: Instant) -> StudioResult<ScreenshotResult> {
    let settings = load(app);
    let folder = save_folder(app, settings.save_folder.as_deref())?;
    let result = tauri::async_runtime::spawn_blocking(move || pipeline(&frame, rect, &settings, &folder, grab_ms, started))
        .await
        .map_err(|e| StudioError::new(format!("The screenshot could not be made: {e}")))??;
    // The save folder can be anywhere, and the asset protocol and the fs
    // plugin reach only listed folders. The preview card may load just this
    // file, and "Edit in Backstage" may read it.
    if !result.path.is_empty() {
        let _ = app.asset_protocol_scope().allow_file(&result.path);
        if let Some(scope) = tauri_plugin_fs::FsExt::try_fs_scope(app) {
            let _ = scope.allow_file(&result.path);
        }
    }
    let _ = app.emit(SCREENSHOT_TAKEN_EVENT, &result);
    Ok(result)
}

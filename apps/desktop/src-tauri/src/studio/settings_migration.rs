//! Moves the capture settings and the chosen ffmpeg program out of
//! `settings.json`, which the page can write through the store plugin, into
//! `private_settings`, once, at startup.
//!
//! The capture settings move after the checks a new save gets
//! (`capture_settings::migrated`), so a save folder the page typed into the
//! store is dropped. The ffmpeg program does not move: any page could have
//! written that key, and the next run would have started the program it
//! names. A user who chose their own ffmpeg picks it once more in the ffmpeg
//! dialog. Both keys are then removed from `settings.json`.

use std::path::Path;

use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use super::capture_settings;
use crate::private_settings::{self, CAPTURE_KEY, FFMPEG_PATH_KEY, MIGRATED_KEY};

const SHARED_STORE: &str = "settings.json";

/// Runs the move unless it already ran. Failures are logged and the app
/// starts with default capture settings; the next start tries again.
pub(crate) fn run(app: &AppHandle, app_data_dir: &Path) {
    if private_settings::is_set(app_data_dir, MIGRATED_KEY) {
        return;
    }
    if let Err(error) = migrate(app, app_data_dir) {
        eprintln!("[settings] moving the capture settings failed: {error}");
    }
}

fn migrate(app: &AppHandle, app_data_dir: &Path) -> Result<(), String> {
    let store = app.store(SHARED_STORE).map_err(|e| e.to_string())?;
    let capture = store.get(CAPTURE_KEY).and_then(|value| capture_settings::migrated(app, value));
    private_settings::update(app_data_dir, |values| {
        if let Some(capture) = capture {
            values.entry(CAPTURE_KEY.to_string()).or_insert(capture);
        }
        values.insert(MIGRATED_KEY.to_string(), serde_json::Value::Bool(true));
    })
    .map_err(|e| e.to_string())?;
    let had_keys = store.delete(CAPTURE_KEY) | store.delete(FFMPEG_PATH_KEY);
    if had_keys {
        store.save().map_err(|e| e.to_string())?;
    }
    Ok(())
}

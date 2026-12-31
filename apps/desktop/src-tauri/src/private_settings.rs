//! Settings only Rust reads and writes: the capture toolbar settings with the
//! screenshot folder (`capture`) and the ffmpeg program the user chose
//! (`studio_ffmpeg_path`), plus the marker of the one-time move of both.
//!
//! The two settings used to be keys of `settings.json`, which the page can
//! write through the store plugin, so the page could point the screenshot
//! folder or the ffmpeg program anywhere. They now live in
//! `<app data>/private/settings.json`, a plain JSON file read and written
//! with `std::fs`. It never goes through the store plugin, which keeps every
//! store it opens in a table the page can reach by id. The window's file
//! access is denied the whole folder (`secret_folders::protected_dirs` and
//! `capabilities/default.json`), the file is not one of
//! `plugin_guard::STORE_FILES`, and backups neither save nor restore it.
//! "Delete Workspace" empties it (`reset`).
//!
//! `studio::settings_migration` moves the two keys out of `settings.json`
//! once, at startup.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{Map, Value};

/// The folder in the app data folder that holds the file.
pub(crate) const PRIVATE_DIR: &str = "private";
const FILE_NAME: &str = "settings.json";
const TEMP_NAME: &str = "settings.json.tmp";

/// The capture toolbar settings (`studio::capture_settings::CaptureSettings`).
pub(crate) const CAPTURE_KEY: &str = "capture";
/// The display chosen for recordings and the last area
/// (`studio::capture_displays::Saved`).
pub(crate) const CAPTURE_DISPLAY_KEY: &str = "captureDisplay";
/// Set once the user was told that Backstage stays in the tray
/// (`studio::background`).
pub(crate) const TRAY_NOTICE_KEY: &str = "trayNoticeShown";
/// The ffmpeg program the user picked, an absolute path.
pub(crate) const FFMPEG_PATH_KEY: &str = "studio_ffmpeg_path";
/// The SHA-256 of that program when the user picked it. A file that no
/// longer matches is not run.
pub(crate) const FFMPEG_SHA256_KEY: &str = "studio_ffmpeg_sha256";
/// Set once the capture settings were moved out of `settings.json`.
pub(crate) const MIGRATED_KEY: &str = "sharedSettingsMigrated";

/// One writer at a time, so two changes cannot drop each other.
static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// The file, below `app_data_dir`.
pub(crate) fn file_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(PRIVATE_DIR).join(FILE_NAME)
}

/// The value saved under `key`, if any.
pub(crate) fn get(app_data_dir: &Path, key: &str) -> Option<Value> {
    read_all(app_data_dir).remove(key)
}

/// Whether `key` is saved as `true` (a marker).
pub(crate) fn is_set(app_data_dir: &Path, key: &str) -> bool {
    get(app_data_dir, key).and_then(|value| value.as_bool()).unwrap_or(false)
}

/// Changes the saved values with `change` and writes them back, replacing
/// the file in one step so a crash leaves the old or the new file.
pub(crate) fn update(app_data_dir: &Path, change: impl FnOnce(&mut Map<String, Value>)) -> std::io::Result<()> {
    let _writer = WRITE_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut values = read_all(app_data_dir);
    change(&mut values);
    write_all(app_data_dir, &values)
}

/// Forgets every setting, for "Delete Workspace". Only the marker of the move
/// is left: without it the next start would take capture settings out of
/// `settings.json` again, which the page can write.
pub(crate) fn reset(app_data_dir: &Path) -> std::io::Result<()> {
    if !file_path(app_data_dir).exists() {
        return Ok(());
    }
    update(app_data_dir, |values| {
        values.clear();
        values.insert(MIGRATED_KEY.to_string(), Value::Bool(true));
    })
}

/// Every saved value. A missing file holds none; a file that is not a JSON
/// object is read as holding none, and the next write replaces it.
fn read_all(app_data_dir: &Path) -> Map<String, Value> {
    std::fs::read(file_path(app_data_dir))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|value| match value {
            Value::Object(values) => Some(values),
            _ => None,
        })
        .unwrap_or_default()
}

fn write_all(app_data_dir: &Path, values: &Map<String, Value>) -> std::io::Result<()> {
    let dir = app_data_dir.join(PRIVATE_DIR);
    std::fs::create_dir_all(&dir)?;
    let bytes = serde_json::to_vec_pretty(values).map_err(std::io::Error::other)?;
    let temp = dir.join(TEMP_NAME);
    {
        use std::io::Write as _;
        let mut file = std::fs::File::create(&temp)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
    }
    std::fs::rename(&temp, dir.join(FILE_NAME))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_survive_a_reopen_and_markers_start_unset() {
        let root = tempfile::tempdir().expect("temp dir");
        assert_eq!(get(root.path(), FFMPEG_PATH_KEY), None);
        assert!(!is_set(root.path(), MIGRATED_KEY));

        update(root.path(), |values| {
            values.insert(FFMPEG_PATH_KEY.to_string(), Value::from("/opt/ffmpeg/bin/ffmpeg"));
            values.insert(MIGRATED_KEY.to_string(), Value::Bool(true));
        })
        .expect("written");
        update(root.path(), |values| {
            values.insert(CAPTURE_KEY.to_string(), serde_json::json!({ "showPreview": false }));
        })
        .expect("written");

        assert_eq!(get(root.path(), FFMPEG_PATH_KEY), Some(Value::from("/opt/ffmpeg/bin/ffmpeg")));
        assert_eq!(get(root.path(), CAPTURE_KEY), Some(serde_json::json!({ "showPreview": false })));
        assert!(is_set(root.path(), MIGRATED_KEY));
        assert!(!root.path().join(PRIVATE_DIR).join(TEMP_NAME).exists());
    }

    #[test]
    fn a_damaged_file_reads_as_empty_and_is_replaced() {
        let root = tempfile::tempdir().expect("temp dir");
        std::fs::create_dir_all(root.path().join(PRIVATE_DIR)).expect("folder");
        std::fs::write(file_path(root.path()), b"[1, 2").expect("damaged");
        assert_eq!(get(root.path(), FFMPEG_PATH_KEY), None);
        update(root.path(), |values| {
            values.insert(MIGRATED_KEY.to_string(), Value::Bool(true));
        })
        .expect("written");
        assert!(is_set(root.path(), MIGRATED_KEY));
    }
}

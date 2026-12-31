//! The commands behind Settings, Storage. Main window only, like every
//! command that no other window is allowed by name (`security`).

use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

use super::export::{BackupSize, Written};
use super::{archive, export, replace, restore, wipe, Folders, SETTINGS};

/// The progress shows at least this often while one file takes long.
const PROGRESS_EVERY: Duration = Duration::from_millis(250);

/// Held while a backup is written or restored: one would read what the other
/// is replacing.
static AT_WORK: Mutex<()> = Mutex::new(());

fn begin() -> Result<MutexGuard<'static, ()>, String> {
    match AT_WORK.try_lock() {
        Ok(guard) => Ok(guard),
        Err(std::sync::TryLockError::Poisoned(poisoned)) => Ok(poisoned.into_inner()),
        Err(std::sync::TryLockError::WouldBlock) => {
            Err("A backup is being saved or restored already. Wait until it is done.".into())
        }
    }
}

fn folders(app: &AppHandle) -> Result<Folders, String> {
    Ok(Folders {
        data: app.path().app_data_dir().map_err(|e| e.to_string())?,
        gallery: app.path().app_config_dir().map_err(|e| e.to_string())?,
    })
}

/// Run at each start, before anything opens the data: a restore that stopped
/// in the middle, for example in a power cut, is taken back.
pub(crate) fn undo_unfinished_restore(app: &AppHandle) {
    if let Err(error) = folders(app).and_then(|folders| replace::undo_unfinished(&folders)) {
        eprintln!("[backup] {error}");
    }
}

async fn in_background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Sends `{ pct, name }` as `event`, when the percent changes and now and
/// then in between.
fn reporter(app: AppHandle, event: &'static str) -> impl FnMut(u64, u64, &str) {
    let mut last: Option<(u64, Instant)> = None;
    move |done, total, name| {
        let pct = (u128::from(done) * 100 / u128::from(total.max(1))) as u64;
        if last.is_some_and(|(sent, at)| sent == pct && at.elapsed() < PROGRESS_EVERY) {
            return;
        }
        last = Some((pct, Instant::now()));
        let _ = app.emit(event, json!({ "pct": pct, "name": name }));
    }
}

/// Takes the restored values into the stores the window has open. The store
/// plugin writes every open store to its file when the app exits, so the
/// restart after a restore would bring the old settings back.
fn reload_stores(app: &AppHandle) {
    for name in [SETTINGS, "license.json", "presets.json"] {
        if let Some(store) = app.get_store(name) {
            // Fails when there is no such file: then nothing was restored.
            let _ = store.reload_ignore_defaults();
        }
    }
}

/// The paths the save dialog may have returned for `text`: the page adds the
/// extension when the user typed a name without it.
pub(super) fn save_dialog_names(text: &str) -> [&str; 2] {
    [text, text.strip_suffix(".zip").filter(|typed| !typed.is_empty()).unwrap_or(text)]
}

/// The rules for the path itself, the same as for a video export
/// (`studio::export`): whatever sent it, only a ZIP file outside the app's
/// own folders can be replaced.
pub(super) fn check_target(text: &str, app_folders: &Folders) -> Result<PathBuf, String> {
    let invalid = || "The place to save the backup is not a valid file path.".to_string();
    if text.is_empty() || text.len() > 4096 || text.chars().any(char::is_control) {
        return Err(invalid());
    }
    let path = PathBuf::from(text);
    if !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir)) {
        return Err(invalid());
    }
    let extension = path.extension().and_then(|e| e.to_str()).unwrap_or_default();
    if path.file_name().is_none() || !extension.eq_ignore_ascii_case("zip") {
        return Err("The file name of the backup must end in .zip".into());
    }
    let parent = path.parent().and_then(|parent| std::fs::canonicalize(parent).ok()).filter(|parent| parent.is_dir());
    let parent = parent.ok_or("The folder to save the backup in does not exist.")?;
    for folder in [&app_folders.data, &app_folders.gallery] {
        if std::fs::canonicalize(folder).is_ok_and(|folder| parent.starts_with(folder)) {
            return Err("A backup cannot be saved inside the app's own folder. Pick another folder.".into());
        }
    }
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if !meta.is_file() => Err(format!("\"{}\" exists and is not a plain file.", path.display())),
        _ => Ok(path),
    }
}

fn picked_in_save_dialog(app: &AppHandle, text: &str) -> bool {
    use tauri_plugin_fs::FsExt;
    app.try_fs_scope()
        .is_some_and(|scope| save_dialog_names(text).into_iter().any(|name| scope.is_allowed(Path::new(name))))
}

/// Roughly how large a full backup gets, and how much of it is recordings.
#[tauri::command]
pub async fn backup_size(app: AppHandle) -> Result<BackupSize, String> {
    let folders = folders(&app)?;
    in_background(move || export::size(&folders)).await
}

/// Writes a full backup to the file the user picked in the save dialog.
/// `manifest` holds the versions of the data, which the page knows.
#[tauri::command]
pub async fn export_backup(app: AppHandle, save_path: String, manifest: Value) -> Result<Written, String> {
    let folders = folders(&app)?;
    let target = check_target(&save_path, &folders)?;
    if !picked_in_save_dialog(&app, &save_path) {
        return Err("Choose where to save the backup in the save dialog.".into());
    }
    crate::protected_paths::refuse_denied_path(&app, &target, "Backstage does not save backups in that folder.")?;
    in_background(move || {
        let _at_work = begin()?;
        export::write(&folders, &target, &manifest, reporter(app, "export-progress"))
    })
    .await
}

#[tauri::command]
pub async fn backup_manifest(zip_path: String) -> Result<Option<Value>, String> {
    in_background(move || archive::inspect_manifest(Path::new(&zip_path))).await
}

#[tauri::command]
pub async fn import_backup(app: AppHandle, zip_path: String) -> Result<(), String> {
    let folders = folders(&app)?;
    in_background(move || {
        let _at_work = begin()?;
        restore::restore(Path::new(&zip_path), &folders, reporter(app.clone(), "import-progress"))?;
        reload_stores(&app);
        Ok(())
    })
    .await
}

/// Deletes the workspace. The page closes the database first and restarts the
/// app after. The search index is open here, so it is closed here. The open
/// stores are emptied too: the restart writes them to their files again, see
/// `reload_stores`.
#[tauri::command]
pub async fn wipe_app_data(app: AppHandle) -> Result<(), String> {
    let folders = folders(&app)?;
    in_background(move || {
        let _at_work = begin()?;
        app.state::<crate::embeddings::EmbeddingDb>().while_closed(&folders.data, || wipe::wipe(&folders))?;
        for name in [SETTINGS, "license.json"] {
            if let Some(store) = app.get_store(name) {
                store.clear();
            }
        }
        Ok(())
    })
    .await
}

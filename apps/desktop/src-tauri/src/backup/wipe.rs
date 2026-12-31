//! "Delete Workspace" in Settings, Storage: deletes all a backup holds, but
//! for the recordings and the presets. The capture settings are in no backup,
//! but they are settings, so they are reset too.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::restore::{Place, STAGE_PREFIX};
use super::{Folders, DIRS, FILES, GALLERY};
use crate::{private_settings, settings_file};

/// In a backup, but not part of the workspace. The docs say that they stay.
const KEPT: &[&str] = &["recordings", "preset-images", "presets.json", "manifest.json"];
/// Changes the database did not take in yet: they would bring projects back.
const GALLERY_LOGS: &[&str] = &["gallery.db-wal", "gallery.db-shm"];
/// Windows can hold on to a file for a moment after it was closed.
const TRIES: u32 = 10;
const WAIT: Duration = Duration::from_millis(100);

fn retry(mut work: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
    let mut result = work();
    for _ in 1..TRIES {
        if result.is_ok() {
            break;
        }
        std::thread::sleep(WAIT);
        result = work();
    }
    result
}

/// Deletes what was moved aside, also by an earlier wipe that did not finish.
fn delete_moved(folder: &Path) -> std::io::Result<()> {
    for entry in std::fs::read_dir(folder)? {
        let entry = entry?;
        if entry.file_name().to_string_lossy().starts_with(STAGE_PREFIX) {
            match std::fs::remove_dir_all(entry.path()) {
                Err(error) if error.kind() != ErrorKind::NotFound => return Err(error),
                _ => {}
            }
        }
    }
    Ok(())
}

/// All of it is moved aside first and deleted after. When a file is in use,
/// what was moved goes back, so a wipe that fails leaves the workspace whole.
pub(super) fn wipe(folders: &Folders) -> Result<(), String> {
    // The gallery is in a folder of its own only on Linux.
    let mut places = vec![Place::new(&folders.data)?];
    if folders.gallery != folders.data {
        places.push(Place::new(&folders.gallery)?);
    }
    let gallery_place = places.len() - 1;

    let others = FILES.iter().chain(DIRS).filter(|name| **name != GALLERY && !KEPT.contains(name));
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    for name in [GALLERY].iter().chain(GALLERY_LOGS).chain(others) {
        let place = &places[if name.starts_with(GALLERY) { gallery_place } else { 0 }];
        let (from, to) = (place.folder.join(name), place.stage.path().join(name));
        let mut found = true;
        let result = retry(|| match std::fs::rename(&from, &to) {
            Err(error) if error.kind() == ErrorKind::NotFound => {
                found = false;
                Ok(())
            }
            result => result,
        });
        let Err(error) = result else {
            if found {
                moved.push((from, to));
            }
            continue;
        };
        let mut message = format!("\"{name}\" could not be deleted: {error}");
        let stuck = moved.iter().rev().filter(|(from, to)| retry(|| std::fs::rename(to, from)).is_err()).count();
        if stuck > 0 {
            // Dropping the folder would delete what is still in it.
            for place in places {
                message.push_str(&format!(" Some files are now in {}.", place.stage.keep().display()));
            }
        }
        return Err(message);
    }

    let unfinished = |error: std::io::Error| format!("Some files could not be deleted: {error} Try again.");
    for place in &places {
        retry(|| delete_moved(&place.folder)).map_err(unfinished)?;
    }
    // Last, so a wipe that fails above leaves the capture settings alone.
    retry(|| settings_file::forget(&folders.data).and_then(|()| private_settings::reset(&folders.data)))
        .map_err(unfinished)
}
#[cfg(test)]
mod tests {
    use super::*;

    fn fill(folders: &Folders) {
        for name in FILES.iter().chain(GALLERY_LOGS) {
            let folder = if name.starts_with(GALLERY) { &folders.gallery } else { &folders.data };
            std::fs::create_dir_all(folder).unwrap();
            std::fs::write(folder.join(name), b"x").unwrap();
        }
        for name in DIRS.iter().chain(&["private", "secure_storage", "models"]) {
            std::fs::create_dir_all(folders.data.join(name).join("inner")).unwrap();
            std::fs::write(folders.data.join(name).join("inner").join("file"), b"x").unwrap();
        }
    }

    fn names(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> =
            std::fs::read_dir(folder).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        names
    }

    #[test]
    fn a_wipe_leaves_only_recordings_presets_keys_and_models() {
        // The database has a folder of its own on Linux.
        for gallery in ["data", "config"] {
            let root = tempfile::tempdir().unwrap();
            let folders = Folders { data: root.path().join("data"), gallery: root.path().join(gallery) };
            fill(&folders);
            wipe(&folders).unwrap();
            assert_eq!(
                names(&folders.data),
                ["manifest.json", "models", "preset-images", "presets.json", "private", "recordings", "secure_storage"]
            );
            assert!(folders.data.join("recordings/inner/file").exists());
            assert!(folders.gallery == folders.data || names(&folders.gallery).is_empty());
            // Nothing there any more is no error.
            wipe(&folders).unwrap();
        }
    }

    #[test]
    fn a_wipe_resets_the_settings_in_the_private_folder() {
        use private_settings::{
            CAPTURE_DISPLAY_KEY, CAPTURE_KEY, FFMPEG_PATH_KEY, FFMPEG_SHA256_KEY, MIGRATED_KEY, TRAY_NOTICE_KEY,
        };
        const KEYS: [&str; 5] =
            [CAPTURE_KEY, CAPTURE_DISPLAY_KEY, FFMPEG_PATH_KEY, FFMPEG_SHA256_KEY, TRAY_NOTICE_KEY];
        let root = tempfile::tempdir().unwrap();
        let folders = Folders { data: root.path().to_path_buf(), gallery: root.path().to_path_buf() };
        std::fs::write(folders.data.join("settings.json"), br#"{"theme":"light"}"#).unwrap();
        settings_file::protect(&folders.data);
        private_settings::update(&folders.data, |values| {
            for key in KEYS {
                values.insert(key.to_string(), "old".into());
            }
            values.insert(MIGRATED_KEY.to_string(), true.into());
        })
        .unwrap();
        let private = folders.data.join(private_settings::PRIVATE_DIR);
        assert_eq!(names(&private), ["last-good-settings.json", "settings.json"]);

        wipe(&folders).unwrap();
        assert_eq!(names(&private), ["settings.json"]);
        for key in KEYS {
            assert_eq!(private_settings::get(&folders.data, key), None, "{key}");
        }
        // The next start must not look for them in the page's settings again.
        assert!(private_settings::is_set(&folders.data, MIGRATED_KEY));
    }

    #[test]
    fn a_wipe_takes_the_open_search_index_too() {
        let root = tempfile::tempdir().unwrap();
        let folders = Folders { data: root.path().to_path_buf(), gallery: root.path().to_path_buf() };
        let conn = crate::embeddings::init_embedding_db(&folders.data).unwrap();
        conn.execute("INSERT INTO embedding_index(project_id, embedded_at) VALUES('one', 1)", []).unwrap();
        let index = crate::embeddings::EmbeddingDb(std::sync::Mutex::new(conn));
        index
            .while_closed(&folders.data, || {
                wipe(&folders)?;
                assert!(names(&folders.data).is_empty());
                Ok(())
            })
            .unwrap();
        // It works again after, as a new one.
        let left: i64 =
            index.0.lock().unwrap().query_row("SELECT COUNT(*) FROM embedding_index", [], |row| row.get(0)).unwrap();
        assert_eq!(left, 0);
    }

    /// Only Windows refuses to move or delete a file that is open.
    #[cfg(windows)]
    #[test]
    fn a_wipe_that_fails_leaves_the_workspace_whole() {
        use std::os::windows::fs::OpenOptionsExt;
        const SHARE_READ: u32 = 1;
        let root = tempfile::tempdir().unwrap();
        let folders = Folders { data: root.path().to_path_buf(), gallery: root.path().to_path_buf() };
        fill(&folders);
        let capture = || private_settings::get(&folders.data, private_settings::CAPTURE_KEY);
        private_settings::update(&folders.data, |values| {
            values.insert(private_settings::CAPTURE_KEY.to_string(), "mine".into());
        })
        .unwrap();
        let before = names(&folders.data);
        for used in ["gallery.db", "thumbnails/inner/file", "ai-projects/inner/file"] {
            let open = std::fs::File::options().read(true).share_mode(SHARE_READ).open(folders.data.join(used)).unwrap();
            let error = wipe(&folders).unwrap_err();
            assert!(error.contains(used.split('/').next().unwrap()), "{error}");
            assert_eq!(names(&folders.data), before);
            assert_eq!(capture(), Some("mine".into()));
            for name in DIRS {
                assert!(folders.data.join(name).join("inner/file").exists(), "{name}");
            }
            drop(open);
        }
        wipe(&folders).unwrap();
        assert!(!folders.data.join("thumbnails").exists());
        assert_eq!(capture(), None);
    }
}

//! "Delete Workspace" in Settings, Storage: deletes all a backup holds, but
//! for the recordings and the presets.

use std::io::ErrorKind;
use std::path::Path;
use std::time::Duration;

use super::{Folders, DIRS, FILES, GALLERY};

/// In a backup, but not part of the workspace. The docs say that they stay.
const KEPT: &[&str] = &["recordings", "preset-images", "presets.json", "manifest.json"];
/// Changes the database did not take in yet: they would bring projects back.
const GALLERY_LOGS: &[&str] = &["gallery.db-wal", "gallery.db-shm"];
/// Windows can hold on to a file for a moment after it was closed.
const TRIES: u32 = 10;
const WAIT: Duration = Duration::from_millis(100);

fn delete(path: &Path) -> std::io::Result<()> {
    let result = std::fs::symlink_metadata(path).and_then(|meta| {
        if meta.is_dir() {
            std::fs::remove_dir_all(path)
        } else {
            // A link to a folder goes like a folder on Windows.
            std::fs::remove_file(path).or_else(|error| std::fs::remove_dir(path).map_err(|_| error))
        }
    });
    match result {
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

/// The database goes first. When it is in use, nothing is deleted yet.
pub(super) fn wipe(folders: &Folders) -> Result<(), String> {
    let others = FILES.iter().chain(DIRS).filter(|name| **name != GALLERY && !KEPT.contains(name));
    for name in [GALLERY].iter().chain(GALLERY_LOGS).chain(others) {
        let folder = if name.starts_with(GALLERY) { &folders.gallery } else { &folders.data };
        let path = folder.join(name);
        let mut result = delete(&path);
        for _ in 1..TRIES {
            if result.is_ok() {
                break;
            }
            std::thread::sleep(WAIT);
            result = delete(&path);
        }
        result.map_err(|error| format!("\"{name}\" could not be deleted: {error}"))?;
    }
    Ok(())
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
            assert!(!folders.gallery.join(GALLERY).exists());
            // Nothing there any more is no error.
            wipe(&folders).unwrap();
        }
    }
}

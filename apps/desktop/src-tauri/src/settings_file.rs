//! Keeps a damaged `settings.json` from resetting the app.
//!
//! The store plugin writes the file in place, and starts empty when it cannot
//! read it. A crash or power cut in the middle of a save therefore used to
//! bring back the first setup and every default, and the next save wrote the
//! defaults over what was left. The app now keeps the last readable file and
//! puts it back when the current one is damaged.
//!
//! The copy is in the private folder: the window cannot reach it, it is not
//! part of a backup, and deleting all data deletes it too.

use std::io::ErrorKind;
use std::path::Path;

use serde_json::{Map, Value};

use crate::private_settings::PRIVATE_DIR;

const FILE_NAME: &str = "settings.json";
const COPY_NAME: &str = "last-good-settings.json";
const TEMP_NAME: &str = "last-good-settings.json.tmp";

/// Run at each start, before anything opens the store. A file that is not
/// there stays away: it is a first start, or the user deleted the data.
pub fn protect(app_data_dir: &Path) {
    let file = app_data_dir.join(FILE_NAME);
    let copy = app_data_dir.join(PRIVATE_DIR).join(COPY_NAME);
    let Ok(current) = std::fs::read(&file) else {
        return;
    };
    let kept = std::fs::read(&copy).ok();
    let result = if is_readable(&current) {
        if kept.as_deref() == Some(current.as_slice()) {
            return;
        }
        replace(app_data_dir, &copy, &current)
    } else if let Some(kept) = kept.filter(|kept| is_readable(kept)) {
        eprintln!("[settings] settings.json is damaged, the last good copy is used");
        replace(app_data_dir, &file, &kept)
    } else {
        eprintln!("[settings] settings.json is damaged and there is no copy of it");
        return;
    };
    if let Err(error) = result {
        eprintln!("[settings] could not keep settings.json safe: {error}");
    }
}

/// Deletes the copy, for "Delete Workspace": the deleted settings must not
/// come back from it.
pub(crate) fn forget(app_data_dir: &Path) -> std::io::Result<()> {
    for name in [COPY_NAME, TEMP_NAME] {
        match std::fs::remove_file(app_data_dir.join(PRIVATE_DIR).join(name)) {
            Err(error) if error.kind() != ErrorKind::NotFound => return Err(error),
            _ => {}
        }
    }
    Ok(())
}

/// What the store plugin can load: one JSON object.
fn is_readable(bytes: &[u8]) -> bool {
    serde_json::from_slice::<Map<String, Value>>(bytes).is_ok()
}

/// Puts `bytes` at `target` in one step, so a crash leaves the old file.
fn replace(app_data_dir: &Path, target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write as _;
    let dir = app_data_dir.join(PRIVATE_DIR);
    std::fs::create_dir_all(&dir)?;
    let temp = dir.join(TEMP_NAME);
    {
        let mut file = std::fs::File::create(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    std::fs::rename(&temp, target)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAVED: &[u8] = br#"{"onboarding_completed":true,"analytics_enabled":false}"#;

    fn write(root: &Path, bytes: &[u8]) {
        std::fs::write(root.join(FILE_NAME), bytes).expect("written");
    }

    fn read(root: &Path) -> Vec<u8> {
        std::fs::read(root.join(FILE_NAME)).expect("settings file")
    }

    #[test]
    fn a_damaged_file_gets_the_last_good_settings_back() {
        // Cut off, emptied, zeroed by a power cut, and not an object.
        for damaged in [&SAVED[..20], b"", b"\0\0\0\0", b"[]"] {
            let root = tempfile::tempdir().expect("temp dir");
            write(root.path(), SAVED);
            protect(root.path());
            write(root.path(), damaged);
            protect(root.path());
            assert_eq!(read(root.path()), SAVED);
            assert!(!root.path().join(PRIVATE_DIR).join(TEMP_NAME).exists());
        }
    }

    #[test]
    fn the_newest_readable_settings_are_the_ones_kept() {
        let root = tempfile::tempdir().expect("temp dir");
        let newer = br#"{"onboarding_completed":true,"analytics_enabled":true}"#;
        write(root.path(), SAVED);
        protect(root.path());
        write(root.path(), newer);
        protect(root.path());
        assert_eq!(read(root.path()), newer);
        write(root.path(), b"{");
        protect(root.path());
        assert_eq!(read(root.path()), newer);
    }

    #[test]
    fn a_missing_file_stays_missing() {
        let root = tempfile::tempdir().expect("temp dir");
        protect(root.path());
        assert!(!root.path().join(PRIVATE_DIR).exists());

        write(root.path(), SAVED);
        protect(root.path());
        std::fs::remove_file(root.path().join(FILE_NAME)).expect("removed");
        protect(root.path());
        assert!(!root.path().join(FILE_NAME).exists());
    }

    #[test]
    fn a_damaged_file_is_left_alone_without_a_good_copy() {
        let root = tempfile::tempdir().expect("temp dir");
        write(root.path(), b"{\"theme\":");
        protect(root.path());
        assert_eq!(read(root.path()), b"{\"theme\":");

        std::fs::create_dir_all(root.path().join(PRIVATE_DIR)).expect("folder");
        std::fs::write(root.path().join(PRIVATE_DIR).join(COPY_NAME), b"{").expect("written");
        protect(root.path());
        assert_eq!(read(root.path()), b"{\"theme\":");
    }
}

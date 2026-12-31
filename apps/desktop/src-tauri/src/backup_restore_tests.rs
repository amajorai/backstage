//! A restore replaces all or nothing, also when it stops in the middle, and
//! leaves the license and the rules for agents of this computer alone.

use super::*;
use serde_json::Value;
use std::collections::BTreeMap;
use std::panic::{catch_unwind, AssertUnwindSafe};

const OWN: &[(&str, &[u8])] = &[
    ("thumbnails/a/layers.json", b"own project"),
    ("recordings/own/screen.mp4", b"own video"),
    ("presets.json", b"own presets"),
    ("license.json", b"{}"),
    (SETTINGS, br#"{"app_theme":"light"}"#),
];

const BACKUP: &[(&str, &[u8])] = &[
    (SETTINGS, br#"{"app_theme":"dark"}"#),
    ("thumbnails/a/layers.json", b"project of the backup"),
    ("thumbnails/b/c/new.webp", b"new project"),
    ("recordings/new/screen.mp4", b"new video"),
    ("license.json", br#"{"license_key":"theirs","activation_id":"theirs"}"#),
    (GALLERY, b"gallery of the backup"),
    ("preset-images/one.webp", b"image"),
    ("presets.json", b"presets of the backup"),
];

/// Everything in the app folders: the bytes of each file, None for a folder.
fn all(computer: &Computer) -> BTreeMap<PathBuf, Option<Vec<u8>>> {
    let mut found = BTreeMap::new();
    let mut folders = vec![computer.folders.data.clone(), computer.folders.gallery.clone()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path.clone());
                found.insert(path, None);
            } else {
                let bytes = fs::read(&path).unwrap();
                found.insert(path, Some(bytes));
            }
        }
    }
    found
}

/// A computer with data of its own. The gallery has log files, as after a
/// crash: without them the last changes in it are lost.
fn used_computer(gallery: &str) -> Computer {
    let computer = Computer::with_gallery_in(gallery);
    for (name, bytes) in OWN {
        computer.put(name, bytes);
    }
    for name in [GALLERY, "gallery.db-wal", "gallery.db-shm"] {
        fs::write(computer.folders.gallery.join(name), format!("own {name}")).unwrap();
    }
    computer
}

fn stages(computer: &Computer) -> Vec<PathBuf> {
    let names = computer.data_names().into_iter().filter(|name| name.starts_with(".backstage-"));
    names.map(|name| computer.folders.data.join(name)).collect()
}

/// Whether the files are being moved. Before that, the same names come by
/// while they are unpacked.
fn is_moving(done: u64, total: u64) -> bool {
    done > total - BACKUP.len() as u64
}

/// Restores `BACKUP` and stops dead after the file `last` is in its place.
fn crash_after(computer: &Computer, last: &str) {
    let backup = computer.foreign(BACKUP);
    let stopped = catch_unwind(AssertUnwindSafe(|| {
        restore::restore(&backup, &computer.folders, |done, total, name| {
            assert!(!is_moving(done, total) || name != last, "the computer goes down");
        })
    }));
    assert!(stopped.is_err(), "{last}");
}

#[test]
fn a_restore_that_cannot_replace_a_file_takes_all_back() {
    for gallery in ["data", "config"] {
        // A folder is in the way of the last file but the settings.
        let computer = used_computer(gallery);
        fs::remove_file(computer.folders.data.join("presets.json")).unwrap();
        computer.put("presets.json/file", b"in the way");
        let before = all(&computer);
        let error = computer.restore(&computer.foreign(BACKUP)).unwrap_err();
        assert!(error.contains("\"presets.json\" could not be replaced"), "{error}");
        assert!(error.ends_with("Nothing was changed."), "{error}");
        assert!(all(&computer) == before);

        // Without it, all of the backup comes in and nothing is left over.
        fs::remove_dir_all(computer.folders.data.join("presets.json")).unwrap();
        computer.restore(&computer.foreign(BACKUP)).unwrap();
        for (name, bytes) in BACKUP.iter().filter(|(name, _)| ![SETTINGS, GALLERY].contains(name)) {
            assert!(computer.read(name).as_deref() == Some(*bytes), "{name}");
        }
        assert_eq!(computer.read("recordings/own/screen.mp4").unwrap(), b"own video");
        assert_eq!(fs::read(computer.folders.gallery.join(GALLERY)).unwrap(), b"gallery of the backup");
        assert!(!computer.folders.gallery.join("gallery.db-wal").exists());
        let is_left = |path: &PathBuf| path.to_string_lossy().contains(".backstage-");
        assert!(!all(&computer).keys().any(is_left));
    }
}

/// Only Windows refuses to move a file that is open.
#[cfg(windows)]
#[test]
fn a_restore_with_a_file_in_use_changes_nothing() {
    use std::os::windows::fs::OpenOptionsExt;
    const SHARE_READ: u32 = 1;
    let computer = used_computer("data");
    let backup = computer.foreign(BACKUP);
    let before = all(&computer);
    for name in ["thumbnails/a/layers.json", GALLERY, "gallery.db-wal", "presets.json", SETTINGS] {
        let path = computer.folders.data.join(name);
        let open = fs::File::options().read(true).share_mode(SHARE_READ).open(path).unwrap();
        let error = computer.restore(&backup).unwrap_err();
        assert!(error.ends_with("Nothing was changed."), "{error}");
        assert!(all(&computer) == before, "{name}");
        drop(open);
    }
    computer.restore(&backup).unwrap();
}

#[test]
fn a_restore_that_stops_in_the_middle_is_taken_back_at_the_next_start() {
    for gallery in ["data", "config"] {
        for (last, _) in BACKUP {
            let computer = used_computer(gallery);
            let before = all(&computer);
            crash_after(&computer, last);
            assert_eq!(stages(&computer).len(), 1);
            replace::undo_unfinished(&computer.folders).unwrap();
            assert!(all(&computer) == before, "{last}");
            // The next start has nothing to do.
            replace::undo_unfinished(&computer.folders).unwrap();
            assert!(all(&computer) == before, "{last}");
        }
    }
}

#[test]
fn a_file_that_was_only_moved_aside_comes_back_too() {
    let computer = used_computer("data");
    let before = all(&computer);
    crash_after(&computer, "license.json");
    // As if it stopped a moment later: the old gallery is moved, the new one
    // is not there yet. A waiting file is named after its place in the ZIP.
    let stage = stages(&computer).remove(0);
    let index = BACKUP.iter().position(|(name, _)| *name == GALLERY).unwrap();
    let saved = format!("{index}.old");
    for (name, saved) in [
        ("gallery.db-wal", "gallery.db-wal"),
        ("gallery.db-shm", "gallery.db-shm"),
        (GALLERY, saved.as_str()),
    ] {
        fs::rename(computer.folders.data.join(name), stage.join(saved)).unwrap();
    }
    replace::undo_unfinished(&computer.folders).unwrap();
    assert!(all(&computer) == before);
}

#[test]
fn a_new_restore_takes_the_unfinished_one_back_first() {
    let computer = used_computer("data");
    crash_after(&computer, "presets.json");
    computer.restore(&computer.foreign(&[("trash/a.webp", b"image")])).unwrap();
    for (name, bytes) in OWN {
        assert!(computer.read(name).as_deref() == Some(*bytes), "{name}");
    }
    assert_eq!(computer.read("trash/a.webp").unwrap(), b"image");
    assert!(computer.read("thumbnails/b/c/new.webp").is_none());
    assert!(stages(&computer).is_empty());
}

#[test]
fn files_that_cannot_go_back_are_kept_and_the_message_says_where() {
    let computer = used_computer("data");
    let in_the_way = computer.folders.data.join("presets.json");
    let license = computer.folders.data.join("license.json");
    let backup = computer.foreign(BACKUP);
    let before = all(&computer);
    let error = restore::restore(&backup, &computer.folders, |done, total, name| {
        // Once the license is in place, folders stand where the next file
        // goes and where the old license has to go back.
        if name == "license.json" && is_moving(done, total) {
            for path in [&license, &in_the_way] {
                fs::remove_file(path).unwrap();
                fs::create_dir(path).unwrap();
                fs::write(path.join("file"), b"in the way").unwrap();
            }
        }
    })
    .unwrap_err();
    let stage = stages(&computer).remove(0);
    assert!(!error.contains("Nothing was changed"), "{error}");
    assert!(error.contains(&stage.display().to_string()), "{error}");
    // The others did go back.
    assert_eq!(computer.read("thumbnails/a/layers.json").unwrap(), b"own project");

    // Nothing deletes the kept files while they cannot go back.
    assert!(replace::undo_unfinished(&computer.folders).is_err());
    assert!(computer.restore(&backup).is_err());
    assert!(wipe::wipe(&computer.folders).is_err());
    let index = BACKUP.iter().position(|(name, _)| *name == "license.json").unwrap();
    assert_eq!(fs::read(stage.join(format!("{index}.old"))).unwrap(), b"{}");

    for path in [&license, &in_the_way] {
        fs::remove_dir_all(path).unwrap();
    }
    replace::undo_unfinished(&computer.folders).unwrap();
    // The test itself deleted the presets.
    computer.put("presets.json", b"own presets");
    assert!(all(&computer) == before);
}

#[test]
fn a_second_copy_of_the_app_leaves_a_restore_at_work_alone() {
    let computer = used_computer("data");
    let mut answers = Vec::new();
    restore::restore(&computer.foreign(BACKUP), &computer.folders, |done, total, name| {
        if name == "license.json" && is_moving(done, total) {
            answers.push(replace::undo_unfinished(&computer.folders));
        }
    })
    .unwrap();
    assert_eq!(answers.len(), 1);
    assert!(answers[0].as_ref().unwrap_err().contains("Another copy"));
    assert_eq!(computer.read("presets.json").unwrap(), b"presets of the backup");
}

#[test]
fn a_restore_never_replaces_the_license_of_a_licensed_computer() {
    let theirs = br#"{"license_key":"old","activation_id":"gone","validated_data_cache":{}}"#;
    let own = br#"{"license_key":"mine","activation_id":"works"}"#;
    let restored = |own: Option<&[u8]>| {
        let computer = Computer::new();
        if let Some(own) = own {
            computer.put("license.json", own);
        }
        let backup = computer.foreign(&[("license.json", theirs), ("presets.json", b"{}")]);
        let mut last = (0, 1);
        restore::restore(&backup, &computer.folders, |done, total, _| last = (done, total)).unwrap();
        assert_eq!(last.0, last.1);
        assert_eq!(computer.data_names(), ["license.json", "presets.json"]);
        computer.read("license.json").unwrap()
    };
    assert_eq!(restored(Some(own)), own);
    // Without a license, the one of the backup is worth a try.
    let none: [Option<&[u8]>; 7] = [
        None,
        Some(b""),
        Some(b"{}"),
        Some(b"{\"license_key\":\"mi"),
        Some(br#"{"license_key":"mine"}"#),
        Some(br#"{"license_key":"mine","activation_id":null}"#),
        Some(br#"{"license_key":"","activation_id":"works"}"#),
    ];
    for own in none {
        assert_eq!(restored(own), theirs);
    }
}

#[test]
fn a_restore_keeps_the_rules_for_agents_of_this_computer() {
    let open = json!({ "external": { "destructive": "allow" } });
    let strict = json!({ "external": { "write": "ask", "destructive": "deny" } });
    let restored = |own: Option<Value>, backup: Value| -> Value {
        let computer = Computer::new();
        if let Some(own) = own {
            computer.put(SETTINGS, own.to_string().as_bytes());
        }
        computer.restore(&computer.foreign(&[(SETTINGS, backup.to_string().as_bytes())])).unwrap();
        serde_json::from_slice(&computer.read(SETTINGS).unwrap()).unwrap()
    };
    let backup = json!({ "app_theme": "dark", "mcp_bridge_enabled": true, "agent_tool_policy": open });

    let own = json!({ "mcp_bridge_enabled": false, "agent_tool_policy": strict });
    let settings = restored(Some(own), backup.clone());
    assert_eq!(settings["app_theme"], "dark");
    assert_eq!(settings["mcp_bridge_enabled"], false);
    assert_eq!(settings["agent_tool_policy"], strict);

    // Never chosen here: the safe defaults, which have no value.
    for own in [None, Some(json!({})), Some(json!([]))] {
        let settings = restored(own, backup.clone());
        assert_eq!(settings["app_theme"], "dark");
        assert_eq!(settings.get("mcp_bridge_enabled"), None);
        assert_eq!(settings.get("agent_tool_policy"), None);
    }

    // The own choice also stays when the backup has none.
    let settings = restored(Some(json!({ "mcp_bridge_enabled": true, "agent_tool_policy": open })), json!({}));
    assert_eq!(settings["mcp_bridge_enabled"], true);
    assert_eq!(settings["agent_tool_policy"], open);
}

//! Entry names of `SecureStorageManager`: tests of `secure_storage.rs`.

use super::*;

/// A manager with a fixed key, so the test needs no credential vault.
fn manager(storage_dir: PathBuf) -> SecureStorageManager {
    #[allow(deprecated)]
    let master_key = *Key::<Aes256Gcm>::from_slice(&[7u8; 32]);
    SecureStorageManager {
        master_key,
        fallback_key: None,
        storage_dir,
    }
}

/// #142: entries 1.5.3 wrote with the `.mk` key stay readable while that key
/// is only the fallback; new entries are sealed with the vault key.
#[test]
fn an_entry_written_with_the_fallback_key_still_opens() {
    let root = tempfile::tempdir().unwrap();
    let (vault_key, file_key) = ([7u8; 32], [3u8; 32]);
    fs::write(
        root.path().join("youtube_api_key.enc"),
        entry_file_for_test(&file_key, "old-youtube-key"),
    )
    .unwrap();
    fs::write(
        root.path().join("gemini_api_key.enc"),
        entry_file_for_test(&vault_key, "new-gemini-key"),
    )
    .unwrap();

    // Without the fallback the old entry does not open.
    let plain = manager(root.path().to_path_buf());
    assert!(plain.retrieve("youtube_api_key").is_err());

    let storage = SecureStorageManager {
        fallback_key: Some(aes_key(&file_key)),
        ..manager(root.path().to_path_buf())
    };
    assert_eq!(
        storage.retrieve("youtube_api_key").unwrap().as_deref(),
        Some("old-youtube-key")
    );
    assert_eq!(
        storage.retrieve("gemini_api_key").unwrap().as_deref(),
        Some("new-gemini-key")
    );

    // A new value is sealed with the vault key only.
    storage.store("youtube_api_key", "replaced").unwrap();
    let written = fs::read_to_string(root.path().join("youtube_api_key.enc")).unwrap();
    assert!(key_opens_entry(&vault_key, &written));
    assert!(!key_opens_entry(&file_key, &written));
}

/// #142: the entries only the key file opens are re-sealed with the vault
/// key, the vault key's own entries and unknown files are left as they are,
/// and then the key file goes and the fallback key with it.
#[test]
fn the_fallback_entries_are_re_sealed_and_the_key_file_retired() {
    let root = tempfile::tempdir().unwrap();
    let (vault_key, file_key) = ([7u8; 32], [3u8; 32]);
    let dir = root.path();
    fs::write(dir.join(".mk"), file_key).unwrap();
    fs::write(dir.join("youtube_api_key.enc"), entry_file_for_test(&file_key, "yt")).unwrap();
    fs::write(dir.join("gemini_api_key.enc"), entry_file_for_test(&file_key, "gm")).unwrap();
    let token = entry_file_for_test(&vault_key, "token");
    fs::write(dir.join("mcp_bridge_token.enc"), &token).unwrap();
    let foreign = entry_file_for_test(&[5u8; 32], "neither");
    fs::write(dir.join("other_entry.enc"), &foreign).unwrap();

    let mut storage = SecureStorageManager {
        fallback_key: Some(aes_key(&file_key)),
        ..manager(dir.to_path_buf())
    };
    assert_eq!(storage.reseal_fallback_entries().unwrap(), 2);
    for (name, value) in [("youtube_api_key", "yt"), ("gemini_api_key", "gm")] {
        let json = fs::read_to_string(dir.join(format!("{name}.enc"))).unwrap();
        assert!(key_opens_entry(&vault_key, &json), "{name} re-sealed");
        assert_eq!(storage.retrieve(name).unwrap().as_deref(), Some(value));
    }
    assert_eq!(fs::read_to_string(dir.join("mcp_bridge_token.enc")).unwrap(), token);
    assert_eq!(fs::read_to_string(dir.join("other_entry.enc")).unwrap(), foreign);
    assert!(!fs::read_dir(dir)
        .unwrap()
        .flatten()
        .any(|entry| entry.file_name().to_string_lossy().ends_with(".tmp")));

    // A key file that changed in the meantime is not removed.
    fs::write(dir.join(".mk"), [4u8; 32]).unwrap();
    storage.retire_fallback_key(&file_key);
    assert!(dir.join(".mk").exists());

    fs::write(dir.join(".mk"), file_key).unwrap();
    storage.retire_fallback_key(&file_key);
    assert!(!dir.join(".mk").exists());
    assert!(storage.fallback_key.is_none());
    assert_eq!(storage.retrieve("youtube_api_key").unwrap().as_deref(), Some("yt"));
}

#[test]
fn only_the_right_key_opens_an_entry_file() {
    let entry = entry_file_for_test(&[7u8; 32], "value");
    assert!(key_opens_entry(&[7u8; 32], &entry));
    assert!(!key_opens_entry(&[8u8; 32], &entry));
    assert!(!key_opens_entry(&[7u8; 31], &entry));
    assert!(!key_opens_entry(&[7u8; 32], "ciphertext"));
    // A damaged nonce is a closed entry, not a panic at startup.
    let short_nonce = r#"{"ciphertext":"AAAA","nonce":"AAAA","version":1}"#;
    assert!(!key_opens_entry(&[7u8; 32], short_nonce));
}

#[test]
fn an_entry_with_a_valid_name_is_stored_read_and_removed() {
    let root = tempfile::tempdir().unwrap();
    let storage = manager(root.path().to_path_buf());
    storage.store("gemini_api_key", "value").unwrap();
    assert!(root.path().join("gemini_api_key.enc").is_file());
    assert!(storage.exists("gemini_api_key").unwrap());
    assert_eq!(
        storage.retrieve("gemini_api_key").unwrap().as_deref(),
        Some("value")
    );
    assert_eq!(storage.retrieve("never_stored").unwrap(), None);
    assert!(storage.remove("gemini_api_key").unwrap());
    assert!(!storage.exists("gemini_api_key").unwrap());
}

/// A save that cannot be finished (a full disk, a crash) must not cost the
/// value saved before: the new one is staged and only then takes its place.
#[test]
fn a_save_that_stops_halfway_keeps_the_saved_value() {
    let root = tempfile::tempdir().unwrap();
    let storage = manager(root.path().to_path_buf());
    storage.store("gemini_api_key", "saved").unwrap();

    // The staged file cannot be written: a folder has its name.
    let staged = root.path().join("gemini_api_key.enc.tmp");
    fs::create_dir(&staged).unwrap();
    assert!(storage.store("gemini_api_key", "new").is_err());
    let kept = storage.retrieve("gemini_api_key").unwrap();
    assert_eq!(kept.as_deref(), Some("saved"));

    fs::remove_dir(&staged).unwrap();
    storage.store("gemini_api_key", "new").unwrap();
    let replaced = storage.retrieve("gemini_api_key").unwrap();
    assert_eq!(replaced.as_deref(), Some("new"));
    assert!(!staged.exists());
}

#[test]
fn a_name_that_leaves_the_storage_folder_is_refused_and_touches_nothing() {
    let root = tempfile::tempdir().unwrap();
    let storage_dir = root.path().join("secure_storage");
    fs::create_dir_all(&storage_dir).unwrap();
    let storage = manager(storage_dir.clone());

    // A real entry file one folder up: readable with this key, so before
    // the name check `retrieve("../outside")` returned its value.
    storage.store("inside", "value").unwrap();
    let outside = root.path().join("outside.enc");
    fs::copy(storage_dir.join("inside.enc"), &outside).unwrap();
    let before = fs::read(&outside).unwrap();

    for name in ["../outside", "..\\outside", "./../outside", "sub/../../outside"] {
        assert!(storage.store(name, "replaced").is_err(), "{name:?}");
        assert!(storage.retrieve(name).is_err(), "{name:?}");
        assert!(storage.exists(name).is_err(), "{name:?}");
        assert!(storage.remove(name).is_err(), "{name:?}");
    }
    assert_eq!(fs::read(&outside).unwrap(), before);
    assert_eq!(storage.list_keys().unwrap(), vec!["inside".to_string()]);
}

#[test]
fn the_window_neither_lists_nor_clears_a_reserved_entry() {
    let root = tempfile::tempdir().unwrap();
    let storage = manager(root.path().to_path_buf());
    let reserved = [
        "yt_oauth_refresh_token",
        "YT_OAUTH_client_secret",
        "ai_custom_endpoint_origin",
    ];
    storage.store("gemini_api_key", "value").unwrap();
    for name in reserved {
        storage.store(name, "value").unwrap();
    }
    fs::write(root.path().join("other.bin"), b"not an entry").unwrap();

    assert_eq!(storage.list_keys().unwrap().len(), 4);
    assert_eq!(
        storage.window_keys().unwrap(),
        vec!["gemini_api_key".to_string()]
    );

    storage.clear_window_entries().unwrap();
    assert!(!storage.exists("gemini_api_key").unwrap());
    for name in reserved {
        assert_eq!(
            storage.retrieve(name).unwrap().as_deref(),
            Some("value"),
            "{name}"
        );
    }
    assert!(root.path().join("other.bin").is_file());
}

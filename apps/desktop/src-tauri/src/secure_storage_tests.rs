//! Entry names of `SecureStorageManager`: tests of `secure_storage.rs`.

use super::*;

/// A manager with a fixed key, so the test needs no credential vault.
fn manager(storage_dir: PathBuf) -> SecureStorageManager {
    #[allow(deprecated)]
    let master_key = *Key::<Aes256Gcm>::from_slice(&[7u8; 32]);
    SecureStorageManager {
        master_key,
        storage_dir,
    }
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

use rand::{rngs::OsRng, RngCore};
use sha2::{Digest, Sha256};
use std::{fs, path::Path, sync::Once};

/// The old app's key file is checked once per run, not on every key load.
static OLD_APP_KEY_CHECK: Once = Once::new();

/// The keys secure storage opens entries with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct MasterKeys {
    /// Seals every new entry and opens the entries sealed with it.
    pub primary: Vec<u8>,
    /// The `.mk` file's key, when it differs from the vault's and opens at
    /// least one entry (#142: a vault entry left by an earlier 2.x install,
    /// then 1.5.3, then 2.x). It only opens entries, never seals them.
    pub fallback: Option<Vec<u8>>,
}

impl MasterKeys {
    fn single(primary: Vec<u8>) -> Self {
        Self {
            primary,
            fallback: None,
        }
    }
}

/// The vault entry of a storage folder: service `app_name`, user
/// `encryption-key-<sha256 of the folder path>`. On Windows the Credential
/// Manager target is `encryption-key-<hash>.<app_name>`.
fn vault_entry(app_name: &str, directory: &Path) -> Result<keyring::Entry, String> {
    let identity = format!(
        "{:x}",
        Sha256::digest(directory.to_string_lossy().as_bytes())
    );
    keyring::Entry::new(app_name, &format!("encryption-key-{identity}")).map_err(|e| e.to_string())
}

pub(crate) fn master_key(app_name: &str, directory: &Path) -> Result<MasterKeys, String> {
    let entry = vault_entry(app_name, directory)?;
    let read = || match entry.get_secret() {
        Ok(bytes) => Ok(Some(bytes)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    };
    let write = |bytes: &[u8]| entry.set_secret(bytes).map_err(|e| e.to_string());
    // macOS (#150): through Backstage Keychain (`vault_helper`).
    #[cfg(target_os = "macos")]
    let vault = crate::vault_helper::HelperItem::new(app_name, directory);
    #[cfg(target_os = "macos")]
    let (read, write) = (|| vault.read(&read), |bytes: &[u8]| vault.write(bytes, &write));
    load_key(directory, read, write)
        .inspect(|keys| OLD_APP_KEY_CHECK.call_once(|| remove_old_app_key(directory, &keys.primary)))
}

/// The old app's copy of the key file (`<data>/pub.youtube.desktop/
/// secure_storage/.mk`) stays behind after `data_migration` copied it. Once the
/// vault holds the same key, that plaintext copy is only a way to decrypt the
/// secrets, so it goes. A file with any other content is left alone.
fn remove_old_app_key(directory: &Path, key: &[u8]) {
    let Some(old_dir) = directory
        .parent()
        .and_then(crate::secret_folders::legacy_data_dir)
        .map(|old_app| old_app.join(crate::secret_folders::SECURE_STORAGE_DIR))
    else {
        return;
    };
    if let Err(error) = remove_matching_key_file(&old_dir, key) {
        eprintln!("[secure-storage] old app key file not removed: {error}");
    }
}

/// Deletes `<dir>/.mk` when it holds exactly `key`. True when it was deleted.
pub(crate) fn remove_matching_key_file(dir: &Path, key: &[u8]) -> Result<bool, String> {
    let path = dir.join(".mk");
    match fs::read(&path) {
        Ok(bytes) if bytes == key => fs::remove_file(&path).map(|()| true).map_err(|e| e.to_string()),
        Ok(_) => Ok(false),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

/// How many entry files (`*.enc`) in `directory` open with `key`.
fn entries_opened(directory: &Path, key: &[u8]) -> usize {
    let Ok(entries) = fs::read_dir(directory) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|entry| entry.path().extension().is_some_and(|extension| extension == "enc"))
        .filter(|entry| {
            fs::read_to_string(entry.path())
                .is_ok_and(|json| crate::secure_storage::key_opens_entry(key, &json))
        })
        .count()
}

/// Moves the key file's key into the vault and removes the file once the
/// vault reads it back. When the vault refuses the write (Windows: a session
/// without credentials; any platform: a locked or full store) or reads back
/// something else, the file stays and its key is used: the secrets stay
/// readable, and the next start tries the move again.
fn move_file_key(
    legacy_path: &Path,
    file_key: Vec<u8>,
    read: impl Fn() -> Result<Option<Vec<u8>>, String>,
    write: impl Fn(&[u8]) -> Result<(), String>,
) -> MasterKeys {
    let moved = write(&file_key).and_then(|()| match read()? {
        Some(stored) if stored == file_key => Ok(()),
        _ => Err("the vault did not read back the key it was given".to_string()),
    });
    match moved {
        Ok(()) => {
            // The vault holds the same key now; a file left by a failed
            // delete is removed on the next start.
            if let Err(error) = fs::remove_file(legacy_path) {
                eprintln!("[secure-storage] key file not removed after the move: {error}");
            }
        }
        Err(error) => {
            eprintln!("[secure-storage] the vault did not take the key, the key file stays: {error}");
        }
    }
    MasterKeys::single(file_key)
}

fn load_key(
    directory: &Path,
    read: impl Fn() -> Result<Option<Vec<u8>>, String>,
    write: impl Fn(&[u8]) -> Result<(), String>,
) -> Result<MasterKeys, String> {
    let legacy_path = directory.join(".mk");
    let legacy = match fs::read(&legacy_path) {
        Ok(bytes) if bytes.len() == 32 => Some(Ok(bytes)),
        Ok(_) => Some(Err(())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error.to_string()),
    };
    // A vault that cannot be read is an error, never "no key": a key file
    // (which anything that can write to the folder could have put there)
    // must not seal new entries in place of a vault key that may exist.
    if let Some(vault_key) = read()? {
        if vault_key.len() != 32 {
            return Err("Encryption key has invalid length".into());
        }
        let file_key = match legacy {
            Some(Ok(file_key)) => file_key,
            Some(Err(())) => {
                eprintln!("[secure-storage] a damaged key file was ignored");
                return Ok(MasterKeys::single(vault_key));
            }
            None => return Ok(MasterKeys::single(vault_key)),
        };
        // A key file that holds the vault key is the leftover of the move.
        if file_key == vault_key {
            fs::remove_file(&legacy_path).map_err(|e| e.to_string())?;
            return Ok(MasterKeys::single(vault_key));
        }
        // Two different keys (#142). The vault entry belongs to this folder
        // but can outlive it: the uninstaller and a deleted data folder leave
        // it behind, 1.5.3 then makes a new key file and seals its entries
        // with it, and 2.x seals its own entries with the vault key. Whether
        // the file's key is needed is read from the entries themselves.
        //
        // The vault key always stays the one that seals: a key file never
        // replaces it, so a planted file can neither lock the user out nor
        // choose the key new secrets are sealed with. The file's key only
        // opens; secure storage re-seals what it opens with the vault key and
        // then removes the file (`SecureStorageManager::new`).
        if entries_opened(directory, &file_key) == 0 {
            eprintln!("[secure-storage] a key file that opens no entry was ignored");
            return Ok(MasterKeys::single(vault_key));
        }
        eprintln!("[secure-storage] the key file opens entries the vault key may not: it is kept to open them");
        return Ok(MasterKeys {
            primary: vault_key,
            fallback: Some(file_key),
        });
    }
    let file_key = match legacy {
        Some(Ok(bytes)) => bytes,
        Some(Err(())) => return Err("Legacy encryption key is corrupt; secrets were retained".into()),
        None => {
            for entry in fs::read_dir(directory).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                if entry
                    .path()
                    .extension()
                    .is_some_and(|extension| extension == "enc")
                {
                    return Err("Encryption key is unavailable; existing secrets were retained".into());
                }
            }
            // A new key has no file to fall back on: it must be in the vault.
            let mut bytes = vec![0u8; 32];
            OsRng.fill_bytes(&mut bytes);
            write(&bytes)?;
            if read()?.as_ref() != Some(&bytes) {
                return Err("Encryption key migration could not be verified".into());
            }
            return Ok(MasterKeys::single(bytes));
        }
    };
    Ok(move_file_key(&legacy_path, file_key, read, write))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secure_storage::{entry_file_for_test, key_opens_entry};
    use std::cell::RefCell;

    /// An in-memory vault: `read` and `write` as `load_key` takes them.
    struct FakeVault(RefCell<Option<Vec<u8>>>);

    impl FakeVault {
        fn new(key: Option<Vec<u8>>) -> Self {
            Self(RefCell::new(key))
        }
        fn read(&self) -> Result<Option<Vec<u8>>, String> {
            Ok(self.0.borrow().clone())
        }
        fn write(&self, bytes: &[u8]) -> Result<(), String> {
            *self.0.borrow_mut() = Some(bytes.to_vec());
            Ok(())
        }
        fn load(&self, directory: &Path) -> Result<MasterKeys, String> {
            load_key(directory, || self.read(), |bytes| self.write(bytes))
        }
    }

    /// The vault folder as 1.5.3 leaves it: `.mk` and both API keys.
    fn vault_from_1_5_3(directory: &Path, file_key: &[u8]) {
        fs::write(directory.join(".mk"), file_key).unwrap();
        for (name, value) in [("gemini_api_key", "gemini-test"), ("youtube_api_key", "youtube-test")] {
            fs::write(directory.join(format!("{name}.enc")), entry_file_for_test(file_key, value)).unwrap();
        }
    }

    fn entry_files(directory: &Path) -> Vec<Vec<u8>> {
        ["gemini_api_key.enc", "youtube_api_key.enc"]
            .iter()
            .map(|name| fs::read(directory.join(name)).unwrap())
            .collect()
    }

    #[test]
    fn legacy_key_is_removed_only_after_verified_migration_and_restart_uses_same_key() {
        let root = tempfile::tempdir().unwrap();
        let legacy = vec![7; 32];
        fs::write(root.path().join(".mk"), &legacy).unwrap();
        fs::write(root.path().join("secret.enc"), b"ciphertext").unwrap();
        let vault = FakeVault::new(None);
        assert_eq!(vault.load(root.path()).unwrap(), MasterKeys::single(legacy.clone()));
        assert!(!root.path().join(".mk").exists());
        assert_eq!(vault.load(root.path()).unwrap(), MasterKeys::single(legacy));
        assert_eq!(
            fs::read(root.path().join("secret.enc")).unwrap(),
            b"ciphertext"
        );
    }

    #[test]
    fn unavailable_or_corrupt_keys_never_replace_or_remove_existing_secrets() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("secret.enc"), b"ciphertext").unwrap();
        assert!(load_key(
            root.path(),
            || Ok(None),
            |_| panic!("must not generate a key")
        )
        .is_err());
        fs::write(root.path().join(".mk"), b"invalid").unwrap();
        assert!(load_key(root.path(), || Ok(None), |_| Ok(())).is_err());
        assert!(load_key(root.path(), || Err("vault unavailable".into()), |_| Ok(())).is_err());
        assert_eq!(fs::read(root.path().join(".mk")).unwrap(), b"invalid");
        assert_eq!(
            fs::read(root.path().join("secret.enc")).unwrap(),
            b"ciphertext"
        );
    }

    /// When the vault is empty but refuses the write or does not read the
    /// key back (Windows: a session without credentials), the 1.5.3 key file
    /// keeps the secrets readable and stays for the next start, which moves
    /// it. No vault key exists that the file could replace.
    #[test]
    fn a_vault_that_refuses_the_key_falls_back_to_the_key_file() {
        let root = tempfile::tempdir().unwrap();
        let file_key = vec![7; 32];
        vault_from_1_5_3(root.path(), &file_key);
        let before = entry_files(root.path());

        let refusing = load_key(root.path(), || Ok(None), |_| Err("write refused".into()));
        assert_eq!(refusing.unwrap(), MasterKeys::single(file_key.clone()));

        let forgetful = load_key(root.path(), || Ok(None), |_| Ok(()));
        assert_eq!(forgetful.unwrap(), MasterKeys::single(file_key.clone()));

        assert_eq!(fs::read(root.path().join(".mk")).unwrap(), file_key);
        assert_eq!(entry_files(root.path()), before);

        // The next start with a working vault moves it.
        let vault = FakeVault::new(None);
        assert_eq!(vault.load(root.path()).unwrap(), MasterKeys::single(file_key.clone()));
        assert!(!root.path().join(".mk").exists());
        assert_eq!(vault.read().unwrap(), Some(file_key));
    }

    /// A vault that cannot be read is an error even with a key file there:
    /// the file never seals new entries in place of a vault key.
    #[test]
    fn an_unreadable_vault_never_hands_the_sealing_to_the_key_file() {
        let root = tempfile::tempdir().unwrap();
        let file_key = vec![7; 32];
        vault_from_1_5_3(root.path(), &file_key);
        let before = entry_files(root.path());
        let unreadable = load_key(root.path(), || Err("ERROR_NO_SUCH_LOGON_SESSION".into()), |_| {
            panic!("an unreadable vault is not written")
        });
        assert!(unreadable.is_err());
        assert_eq!(fs::read(root.path().join(".mk")).unwrap(), file_key);
        assert_eq!(entry_files(root.path()), before);
    }

    /// #142, as the Windows upgrade check found it: the vault still holds the
    /// key of an earlier 2.x install (its data folder was deleted, its
    /// Credential Manager entry was not), then 1.5.3 made a new key file and
    /// saved both API keys with it. The vault key stays the sealing key; the
    /// file's key is kept to open the 1.5.3 entries.
    #[test]
    fn a_stale_vault_key_stays_and_the_key_file_opens_the_1_5_3_entries() {
        let root = tempfile::tempdir().unwrap();
        let (stale, file_key) = (vec![9; 32], vec![7; 32]);
        vault_from_1_5_3(root.path(), &file_key);
        let before = entry_files(root.path());
        let vault = FakeVault::new(Some(stale.clone()));
        let never_write = |_: &[u8]| -> Result<(), String> { panic!("the vault key must stay") };

        let keys = load_key(root.path(), || vault.read(), never_write).unwrap();
        assert_eq!(
            keys,
            MasterKeys {
                primary: stale.clone(),
                fallback: Some(file_key.clone()),
            }
        );
        assert_eq!(vault.read().unwrap(), Some(stale));
        assert_eq!(fs::read(root.path().join(".mk")).unwrap(), file_key);
        assert_eq!(entry_files(root.path()), before, "load_key rewrites no entry");
        for entry in &before {
            let json = std::str::from_utf8(entry).unwrap();
            assert!(key_opens_entry(keys.fallback.as_deref().unwrap(), json));
            assert!(!key_opens_entry(&keys.primary, json));
        }
    }

    /// The same after 2.0.18 or 2.0.19 ran on it: they sealed the bridge
    /// token with the vault key. Each key opens some entries; both are kept.
    #[test]
    fn when_each_key_opens_some_entries_both_are_kept() {
        let root = tempfile::tempdir().unwrap();
        let (vault_key, file_key) = (vec![9; 32], vec![7; 32]);
        vault_from_1_5_3(root.path(), &file_key);
        fs::write(root.path().join("mcp_bridge_token.enc"), entry_file_for_test(&vault_key, "token")).unwrap();
        let vault = FakeVault::new(Some(vault_key.clone()));
        assert_eq!(
            vault.load(root.path()).unwrap(),
            MasterKeys {
                primary: vault_key.clone(),
                fallback: Some(file_key.clone()),
            }
        );
        assert_eq!(vault.read().unwrap(), Some(vault_key));
        assert_eq!(fs::read(root.path().join(".mk")).unwrap(), file_key);
    }

    #[test]
    fn a_key_file_planted_after_migration_never_locks_the_user_out() {
        let root = tempfile::tempdir().unwrap();
        let key = vec![7; 32];
        fs::write(root.path().join("secret.enc"), entry_file_for_test(&key, "value")).unwrap();
        let vault = FakeVault::new(Some(key.clone()));
        let never_write = |_: &[u8]| -> Result<(), String> { panic!("the vault key must stay") };
        // A different 32 byte key and a damaged one: the vault key is used,
        // the file is kept.
        for planted in [vec![9; 32], b"short".to_vec()] {
            fs::write(root.path().join(".mk"), &planted).unwrap();
            assert_eq!(
                load_key(root.path(), || vault.read(), never_write).unwrap(),
                MasterKeys::single(key.clone())
            );
            assert_eq!(fs::read(root.path().join(".mk")).unwrap(), planted);
        }
        // A planted key that opens a planted entry: it may only open, the
        // vault key stays the one that seals, and the user's own entry still
        // opens with it.
        let planted = vec![9; 32];
        fs::write(root.path().join(".mk"), &planted).unwrap();
        fs::write(root.path().join("planted.enc"), entry_file_for_test(&planted, "x")).unwrap();
        let keys = load_key(root.path(), || vault.read(), never_write).unwrap();
        assert_eq!(
            keys,
            MasterKeys {
                primary: key.clone(),
                fallback: Some(planted),
            }
        );
        let own = fs::read_to_string(root.path().join("secret.enc")).unwrap();
        assert!(key_opens_entry(&keys.primary, &own));
        // Even with every entry of the user gone, the planted key never
        // replaces the vault key.
        fs::remove_file(root.path().join("secret.enc")).unwrap();
        let keys = load_key(root.path(), || vault.read(), never_write).unwrap();
        assert_eq!(keys.primary, key);
        assert_eq!(vault.read().unwrap(), Some(key.clone()));
        // A file that holds the vault key is the migration's leftover: removed.
        fs::remove_file(root.path().join("planted.enc")).unwrap();
        fs::write(root.path().join(".mk"), &key).unwrap();
        assert_eq!(
            load_key(root.path(), || vault.read(), never_write).unwrap(),
            MasterKeys::single(key)
        );
        assert!(!root.path().join(".mk").exists());
    }

    #[test]
    fn the_old_app_key_file_goes_once_the_vault_holds_the_same_key() {
        let root = tempfile::tempdir().unwrap();
        let old = root.path().join("pub.youtube.desktop").join("secure_storage");
        let current = root.path().join("backstage.desktop").join("secure_storage");
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&current).unwrap();
        fs::write(old.join("token.enc"), b"ciphertext").unwrap();

        fs::write(old.join(".mk"), [3; 32]).unwrap();
        remove_old_app_key(&current, &[7; 32]);
        assert!(old.join(".mk").exists(), "a different key is kept");

        fs::write(old.join(".mk"), [7; 32]).unwrap();
        remove_old_app_key(&current, &[7; 32]);
        assert!(!old.join(".mk").exists(), "the copied key is deleted");
        assert_eq!(fs::read(old.join("token.enc")).unwrap(), b"ciphertext");

        // Nothing there: nothing to do.
        assert!(!remove_matching_key_file(&old, &[7; 32]).unwrap());
    }

    /// #142 on the real Windows Credential Manager (the CI Windows runner): a
    /// 1.5.3 vault folder, a stale entry left by an earlier 2.x install and
    /// the bridge token 2.0.19 sealed with it. Both API keys and the token
    /// must open, the Credential Manager key must stay, and once the 1.5.3
    /// entries are re-sealed with it the `.mk` file must go.
    #[cfg(target_os = "windows")]
    #[test]
    fn windows_credential_manager_keeps_its_key_and_the_1_5_3_keys_read_back() {
        let root = tempfile::tempdir().unwrap();
        let app_data = root.path().join("com.backstage.desktop");
        let directory = app_data.join(crate::secret_folders::SECURE_STORAGE_DIR);
        fs::create_dir_all(&directory).unwrap();
        let service = format!("backstage-ci-142-{:x}", OsRng.next_u64());
        let entry = vault_entry(&service, &directory).unwrap();
        struct Cleanup<'a>(&'a keyring::Entry);
        impl Drop for Cleanup<'_> {
            fn drop(&mut self) {
                let _ = self.0.delete_credential();
            }
        }
        let _cleanup = Cleanup(&entry);

        let (stale, file_key) = (vec![9; 32], vec![7; 32]);
        vault_from_1_5_3(&directory, &file_key);
        fs::write(directory.join("mcp_bridge_token.enc"), entry_file_for_test(&stale, "token")).unwrap();
        let token_before = fs::read(directory.join("mcp_bridge_token.enc")).unwrap();
        entry.set_secret(&stale).expect("Credential Manager takes the stale entry");

        let keys = master_key(&service, &directory).unwrap();
        assert_eq!(keys.primary, stale);
        assert_eq!(keys.fallback.as_deref(), Some(file_key.as_slice()));

        for start in ["first start", "restart"] {
            let storage = crate::secure_storage::SecureStorageManager::new(&service, &app_data).unwrap();
            assert_eq!(storage.retrieve("gemini_api_key").unwrap().as_deref(), Some("gemini-test"), "{start}");
            assert_eq!(storage.retrieve("youtube_api_key").unwrap().as_deref(), Some("youtube-test"), "{start}");
            assert_eq!(storage.retrieve("mcp_bridge_token").unwrap().as_deref(), Some("token"), "{start}");
            assert_eq!(entry.get_secret().unwrap(), stale, "{start}: the Credential Manager key stays");
            assert!(!directory.join(".mk").exists(), "{start}: .mk gone from the data folder");
            for entry_file in entry_files(&directory) {
                assert!(key_opens_entry(&stale, std::str::from_utf8(&entry_file).unwrap()));
            }
            assert_eq!(fs::read(directory.join("mcp_bridge_token.enc")).unwrap(), token_before);
        }
        assert_eq!(master_key(&service, &directory).unwrap(), MasterKeys::single(stale));
    }
}

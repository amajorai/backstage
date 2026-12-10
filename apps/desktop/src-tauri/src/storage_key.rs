use rand::{rngs::OsRng, RngCore};
use sha2::{Digest, Sha256};
use std::{fs, path::Path, sync::Once};

/// The old app's key file is checked once per run, not on every key load.
static OLD_APP_KEY_CHECK: Once = Once::new();

pub(crate) fn master_key(app_name: &str, directory: &Path) -> Result<Vec<u8>, String> {
    let identity = format!(
        "{:x}",
        Sha256::digest(directory.to_string_lossy().as_bytes())
    );
    let entry = keyring::Entry::new(app_name, &format!("encryption-key-{identity}"))
        .map_err(|e| e.to_string())?;
    load_key(
        directory,
        || match entry.get_secret() {
            Ok(bytes) => Ok(Some(bytes)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        },
        |bytes| entry.set_secret(bytes).map_err(|e| e.to_string()),
    )
    .inspect(|key| OLD_APP_KEY_CHECK.call_once(|| remove_old_app_key(directory, key)))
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
fn remove_matching_key_file(dir: &Path, key: &[u8]) -> Result<bool, String> {
    let path = dir.join(".mk");
    match fs::read(&path) {
        Ok(bytes) if bytes == key => fs::remove_file(&path).map(|()| true).map_err(|e| e.to_string()),
        Ok(_) => Ok(false),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

fn load_key(
    directory: &Path,
    read: impl Fn() -> Result<Option<Vec<u8>>, String>,
    write: impl Fn(&[u8]) -> Result<(), String>,
) -> Result<Vec<u8>, String> {
    let legacy_path = directory.join(".mk");
    let legacy = match fs::read(&legacy_path) {
        Ok(bytes) if bytes.len() == 32 => Some(Ok(bytes)),
        Ok(_) => Some(Err(())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error.to_string()),
    };
    if let Some(bytes) = read()? {
        if bytes.len() != 32 {
            return Err("Encryption key has invalid length".into());
        }
        // The vault only gets a key after a verified write, so it always
        // wins. A key file that holds the same key is the leftover of that
        // migration and goes. Any other key file (left by hand, or planted by
        // anything that can create files in the folder) never locks the user
        // out: it is ignored and kept, in case it holds an older key.
        match legacy {
            Some(Ok(file_key)) if file_key == bytes => {
                fs::remove_file(&legacy_path).map_err(|e| e.to_string())?;
            }
            Some(_) => eprintln!("[secure-storage] a key file that differs from the vault key was ignored"),
            None => {}
        }
        return Ok(bytes);
    }
    let bytes = match legacy {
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
            let mut bytes = vec![0u8; 32];
            OsRng.fill_bytes(&mut bytes);
            bytes
        }
    };
    write(&bytes)?;
    if read()?.as_ref() != Some(&bytes) {
        return Err("Encryption key migration could not be verified".into());
    }
    if legacy_path.exists() {
        fs::remove_file(&legacy_path).map_err(|e| e.to_string())?;
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    #[test]
    fn legacy_key_is_removed_only_after_verified_migration_and_restart_uses_same_key() {
        let root = tempfile::tempdir().unwrap();
        let legacy = vec![7; 32];
        fs::write(root.path().join(".mk"), &legacy).unwrap();
        fs::write(root.path().join("secret.enc"), b"ciphertext").unwrap();
        let vault = RefCell::new(None);
        let read = || Ok(vault.borrow().clone());
        let write = |bytes: &[u8]| {
            *vault.borrow_mut() = Some(bytes.to_vec());
            Ok(())
        };
        assert_eq!(load_key(root.path(), read, write).unwrap(), legacy);
        assert!(!root.path().join(".mk").exists());
        assert_eq!(load_key(root.path(), read, write).unwrap(), legacy);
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
        fs::write(root.path().join(".mk"), [7; 32]).unwrap();
        assert!(load_key(root.path(), || Err("vault unavailable".into()), |_| Ok(())).is_err());
        assert!(root.path().join(".mk").exists());
        assert!(load_key(root.path(), || Ok(None), |_| Err("write failed".into())).is_err());
        fs::write(root.path().join(".mk"), b"invalid").unwrap();
        assert!(load_key(root.path(), || Ok(None), |_| Ok(())).is_err());
        assert_eq!(
            fs::read(root.path().join("secret.enc")).unwrap(),
            b"ciphertext"
        );
    }
    #[test]
    fn a_key_file_planted_after_migration_never_locks_the_user_out() {
        let root = tempfile::tempdir().unwrap();
        let key = vec![7; 32];
        let vault = RefCell::new(Some(key.clone()));
        let read = || Ok(vault.borrow().clone());
        let never_write = |_: &[u8]| -> Result<(), String> { panic!("the vault key must stay") };
        // A different 32 byte key and a damaged one: the vault key is used,
        // the file is kept.
        for planted in [vec![9; 32], b"short".to_vec()] {
            fs::write(root.path().join(".mk"), &planted).unwrap();
            assert_eq!(load_key(root.path(), read, never_write).unwrap(), key);
            assert_eq!(fs::read(root.path().join(".mk")).unwrap(), planted);
        }
        // A file that holds the vault key is the migration's leftover: removed.
        fs::write(root.path().join(".mk"), &key).unwrap();
        assert_eq!(load_key(root.path(), read, never_write).unwrap(), key);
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
}

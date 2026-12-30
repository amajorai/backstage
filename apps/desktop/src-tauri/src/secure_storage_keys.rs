//! Opening entries with a given key, and the #142 re-seal: entries that only
//! the `.mk` file's key opens are sealed again with the vault key, then the
//! file goes. A child of `secure_storage`, so it reaches the manager's keys.

use super::{EncryptedData, SecureStorageError, SecureStorageManager, SecureStorageResult};
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Key, Nonce,
};
use base64::{engine::general_purpose, Engine as _};
use std::fs;
use std::io::Write as _;
use std::path::Path;
use std::sync::Mutex;

/// Two saves of one entry share its staged file: one at a time.
static REPLACING: Mutex<()> = Mutex::new(());

/// The AES key of 32 raw bytes.
pub(super) fn aes_key(bytes: &[u8]) -> Key<Aes256Gcm> {
    #[allow(deprecated)]
    *Key::<Aes256Gcm>::from_slice(bytes)
}

/// Whether `key` (32 bytes) opens `json`, the content of an entry file.
pub(crate) fn key_opens_entry(key: &[u8], json: &str) -> bool {
    key.len() == 32
        && serde_json::from_str::<EncryptedData>(json)
            .is_ok_and(|data| decrypt_with(&aes_key(key), &data).is_ok())
}

/// The content of an entry file for `value` sealed with `key`, as 1.5.3 and
/// every later release write it. Tests only.
#[cfg(test)]
pub(crate) fn entry_file_for_test(key: &[u8], value: &str) -> String {
    let manager = SecureStorageManager {
        master_key: aes_key(key),
        fallback_key: None,
        storage_dir: std::path::PathBuf::new(),
    };
    serde_json::to_string(&manager.encrypt(value).unwrap()).unwrap()
}

pub(super) fn decrypt_with(
    key: &Key<Aes256Gcm>,
    encrypted_data: &EncryptedData,
) -> SecureStorageResult<String> {
    let cipher = Aes256Gcm::new(key);

    let ciphertext = general_purpose::STANDARD
        .decode(&encrypted_data.ciphertext)
        .map_err(|e| {
            SecureStorageError::DecryptionFailed(format!("Invalid base64 in ciphertext: {}", e))
        })?;

    let nonce_bytes = general_purpose::STANDARD
        .decode(&encrypted_data.nonce)
        .map_err(|e| {
            SecureStorageError::DecryptionFailed(format!("Invalid base64 in nonce: {}", e))
        })?;
    // A damaged nonce is an entry that does not open, never a panic.
    if nonce_bytes.len() != 12 {
        return Err(SecureStorageError::DecryptionFailed(
            "Invalid nonce length".to_string(),
        ));
    }

    #[allow(deprecated)]
    let nonce = Nonce::from_slice(&nonce_bytes);

    let plaintext = cipher.decrypt(nonce, ciphertext.as_slice()).map_err(|e| {
        SecureStorageError::DecryptionFailed(format!("Decryption failed: {}", e))
    })?;

    String::from_utf8(plaintext).map_err(|e| {
        SecureStorageError::DecryptionFailed(format!("Invalid UTF-8 in decrypted data: {}", e))
    })
}

impl SecureStorageManager {
    /// #142: re-seals with the vault key every entry that only the key
    /// file's key opens, then removes the key file. Until all of them are
    /// re-sealed the file and the fallback key stay, so every entry keeps
    /// opening; a failure here costs nothing but a retry on the next start.
    /// The vault key is never replaced: a planted key file can only add
    /// entries that open, never choose the key new entries are sealed with.
    pub(super) fn retire_fallback_key(&mut self, file_key: &[u8]) {
        match self.reseal_fallback_entries() {
            Ok(resealed) => {
                eprintln!("[secure-storage] {resealed} entries re-sealed with the vault key");
                match crate::storage_key::remove_matching_key_file(&self.storage_dir, file_key) {
                    Ok(_) => self.fallback_key = None,
                    Err(error) => eprintln!("[secure-storage] key file not removed: {error}"),
                }
            }
            Err(error) => {
                eprintln!("[secure-storage] entries not re-sealed, the key file stays: {error}");
            }
        }
    }

    /// Re-seals with the master key each entry that does not open with it but
    /// opens with the fallback key. Entries that open with neither are left
    /// as they are. Returns how many were re-sealed.
    pub(super) fn reseal_fallback_entries(&self) -> SecureStorageResult<usize> {
        let Some(fallback) = &self.fallback_key else {
            return Ok(0);
        };
        let mut resealed = 0;
        for name in self.list_keys()? {
            if !crate::secure_entry::is_valid_name(&name) {
                continue;
            }
            let path = self.storage_dir.join(format!("{}.enc", name));
            let json = fs::read_to_string(&path)?;
            let Ok(data) = serde_json::from_str::<EncryptedData>(&json) else {
                continue;
            };
            if decrypt_with(&self.master_key, &data).is_ok() {
                continue;
            }
            let Ok(value) = decrypt_with(fallback, &data) else {
                continue;
            };
            self.replace_entry(&path, &value)?;
            resealed += 1;
        }
        Ok(resealed)
    }

    /// Writes `value` sealed with the master key next to `path`, checks that
    /// it opens to the same value, and only then puts it in place of `path`.
    pub(super) fn replace_entry(&self, path: &Path, value: &str) -> SecureStorageResult<()> {
        let json = serde_json::to_string(&self.encrypt(value)?).map_err(|e| {
            SecureStorageError::EncryptionFailed(format!("JSON serialization failed: {}", e))
        })?;
        let staged = path.with_extension("enc.tmp");
        let _one_at_a_time = REPLACING.lock().unwrap_or_else(|e| e.into_inner());
        let result = fs::File::create(&staged)
            .and_then(|mut file| {
                file.write_all(json.as_bytes())?;
                file.sync_all()
            })
            .map_err(SecureStorageError::from)
            .and_then(|()| {
                let written: EncryptedData = serde_json::from_str(&fs::read_to_string(&staged)?)
                    .map_err(|e| SecureStorageError::InvalidFormat(e.to_string()))?;
                if decrypt_with(&self.master_key, &written)? != value {
                    return Err(SecureStorageError::EncryptionFailed(
                        "the sealed entry does not read back".to_string(),
                    ));
                }
                fs::rename(&staged, path).map_err(SecureStorageError::from)
            });
        if result.is_err() {
            let _ = fs::remove_file(&staged);
        }
        result
    }
}

use crate::security::*;
/// Secure Storage Module
///
/// Provides encrypted storage utilities for sensitive data like API keys and tokens.
/// Uses AES-256-GCM encryption with SHA-256 key derivation.
use aes_gcm::{
    aead::{Aead, KeyInit, OsRng},
    Aes256Gcm, Key,
};
use base64::{engine::general_purpose, Engine as _};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::error::Error;
use std::fmt;
use std::fs;
use std::path::PathBuf;

/// Custom error type for secure storage operations
#[derive(Debug)]
pub enum SecureStorageError {
    EncryptionFailed(String),
    DecryptionFailed(String),
    InvalidFormat(String),
    IoError(std::io::Error),
    SystemInfoError(String),
}

impl fmt::Display for SecureStorageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SecureStorageError::EncryptionFailed(msg) => write!(f, "Encryption failed: {}", msg),
            SecureStorageError::DecryptionFailed(msg) => write!(f, "Decryption failed: {}", msg),
            SecureStorageError::InvalidFormat(msg) => write!(f, "Invalid format: {}", msg),
            SecureStorageError::IoError(err) => write!(f, "IO error: {}", err),
            SecureStorageError::SystemInfoError(msg) => write!(f, "System info error: {}", msg),
        }
    }
}

impl Error for SecureStorageError {}

impl From<std::io::Error> for SecureStorageError {
    fn from(err: std::io::Error) -> Self {
        SecureStorageError::IoError(err)
    }
}

/// Result type for secure storage operations
pub type SecureStorageResult<T> = Result<T, SecureStorageError>;

/// Structure representing encrypted data
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedData {
    /// Base64 encoded ciphertext
    pub ciphertext: String,
    /// Base64 encoded nonce
    pub nonce: String,
    /// Version of the encryption format
    pub version: u8,
}

/// Secure storage manager
pub struct SecureStorageManager {
    /// Master key for encryption
    master_key: Key<Aes256Gcm>,
    /// A second key that only opens entries, never seals them: the `.mk`
    /// file's key while it still opens entries the vault key does not
    /// (`storage_key::MasterKeys::fallback`).
    fallback_key: Option<Key<Aes256Gcm>>,
    /// Storage directory
    storage_dir: PathBuf,
}

// Opening entries with a given key, and the #142 re-seal of the entries only
// the key file's key opens.
#[path = "secure_storage_keys.rs"]
mod sealing;
#[cfg(test)]
pub(crate) use sealing::entry_file_for_test;
pub(crate) use sealing::key_opens_entry;
use sealing::{aes_key, decrypt_with};

impl SecureStorageManager {
    /// Initialize secure storage with a persistent random master key.
    pub fn new(app_name: &str, app_data_dir: &PathBuf) -> SecureStorageResult<Self> {
        let storage_dir = app_data_dir.join(crate::secret_folders::SECURE_STORAGE_DIR);
        if let Err(e) = fs::create_dir_all(&storage_dir) {
            return Err(SecureStorageError::IoError(e));
        }

        let keys = crate::storage_key::master_key(app_name, &storage_dir)
            .map_err(SecureStorageError::SystemInfoError)?;

        let mut manager = Self {
            master_key: aes_key(&keys.primary),
            fallback_key: keys.fallback.as_deref().map(aes_key),
            storage_dir,
        };
        if let Some(file_key) = keys.fallback.as_deref() {
            manager.retire_fallback_key(file_key);
        }
        Ok(manager)
    }

    /// Encrypt sensitive data
    ///
    /// # Arguments
    /// * `data` - Data to encrypt
    ///
    /// # Returns
    /// * `Ok(EncryptedData)` if encryption succeeds
    /// * `Err(SecureStorageError)` if encryption fails
    pub fn encrypt(&self, data: &str) -> SecureStorageResult<EncryptedData> {
        let cipher = Aes256Gcm::new(&self.master_key);
        let nonce_bytes = Self::generate_nonce();

        let ciphertext = cipher
            .encrypt(nonce_bytes.as_slice().into(), data.as_bytes())
            .map_err(|e| {
                SecureStorageError::EncryptionFailed(format!("Encryption failed: {}", e))
            })?;

        Ok(EncryptedData {
            ciphertext: general_purpose::STANDARD.encode(&ciphertext),
            nonce: general_purpose::STANDARD.encode(nonce_bytes.as_slice()),
            version: 1,
        })
    }

    /// Decrypt sensitive data
    ///
    /// # Arguments
    /// * `encrypted_data` - Data to decrypt
    ///
    /// # Returns
    /// * `Ok(String)` if decryption succeeds
    /// * `Err(SecureStorageError)` if decryption fails
    pub fn decrypt(&self, encrypted_data: &EncryptedData) -> SecureStorageResult<String> {
        match decrypt_with(&self.master_key, encrypted_data) {
            // An entry written with the older key: it opens with that one.
            Err(error) => match &self.fallback_key {
                Some(fallback) => decrypt_with(fallback, encrypted_data).map_err(|_| error),
                None => Err(error),
            },
            opened => opened,
        }
    }

    /// Store encrypted data to a file
    ///
    /// # Arguments
    /// * `key` - Storage key
    /// * `data` - Data to encrypt and store
    ///
    /// # Returns
    /// * `Ok(())` if storage succeeds
    /// * `Err(SecureStorageError)` if storage fails
    pub fn store(&self, key: &str, data: &str) -> SecureStorageResult<()> {
        // The name becomes a file name: only the fixed alphabet may reach the disk.
        if !crate::secure_entry::is_valid_name(key) {
            return Err(SecureStorageError::InvalidFormat(
                "Invalid storage key".to_string(),
            ));
        }

        // Encrypt data
        let encrypted = self.encrypt(data)?;

        // Serialize to JSON
        let json = serde_json::to_string(&encrypted).map_err(|e| {
            SecureStorageError::EncryptionFailed(format!("JSON serialization failed: {}", e))
        })?;

        // Write to file
        let file_path = self.storage_dir.join(format!("{}.enc", key));
        fs::write(&file_path, json)?;

        Ok(())
    }

    /// Retrieve and decrypt data from storage
    ///
    /// # Arguments
    /// * `key` - Storage key
    ///
    /// # Returns
    /// * `Ok(Option<String>)` with decrypted data or None if not found
    /// * `Err(SecureStorageError)` if retrieval fails
    pub fn retrieve(&self, key: &str) -> SecureStorageResult<Option<String>> {
        // The name becomes a file name: only the fixed alphabet may reach the disk.
        if !crate::secure_entry::is_valid_name(key) {
            return Err(SecureStorageError::InvalidFormat(
                "Invalid storage key".to_string(),
            ));
        }

        let file_path = self.storage_dir.join(format!("{}.enc", key));

        // Check if file exists
        if !file_path.exists() {
            return Ok(None);
        }

        // Read file
        let json = fs::read_to_string(&file_path)?;

        // Deserialize
        let encrypted: EncryptedData = serde_json::from_str(&json).map_err(|e| {
            SecureStorageError::InvalidFormat(format!("JSON deserialization failed: {}", e))
        })?;

        // A failed decrypt must never destroy ciphertext needed for recovery.
        let decrypted = self.decrypt(&encrypted)?;

        Ok(Some(decrypted))
    }

    /// Remove encrypted data from storage
    ///
    /// # Arguments
    /// * `key` - Storage key
    ///
    /// # Returns
    /// * `Ok(bool)` indicating whether data was removed
    /// * `Err(SecureStorageError)` if removal fails
    pub fn remove(&self, key: &str) -> SecureStorageResult<bool> {
        // The name becomes a file name: only the fixed alphabet may reach the disk.
        if !crate::secure_entry::is_valid_name(key) {
            return Err(SecureStorageError::InvalidFormat(
                "Invalid storage key".to_string(),
            ));
        }

        let file_path = self.storage_dir.join(format!("{}.enc", key));

        if file_path.exists() {
            fs::remove_file(&file_path)?;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    /// Check if a key exists in storage
    ///
    /// # Arguments
    /// * `key` - Storage key
    ///
    /// # Returns
    /// * `Ok(bool)` indicating whether the key exists
    /// * `Err(SecureStorageError)` if check fails
    pub fn exists(&self, key: &str) -> SecureStorageResult<bool> {
        // The name becomes a file name: only the fixed alphabet may reach the disk.
        if !crate::secure_entry::is_valid_name(key) {
            return Err(SecureStorageError::InvalidFormat(
                "Invalid storage key".to_string(),
            ));
        }

        let file_path = self.storage_dir.join(format!("{}.enc", key));
        Ok(file_path.exists())
    }

    /// Generate a cryptographically secure nonce
    fn generate_nonce() -> [u8; 12] {
        let mut nonce = [0u8; 12];
        OsRng.fill_bytes(&mut nonce);
        nonce
    }

    /// List all stored keys
    ///
    /// # Returns
    /// * `Ok(Vec<String>)` with list of keys
    /// * `Err(SecureStorageError)` if listing fails
    pub fn list_keys(&self) -> SecureStorageResult<Vec<String>> {
        let mut keys = Vec::new();

        if let Ok(entries) = fs::read_dir(&self.storage_dir) {
            for entry in entries.flatten() {
                if let Some(file_name) = entry.file_name().to_str() {
                    if file_name.ends_with(".enc") {
                        if let Some(key) = file_name.strip_suffix(".enc") {
                            keys.push(key.to_string());
                        }
                    }
                }
            }
        }

        Ok(keys)
    }

    /// The entry names the window may see: every stored entry except the
    /// reserved ones (`secure_entry::check_window_name`).
    pub fn window_keys(&self) -> SecureStorageResult<Vec<String>> {
        let mut keys = self.list_keys()?;
        keys.retain(|key| crate::secure_entry::check_window_name(key).is_ok());
        Ok(keys)
    }

    /// Removes every entry the window may name. Reserved entries (such as the
    /// YouTube sign-in) and the folder's other files stay.
    pub fn clear_window_entries(&self) -> SecureStorageResult<()> {
        for key in self.window_keys()? {
            self.remove(&key)?;
        }
        Ok(())
    }
}

/// Global secure storage instance (using OnceCell for thread safety)
static SECURE_STORAGE: once_cell::sync::OnceCell<SecureStorageManager> =
    once_cell::sync::OnceCell::new();

/// Initialize the global secure storage
///
/// # Arguments
/// * `app_name` - Application name
/// * `app_data_dir` - Application data directory
///
/// # Returns
/// * `Ok(())` if initialization succeeds
/// * `Err(SecureStorageError)` if initialization fails
pub fn init_secure_storage(app_name: &str, app_data_dir: &PathBuf) -> SecureStorageResult<()> {
    let manager = SecureStorageManager::new(app_name, app_data_dir)?;
    SECURE_STORAGE.set(manager).map_err(|_| {
        SecureStorageError::SystemInfoError("Secure storage already initialized".to_string())
    })
}

/// Get the global secure storage instance
///
/// # Returns
/// * `Some(&SecureStorageManager)` if initialized
/// * `None` if not initialized
pub fn get_secure_storage() -> Option<&'static SecureStorageManager> {
    SECURE_STORAGE.get()
}

// Tauri commands for frontend integration

#[tauri::command]
pub async fn secure_storage_store(
    _app_handle: tauri::AppHandle,
    key: String,
    value: String,
) -> Result<(), String> {
    // SECURITY: the name becomes a file name, and reserved entries are not
    // the window's (`secure_entry`).
    crate::secure_entry::check_window_name(&key)?;
    crate::secure_entry::check_window_value(&value)?;

    crate::security::validate_user_input(&value, "storage value", MAX_STORAGE_VALUE_LENGTH)
        .map_err(|e| format!("Invalid storage value: {}", e))?;

    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    storage.store(&key, &value).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secure_storage_retrieve(
    _app_handle: tauri::AppHandle,
    key: String,
) -> Result<Option<String>, String> {
    // SECURITY: the name becomes a file name.
    crate::secure_entry::check_window_name(&key)?;

    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    storage.retrieve(&key).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secure_storage_remove_encrypted(
    _app_handle: tauri::AppHandle,
    key: String,
) -> Result<bool, String> {
    // SECURITY: the name becomes a file name.
    crate::secure_entry::check_window_name(&key)?;

    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    storage.remove(&key).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secure_storage_exists(
    _app_handle: tauri::AppHandle,
    key: String,
) -> Result<bool, String> {
    // SECURITY: the name becomes a file name.
    crate::secure_entry::check_window_name(&key)?;

    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    // An entry counts only when it opens: a file the key cannot open is no
    // saved key, and Settings must not show it as one (#142). The value stays
    // in Rust; the window learns only yes or no.
    storage
        .retrieve(&key)
        .map(|value| value.is_some())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secure_storage_store_batch(
    _app_handle: tauri::AppHandle,
    items: Vec<(String, String)>,
) -> Result<(), String> {
    // SECURITY: Validate batch size
    if items.len() > 100 {
        return Err("Batch too large (max 100 items)".to_string());
    }

    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    for (key, value) in items {
        // SECURITY: Validate each item. The name becomes a file name, and
        // reserved entries are not the window's (`secure_entry`).
        crate::secure_entry::check_window_name(&key)?;
        crate::secure_entry::check_window_value(&value)?;

        crate::security::validate_user_input(&value, "storage value", MAX_STORAGE_VALUE_LENGTH)
            .map_err(|e| format!("Invalid storage value for key '{}': {}", key, e))?;

        storage
            .store(&key, &value)
            .map_err(|e| format!("Failed to store key '{}': {}", key, e.to_string()))?;
    }

    Ok(())
}

#[tauri::command]
pub async fn secure_storage_retrieve_batch(
    _app_handle: tauri::AppHandle,
    keys: Vec<String>,
) -> Result<std::collections::HashMap<String, Option<String>>, String> {
    // SECURITY: Validate batch size
    if keys.len() > 100 {
        return Err("Batch too large (max 100 items)".to_string());
    }

    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    let mut results = std::collections::HashMap::new();

    for key in keys {
        // SECURITY: Validate each key. The name becomes a file name.
        crate::secure_entry::check_window_name(&key)?;

        let value = storage
            .retrieve(&key)
            .map_err(|e| format!("Failed to retrieve key '{}': {}", key, e.to_string()))?;

        results.insert(key, value);
    }

    Ok(results)
}

#[tauri::command]
pub async fn secure_storage_list_keys(
    _app_handle: tauri::AppHandle,
) -> Result<Vec<String>, String> {
    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    // SECURITY: reserved entries are not the window's (`secure_entry`).
    storage.window_keys().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secure_storage_clear_all(_app_handle: tauri::AppHandle) -> Result<(), String> {
    // Ensure secure storage is initialized
    let storage = get_secure_storage().ok_or("Secure storage not initialized")?;

    // SECURITY: reserved entries are not the window's (`secure_entry`), so
    // clearing leaves them and the folder's other files in place.
    storage.clear_window_entries().map_err(|e| e.to_string())
}
#[cfg(test)] #[path = "secure_storage_tests.rs"] mod entry_name_tests;

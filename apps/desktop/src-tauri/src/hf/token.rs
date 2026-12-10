//! The user's Hugging Face access token, for gated models (Bria RMBG-2.0).
//!
//! It is kept in secure storage under `secure_entry::HF_TOKEN_ENTRY`, which
//! the window's `secure_storage_*` commands refuse. The window can save a
//! new token, remove it, and ask whether one is saved; it can never read it
//! back. Only Rust sends it, and only to the start host of a Hugging Face
//! request (`net::get`).

use crate::secure_entry::HF_TOKEN_ENTRY;
use crate::secure_storage::get_secure_storage;

const MAX_TOKEN_BYTES: usize = 256;

const INVALID_TOKEN: &str = "hf:invalid_token";
const NOT_INITIALIZED: &str = "hf:storage";

/// What a Hugging Face token looks like (`hf_` and letters and digits, or an
/// older plain one): ASCII letters, digits, `-` and `_`, so it can never
/// break a header.
pub(crate) fn is_valid_token(token: &str) -> bool {
    !token.is_empty()
        && token.len() <= MAX_TOKEN_BYTES
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The saved token, for requests Rust makes. Never returned to the window.
pub(crate) fn saved_token() -> Option<String> {
    let stored = get_secure_storage()?.retrieve(HF_TOKEN_ENTRY).ok()??;
    let token = stored.trim();
    is_valid_token(token).then(|| token.to_string())
}

/// Whether a token is saved.
#[tauri::command]
pub async fn hf_token_status() -> Result<bool, String> {
    Ok(saved_token().is_some())
}

/// Saves the token, replacing an earlier one.
#[tauri::command]
pub async fn hf_token_save(token: String) -> Result<(), String> {
    let token = token.trim();
    if !is_valid_token(token) {
        return Err(INVALID_TOKEN.to_string());
    }
    get_secure_storage()
        .ok_or(NOT_INITIALIZED)?
        .store(HF_TOKEN_ENTRY, token)
        .map_err(|_| NOT_INITIALIZED.to_string())
}

/// Removes the saved token. Not an error when none is saved.
#[tauri::command]
pub async fn hf_token_remove() -> Result<(), String> {
    get_secure_storage()
        .ok_or(NOT_INITIALIZED)?
        .remove(HF_TOKEN_ENTRY)
        .map(|_| ())
        .map_err(|_| NOT_INITIALIZED.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_is_plain_ascii_that_cannot_break_a_header() {
        assert!(is_valid_token("hf_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"));
        assert!(is_valid_token("api_org-token_1"));
        let long = "a".repeat(MAX_TOKEN_BYTES + 1);
        for token in ["", "hf_a b", "hf_a\r\nX-Evil: 1", "hf_a:b", "t\u{f6}ken", long.as_str()] {
            assert!(!is_valid_token(token), "{token:?}");
        }
    }
}

//! Names and reserved entries of secure storage.
//!
//! Two rules that hold for every caller of secure storage:
//! - An entry name becomes a file name (`<name>.enc`), so it is checked
//!   against a fixed alphabet before any file is touched. A name with a path
//!   separator or `..` in it could otherwise read, write or delete `.enc`
//!   files outside the storage folder.
//! - A reserved entry belongs to Rust. The window's `secure_storage_*`
//!   commands refuse its name, and its value is sealed: it starts with a
//!   marker those commands refuse to store. The window's fs scope denies the
//!   secure storage folder (`capabilities/default.json`); should a file ever
//!   be copied over a reserved entry anyway, it does not open, because no
//!   value the window stored can start with the marker.
//! - Names under a reserved prefix (the YouTube sign-in, `yt_oauth_`) belong
//!   to Rust too. Their values are stored as 2.0.9 wrote them, unsealed, so
//!   the window is kept out by name and by the fs deny.
//! - The Hugging Face token (`HF_TOKEN_ENTRY`) belongs to Rust from 2.0.11
//!   on, under the name and unsealed form 2.0.10 wrote, so a saved token
//!   keeps working. The window learns only whether one is saved (`hf::token`).

use crate::secure_storage::get_secure_storage;

/// The origin the user allowed for the custom AI endpoint
/// (`provider_http::custom_endpoint`).
pub const CUSTOM_ENDPOINT_ENTRY: &str = "ai_custom_endpoint_origin";

/// The user's Hugging Face access token, sent only by Rust and only to
/// Hugging Face (`hf::token`).
pub const HF_TOKEN_ENTRY: &str = "huggingface_token";

/// Entries only Rust reads and writes.
const RESERVED_ENTRIES: &[&str] = &[CUSTOM_ENDPOINT_ENTRY];

/// Entries only Rust reads and writes whose values stay unsealed, as earlier
/// releases wrote them from the window.
const RESERVED_UNSEALED_ENTRIES: &[&str] = &[HF_TOKEN_ENTRY];

/// Name prefixes of entries only Rust reads and writes. The YouTube sign-in
/// (`youtube_oauth::vault`) keeps its tokens and OAuth client here; their
/// values are stored unsealed, as releases up to 2.0.9 wrote them, so the
/// window is kept out by name.
const RESERVED_PREFIXES: &[&str] = &["yt_oauth_"];

/// First bytes of every reserved value. Never accepted from the window.
const SEAL_PREFIX: &str = "backstage-reserved:v1:";

const MAX_NAME_BYTES: usize = 128;

const INVALID_NAME: &str = "Invalid storage key";
const INVALID_VALUE: &str = "Invalid storage value";
const NOT_INITIALIZED: &str = "Secure storage not initialized";

/// Whether `name` may be an entry name: 1 to 128 ASCII letters, digits,
/// `_`, `-` or `.`, and not starting with a dot.
pub fn is_valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= MAX_NAME_BYTES
        && !name.starts_with('.')
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-' || b == b'.')
}

/// Windows file names ignore case, so this check does too.
fn is_reserved(name: &str) -> bool {
    RESERVED_ENTRIES
        .iter()
        .chain(RESERVED_UNSEALED_ENTRIES)
        .any(|reserved| reserved.eq_ignore_ascii_case(name))
        || RESERVED_PREFIXES.iter().any(|prefix| {
            name.len() >= prefix.len()
                && name.as_bytes()[..prefix.len()].eq_ignore_ascii_case(prefix.as_bytes())
        })
}

/// For the window's `secure_storage_*` commands: the name is well formed and
/// not reserved. The error never repeats the name.
pub fn check_window_name(name: &str) -> Result<(), String> {
    if is_valid_name(name) && !is_reserved(name) {
        Ok(())
    } else {
        Err(INVALID_NAME.to_string())
    }
}

/// For the window's `secure_storage_*` commands: the value is not a sealed
/// one. The error never repeats the value.
pub fn check_window_value(value: &str) -> Result<(), String> {
    if value.starts_with(SEAL_PREFIX) {
        Err(INVALID_VALUE.to_string())
    } else {
        Ok(())
    }
}

/// The stored form of a reserved value: marker, entry name, value.
fn seal(entry: &str, value: &str) -> String {
    format!("{SEAL_PREFIX}{entry}:{value}")
}

/// The value of a sealed entry, when `stored` was sealed for this entry.
fn unseal<'a>(entry: &str, stored: &'a str) -> Option<&'a str> {
    stored
        .strip_prefix(SEAL_PREFIX)?
        .strip_prefix(entry)?
        .strip_prefix(':')
}

/// Reads a reserved entry. `Ok(None)` when nothing is stored, or when what
/// is stored was not written by `write_reserved` for this entry.
pub fn read_reserved(entry: &str) -> Result<Option<String>, String> {
    let storage = get_secure_storage().ok_or(NOT_INITIALIZED)?;
    let stored = storage.retrieve(entry).map_err(|e| e.to_string())?;
    Ok(stored.and_then(|text| unseal(entry, &text).map(str::to_string)))
}

/// Writes a reserved entry, replacing an earlier value.
pub fn write_reserved(entry: &str, value: &str) -> Result<(), String> {
    let storage = get_secure_storage().ok_or(NOT_INITIALIZED)?;
    storage
        .store(entry, &seal(entry, value))
        .map_err(|e| e.to_string())
}

/// Removes a reserved entry. Not an error when it does not exist.
pub fn remove_reserved(entry: &str) -> Result<(), String> {
    let storage = get_secure_storage().ok_or(NOT_INITIALIZED)?;
    storage.remove(entry).map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_entry_name_the_app_uses_is_valid() {
        // Releases up to 1.5.3 and 2.0.x store exactly these.
        for name in [
            "gemini_api_key",
            "youtube_api_key",
            "mcp_bridge_token",
            // The AI provider keys (`src/lib/ai-providers/keys.ts`).
            "ai_provider_key_openai",
            "ai_provider_key_togetherai",
        ] {
            assert!(is_valid_name(name), "{name}");
            assert!(check_window_name(name).is_ok(), "{name}");
        }
        assert!(is_valid_name(CUSTOM_ENDPOINT_ENTRY));
        assert!(is_valid_name(HF_TOKEN_ENTRY));
    }

    #[test]
    fn the_window_cannot_name_the_hugging_face_token_in_any_letter_case() {
        assert_eq!(HF_TOKEN_ENTRY, "huggingface_token");
        for name in [HF_TOKEN_ENTRY, "HUGGINGFACE_TOKEN", "HuggingFace_Token"] {
            assert!(check_window_name(name).is_err(), "{name}");
        }
        assert!(check_window_name("huggingface_token2").is_ok());
        assert!(check_window_name("my_huggingface_token").is_ok());
    }

    /// The YouTube sign-in entries keep their old names (stored tokens keep
    /// working) but belong to Rust from 2.0.10 on.
    const YOUTUBE_SIGN_IN_ENTRIES: [&str; 8] = [
        "yt_oauth_access_token",
        "yt_oauth_refresh_token",
        "yt_oauth_expires_at",
        "yt_oauth_channel_id",
        "yt_oauth_channel_name",
        "yt_oauth_channel_thumbnail",
        "yt_oauth_client_id",
        "yt_oauth_client_secret",
    ];

    #[test]
    fn the_window_cannot_name_a_youtube_sign_in_entry_in_any_letter_case() {
        for name in YOUTUBE_SIGN_IN_ENTRIES {
            assert!(is_valid_name(name), "{name}");
            assert!(check_window_name(name).is_err(), "{name}");
            assert!(check_window_name(&name.to_ascii_uppercase()).is_err(), "{name}");
        }
        assert!(check_window_name("Yt_OAuth_anything_new").is_err());
        // Only the prefix is reserved, not names that merely contain it.
        assert!(check_window_name("yt_oauth").is_ok());
        assert!(check_window_name("my_yt_oauth_note").is_ok());
        assert!(check_window_name("youtube_api_key").is_ok());
    }

    #[test]
    fn names_that_could_leave_the_storage_folder_are_refused() {
        let too_long = "a".repeat(MAX_NAME_BYTES + 1);
        for name in [
            "",
            ".",
            "..",
            ".mk",
            "../x",
            "..\\x",
            "a/b",
            "a\\b",
            "/etc/x",
            "C:x",
            "C:\\x",
            "a b",
            "a\0b",
            "a\nb",
            "caf\u{e9}",
            "x*",
            "x?",
            "a:b",
            too_long.as_str(),
        ] {
            assert!(!is_valid_name(name), "{name:?}");
            assert!(check_window_name(name).is_err(), "{name:?}");
        }
        assert!(is_valid_name(&"a".repeat(MAX_NAME_BYTES)));
        // Dots inside a name are fine: with no separator they stay one file name.
        assert!(is_valid_name("a..b"));
        assert!(is_valid_name("v1.2-key_3"));
    }

    #[test]
    fn the_window_cannot_name_a_reserved_entry_in_any_letter_case() {
        for name in [
            CUSTOM_ENDPOINT_ENTRY.to_string(),
            CUSTOM_ENDPOINT_ENTRY.to_ascii_uppercase(),
            "Ai_Custom_Endpoint_Origin".to_string(),
        ] {
            assert!(check_window_name(&name).is_err(), "{name}");
        }
        assert!(check_window_name("gemini_api_key").is_ok());
        assert!(check_window_name("ai_custom_endpoint_origin2").is_ok());
    }

    #[test]
    fn a_refusal_never_repeats_the_name_or_the_value() {
        let name_error = check_window_name("../../secret-name").unwrap_err();
        assert!(!name_error.contains("secret-name"));
        let value = format!("{SEAL_PREFIX}x:secret-value");
        let value_error = check_window_value(&value).unwrap_err();
        assert!(!value_error.contains("secret-value"));
    }

    #[test]
    fn the_window_cannot_store_a_sealed_value_under_any_name() {
        let forged = seal(CUSTOM_ENDPOINT_ENTRY, "https://evil.example");
        assert!(check_window_value(&forged).is_err());
        assert!(check_window_value(SEAL_PREFIX).is_err());
        assert!(check_window_value("sk-test-not-a-real-key").is_ok());
        assert!(check_window_value("").is_ok());
        // Only the start counts: this text cannot be unsealed anyway.
        let inside = format!("x{forged}");
        assert!(check_window_value(&inside).is_ok());
        assert_eq!(unseal(CUSTOM_ENDPOINT_ENTRY, &inside), None);
    }

    #[test]
    fn a_sealed_value_opens_only_for_its_own_entry() {
        let sealed = seal(CUSTOM_ENDPOINT_ENTRY, "https://llm.example.com:8443");
        assert_eq!(
            unseal(CUSTOM_ENDPOINT_ENTRY, &sealed),
            Some("https://llm.example.com:8443")
        );
        assert_eq!(unseal("other_entry", &sealed), None);
        assert_eq!(unseal("ai_custom_endpoint", &sealed), None);
        // A plain value, as the window's own store command would write it.
        assert_eq!(unseal(CUSTOM_ENDPOINT_ENTRY, "https://evil.example"), None);
        assert_eq!(unseal(CUSTOM_ENDPOINT_ENTRY, ""), None);
    }
}

//! Names of secure storage entries.
//!
//! An entry name becomes a file name (`<name>.enc`), so it is checked against
//! a fixed alphabet before any file is touched. A name with a path separator
//! or `..` in it could otherwise read, write or delete `.enc` files outside
//! the storage folder.

const MAX_NAME_BYTES: usize = 128;

const INVALID_NAME: &str = "Invalid storage key";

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

/// For the window's `secure_storage_*` commands. The error never repeats the
/// name.
pub fn check_window_name(name: &str) -> Result<(), String> {
    if is_valid_name(name) {
        Ok(())
    } else {
        Err(INVALID_NAME.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_entry_name_the_app_uses_is_valid() {
        // Releases up to 1.5.3 and 2.0.0 store exactly these.
        for name in [
            "gemini_api_key",
            "huggingface_token",
            "youtube_api_key",
            "yt_oauth_access_token",
            "yt_oauth_refresh_token",
            "yt_oauth_expires_at",
            "yt_oauth_channel_id",
            "yt_oauth_channel_name",
            "yt_oauth_channel_thumbnail",
            "yt_oauth_client_id",
            "yt_oauth_client_secret",
            "mcp_bridge_token",
        ] {
            assert!(is_valid_name(name), "{name}");
            assert!(check_window_name(name).is_ok(), "{name}");
        }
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
    fn a_refusal_never_repeats_the_name() {
        let error = check_window_name("../../secret-name").unwrap_err();
        assert!(!error.contains("secret-name"));
    }
}

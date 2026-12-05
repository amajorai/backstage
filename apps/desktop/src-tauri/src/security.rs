/// Security utilities and constants
///
/// This module provides centralized security constants and validation functions
/// to prevent common injection and overflow attacks.

pub const MAX_STORAGE_VALUE_LENGTH: usize = 8192; // 8KB limit for secrets
pub const REPEATED_CHAR_LENGTH: usize = 256; // Limit for potentially abusive repeated chars
pub const LARGE_TEST_DATA_SIZE: usize = 1024 * 1024; // 1MB test data

/// Validate user input to prevent excessive length or invalid characters
///
/// # Arguments
/// * `input` - The string input to validate
/// * `field_name` - Name of the field for error reporting
/// * `max_length` - Maximum allowed length in bytes
///
/// # Returns
/// * `Ok(())` if valid
/// * `Err(String)` if invalid
pub fn validate_user_input(input: &str, field_name: &str, max_length: usize) -> Result<(), String> {
    if input.len() > max_length {
        return Err(format!(
            "{} exceeds maximum length of {} bytes",
            field_name, max_length
        ));
    }
    
    // Basic sanity check - ensure it's not full of null bytes
    if input.contains('\0') {
         return Err(format!("{} contains null bytes", field_name));
    }

    Ok(())
}

/// Label of the one window that may run commands on the user's behalf.
pub const MAIN_WINDOW_LABEL: &str = "main";

/// Whether `url` is a page of the app itself: the bundled frontend
/// (`tauri://localhost`, or `http(s)://tauri.localhost` on Windows and
/// Android), or the dev server while this is a dev build.
pub fn is_app_url(url: &tauri::Url, dev_url: Option<&tauri::Url>, dev_build: bool) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost")
                || (dev_build && dev_url.is_some_and(|dev| dev.origin() == url.origin()))
        }
        _ => false,
    }
}

/// For commands that act with the user's keys or run agent tools: the call
/// must come from the main window while it shows the app's own page.
///
/// Tauri checks its access list only for plugin commands (this app has no
/// app manifest), so without this check any page that ends up in a webview
/// could call the command. `Err` is a fixed sentence without the URL.
pub fn require_app_window(webview: &tauri::Webview) -> Result<(), String> {
    use tauri::Manager;

    const REFUSED: &str = "This command is only available to the Backstage window";
    if webview.label() != MAIN_WINDOW_LABEL {
        return Err(REFUSED.to_string());
    }
    let url = webview.url().map_err(|_| REFUSED.to_string())?;
    let dev_url = webview.app_handle().config().build.dev_url.clone();
    if is_app_url(&url, dev_url.as_ref(), tauri::is_dev()) {
        Ok(())
    } else {
        Err(REFUSED.to_string())
    }
}

#[cfg(test)]
mod app_window_tests {
    use super::is_app_url;

    fn url(raw: &str) -> tauri::Url {
        tauri::Url::parse(raw).expect("test URL parses")
    }

    #[test]
    fn the_bundled_frontend_is_the_app_on_every_platform() {
        for raw in [
            "tauri://localhost",
            "tauri://localhost/index.html",
            "http://tauri.localhost/",
            "https://tauri.localhost/settings",
        ] {
            assert!(is_app_url(&url(raw), None, false), "{raw}");
        }
    }

    #[test]
    fn web_pages_and_lookalikes_are_not_the_app() {
        let dev = url("http://localhost:1420/");
        for raw in [
            "https://example.com/",
            "http://evil.example/tauri.localhost",
            "https://tauri.localhost.evil.example/",
            "https://sub.tauri.localhost/",
            "tauri://evil.example/",
            "http://localhost:1420/",
            "http://localhost:3000/",
            "file:///C:/index.html",
            "data:text/html,hi",
            "about:blank",
        ] {
            // A release build never trusts the dev server address.
            assert!(!is_app_url(&url(raw), Some(&dev), false), "{raw}");
        }
    }

    #[test]
    fn the_dev_server_counts_only_in_a_dev_build_and_only_its_exact_origin() {
        let dev = url("http://localhost:1420/");
        assert!(is_app_url(&url("http://localhost:1420/editor"), Some(&dev), true));
        assert!(!is_app_url(&url("http://localhost:1421/"), Some(&dev), true));
        assert!(!is_app_url(&url("https://localhost:1420/"), Some(&dev), true));
        assert!(!is_app_url(&url("http://127.0.0.1:1420/"), Some(&dev), true));
        assert!(!is_app_url(&url("http://localhost:1420/"), None, true));
        assert!(!is_app_url(&url("https://example.com/"), Some(&dev), true));
    }
}

//! Starting secure storage without ending the app when it fails.
//!
//! The key store can fail at startup: no credential vault in this session, a
//! damaged legacy key file, two stored keys that disagree. Startup used to
//! `expect` on that, which ended Backstage before its window existed. Now the
//! app starts without secure storage: every `secure_storage_*` command
//! answers "Secure storage not initialized", nothing on disk is replaced or
//! removed, the window can ask why (`secure_storage_status`), and the user is
//! told once in a native dialog.

use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::secure_storage::{get_secure_storage, init_secure_storage};
use crate::security::MAIN_WINDOW_LABEL;

/// Set to any value to keep the startup warning off the screen (automated runs).
const NO_STARTUP_DIALOG_ENV: &str = "BACKSTAGE_NO_STARTUP_DIALOG";

/// Longest cause shown to the user or handed to the window.
const MAX_REASON_CHARS: usize = 300;

/// Why secure storage did not start in this run, when it did not.
static INIT_FAILURE: once_cell::sync::OnceCell<String> = once_cell::sync::OnceCell::new();

/// The cause as one bounded line. It comes from the key store or the file
/// system and is never a secret, but it is shown as it is, so it is cut.
fn bounded_reason(reason: &str) -> String {
    let one_line = reason.split_whitespace().collect::<Vec<_>>().join(" ");
    one_line.chars().take(MAX_REASON_CHARS).collect()
}

/// Starts secure storage. A failure is remembered and printed, never a panic.
pub fn start(app_name: &str, app_data_dir: &PathBuf) {
    if let Err(error) = init_secure_storage(app_name, app_data_dir) {
        let reason = bounded_reason(&error.to_string());
        eprintln!("[secure-storage] not available in this run: {reason}");
        let _ = INIT_FAILURE.set(reason);
    }
}

/// Whether secure storage works in this run, and why not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecureStorageStatus {
    pub available: bool,
    /// The cause as the key store or the file system reported it.
    pub reason: Option<String>,
}

fn status_from(available: bool, failure: Option<&str>) -> SecureStorageStatus {
    SecureStorageStatus {
        available,
        reason: if available {
            None
        } else {
            failure.map(str::to_string)
        },
    }
}

#[tauri::command]
pub fn secure_storage_status() -> SecureStorageStatus {
    status_from(
        get_secure_storage().is_some(),
        INIT_FAILURE.get().map(String::as_str),
    )
}

/// Tells the user once that secure storage did not start. Called when the
/// event loop runs. Without this the only sign would be features that fail.
pub fn warn_if_unavailable(app: &AppHandle) {
    if get_secure_storage().is_some() || std::env::var_os(NO_STARTUP_DIALOG_ENV).is_some() {
        return;
    }
    let Some(reason) = INIT_FAILURE.get() else {
        return;
    };
    let message = format!(
        "Backstage could not open its secure storage, so saved API keys and sign-ins are not available right now. Nothing was deleted.\n\nRestart Backstage. If this keeps happening, restart the computer or contact support.\n\nDetails: {reason}"
    );
    let mut dialog = app
        .dialog()
        .message(message)
        .title("Secure storage is not available")
        .kind(MessageDialogKind::Warning);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        dialog = dialog.parent(&window);
    }
    dialog.show(|_| {});
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_reason_is_reported_only_while_storage_is_unavailable() {
        assert_eq!(
            status_from(false, Some("vault unavailable")),
            SecureStorageStatus {
                available: false,
                reason: Some("vault unavailable".to_string()),
            }
        );
        assert_eq!(
            status_from(true, Some("stale")),
            SecureStorageStatus {
                available: true,
                reason: None,
            }
        );
        assert_eq!(status_from(false, None).reason, None);
    }

    #[test]
    fn a_long_or_multi_line_cause_is_cut_to_one_bounded_line() {
        let long = format!("first line\nsecond\tline {}", "x".repeat(1000));
        let bounded = bounded_reason(&long);
        assert!(bounded.starts_with("first line second line x"));
        assert_eq!(bounded.chars().count(), MAX_REASON_CHARS);
        assert!(!bounded.contains('\n'));
        assert_eq!(bounded_reason("short"), "short");
    }

    #[test]
    fn the_status_reaches_the_window_in_camel_case() {
        let json = serde_json::to_value(status_from(false, Some("why"))).unwrap();
        assert_eq!(json, serde_json::json!({ "available": false, "reason": "why" }));
    }

    #[test]
    fn a_storage_folder_that_cannot_be_created_is_an_error_not_a_panic() {
        // The parent is a file, so the folder cannot be made. The manager is
        // built directly: `start` would write the global failure record.
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("not-a-folder");
        std::fs::write(&file, b"x").unwrap();
        let result = crate::secure_storage::SecureStorageManager::new("backstage-test", &file);
        assert!(result.is_err());
    }
}

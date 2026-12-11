//! Starting secure storage without ending the app when it fails.
//!
//! The key store can fail at startup: no credential vault in this session, a
//! damaged legacy key file, two stored keys that disagree. Startup used to
//! `expect` on that, which ended Backstage before its window existed. Now the
//! app starts without secure storage: every `secure_storage_*` command
//! answers "Secure storage not initialized", nothing on disk is replaced or
//! removed, the window can ask why (`secure_storage_status`), and the user is
//! told in a native dialog that offers to try again.
//!
//! On macOS the key comes from the login keychain, and an updated app can be
//! asked for the login password before it may read it. Denied, the read fails
//! (never "no key", so no new key replaces the one the secrets need), and
//! "Try Again" reads the keychain again, which asks again.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::secure_storage::{get_secure_storage, init_secure_storage};
use crate::security::MAIN_WINDOW_LABEL;

/// Set to any value to keep the startup warning off the screen (automated runs).
const NO_STARTUP_DIALOG_ENV: &str = "BACKSTAGE_NO_STARTUP_DIALOG";

/// Longest cause shown to the user or handed to the window.
const MAX_REASON_CHARS: usize = 300;

/// What the user can do about it, under the cause.
const HOW_TO_FIX: &str = if cfg!(target_os = "macos") {
    "Choose Try Again. When macOS asks for your login keychain password, enter it and choose Always Allow, so Backstage is not asked again."
} else {
    "Choose Try Again. If this keeps happening, restart the computer or contact support."
};

/// Why secure storage is not available, while it is not.
static INIT_FAILURE: Mutex<Option<String>> = Mutex::new(None);

/// The app name and data folder of `start`, for "Try Again".
static START_ARGS: once_cell::sync::OnceCell<(String, PathBuf)> = once_cell::sync::OnceCell::new();

/// The cause as one bounded line. It comes from the key store or the file
/// system and is never a secret, but it is shown as it is, so it is cut.
fn bounded_reason(reason: &str) -> String {
    let one_line = reason.split_whitespace().collect::<Vec<_>>().join(" ");
    one_line.chars().take(MAX_REASON_CHARS).collect()
}

/// Runs one start attempt and keeps `failure` in step with it: the bounded
/// cause after a failure, nothing after a success.
fn attempt(
    failure: &Mutex<Option<String>>,
    init: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let result = init().map_err(|error| bounded_reason(&error));
    let mut failure = failure.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    match &result {
        Ok(()) => *failure = None,
        Err(reason) => {
            eprintln!("[secure-storage] not available: {reason}");
            *failure = Some(reason.clone());
        }
    }
    result
}

fn init_with(app_name: &str, app_data_dir: &PathBuf) -> Result<(), String> {
    if get_secure_storage().is_some() {
        return Ok(());
    }
    init_secure_storage(app_name, app_data_dir).map_err(|error| error.to_string())
}

/// Starts secure storage. A failure is remembered and printed, never a panic.
pub fn start(app_name: &str, app_data_dir: &PathBuf) {
    let _ = START_ARGS.set((app_name.to_string(), app_data_dir.clone()));
    let _ = attempt(&INIT_FAILURE, || init_with(app_name, app_data_dir));
}

/// Starts secure storage again after a failed start (the dialog's "Try
/// Again"). On macOS this reads the keychain again, which asks the user again.
fn retry() -> Result<(), String> {
    let Some((app_name, app_data_dir)) = START_ARGS.get() else {
        return Err("Secure storage was never started".to_string());
    };
    attempt(&INIT_FAILURE, || init_with(app_name, app_data_dir))
}

fn current_failure() -> Option<String> {
    INIT_FAILURE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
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
    let failure = current_failure();
    status_from(get_secure_storage().is_some(), failure.as_deref())
}

fn unavailable_message(reason: &str) -> String {
    format!(
        "Backstage could not open its secure storage, so saved API keys and sign-ins are not available right now. Nothing was deleted.\n\n{HOW_TO_FIX}\n\nDetails: {reason}"
    )
}

/// Tells the user that secure storage did not start, with "Try Again" and
/// "Not Now". Called when the event loop runs, and again after each failed
/// try. Without this the only sign would be features that fail. "Not Now"
/// leaves the app running without secure storage; the next start tries again.
pub fn warn_if_unavailable(app: &AppHandle) {
    if get_secure_storage().is_some() || std::env::var_os(NO_STARTUP_DIALOG_ENV).is_some() {
        return;
    }
    let Some(reason) = current_failure() else {
        return;
    };
    let mut dialog = app
        .dialog()
        .message(unavailable_message(&reason))
        .title("Secure storage is not available")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Try Again".to_string(),
            "Not Now".to_string(),
        ));
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        dialog = dialog.parent(&window);
    }
    let app = app.clone();
    dialog.show(move |try_again| {
        if !try_again {
            return;
        }
        // Off the dialog's thread: on macOS the keychain read waits for the
        // user's answer to the system's password prompt.
        std::thread::spawn(move || {
            if retry().is_err() {
                warn_if_unavailable(&app);
            }
        });
    });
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

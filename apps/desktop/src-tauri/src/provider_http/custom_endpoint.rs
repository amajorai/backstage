//! The user's own OpenAI compatible endpoint: which address may be one, and
//! how it becomes allowed.
//!
//! Rules (the why is in the report of the providers-sec task):
//! - https for every address. Plain http only for this computer (`localhost`,
//!   `127.0.0.1`, `[::1]`), because the key and the prompts would otherwise
//!   cross a network unencrypted.
//! - No user name or password in the address, nothing from `?` or `#` on.
//! - One custom origin (scheme, host, port) at a time. It becomes allowed
//!   only when the user says yes in a native dialog that names the origin.
//!   The dialog is opened here, not by the window, and the answer is kept in
//!   a reserved secure storage entry the window's own commands cannot write
//!   (`secure_entry.rs`). So a page that runs script in the window cannot
//!   allow an address on the user's behalf.
//! - A new origin asks again and replaces the old one. Removing the custom
//!   provider withdraws the permission.

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, Webview};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use super::{hosts, ERR_BAD_REQUEST, ERR_BUSY, ERR_NOT_ALLOWED, ERR_STORAGE};
use crate::secure_entry::{self, CUSTOM_ENDPOINT_ENTRY};
use crate::security::{require_app_window, MAIN_WINDOW_LABEL};

/// The origin the user allowed, if any. Read from secure storage on every
/// use, and only when it still meets the rules.
pub(crate) fn approved_origin() -> Option<String> {
    let stored = secure_entry::read_reserved(CUSTOM_ENDPOINT_ENTRY)
        .ok()
        .flatten()?;
    still_valid(stored)
}

/// A stored origin counts only when the rules give back exactly this text.
fn still_valid(stored: String) -> Option<String> {
    (hosts::custom_endpoint_origin(&stored).as_deref() == Some(stored.as_str())).then_some(stored)
}

#[derive(Debug, PartialEq, Eq)]
enum Step {
    /// The address breaks the rules.
    Refuse,
    /// Nothing to ask: a host Backstage talks to anyway, or the origin the
    /// user allowed before.
    Allowed(String),
    /// The user has to say yes to this origin first.
    Ask(String),
}

fn next_step(base_url: &str, approved: Option<&str>) -> Step {
    let Some(origin) = hosts::custom_endpoint_origin(base_url) else {
        return Step::Refuse;
    };
    let on_fixed_list = hosts::parse_url(&origin)
        .is_some_and(|url| hosts::classify(&url, None).is_some());
    if on_fixed_list || approved == Some(origin.as_str()) {
        Step::Allowed(origin)
    } else {
        Step::Ask(origin)
    }
}

/// One question at a time: a window cannot stack dialogs on the user.
static ASKING: AtomicBool = AtomicBool::new(false);

struct Question;

impl Question {
    fn open() -> Option<Self> {
        ASKING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Question)
    }
}

impl Drop for Question {
    fn drop(&mut self) {
        ASKING.store(false, Ordering::SeqCst);
    }
}

fn question_text(origin: &str) -> String {
    format!(
        "Backstage will send your prompts, your images and the key you enter for this endpoint to:\n\n{origin}\n\nOnly allow an address you trust."
    )
}

/// Asks in a native dialog. True only for a click on "Allow".
async fn ask_user(app: &AppHandle, origin: &str) -> bool {
    let (sender, receiver) = tokio::sync::oneshot::channel::<bool>();
    let mut dialog = app
        .dialog()
        .message(question_text(origin))
        .title("Allow this AI endpoint?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Allow".to_string(),
            "Cancel".to_string(),
        ));
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        dialog = dialog.parent(&window);
    }
    dialog.show(move |allowed| {
        let _ = sender.send(allowed);
    });
    receiver.await.unwrap_or(false)
}

/// The origin the user allowed for the custom endpoint, or none.
#[tauri::command]
pub fn provider_http_custom_endpoint(webview: Webview) -> Result<Option<String>, String> {
    require_app_window(&webview)?;
    Ok(approved_origin())
}

/// Checks a custom endpoint address and, for a new origin, asks the user.
/// `Ok` carries the allowed origin. Called from Settings > AI when the user
/// tests or saves the endpoint; nothing is sent to it before.
#[tauri::command]
pub async fn provider_http_allow_custom_endpoint(
    app: AppHandle,
    webview: Webview,
    base_url: String,
) -> Result<String, String> {
    require_app_window(&webview)?;
    let origin = match next_step(&base_url, approved_origin().as_deref()) {
        Step::Refuse => return Err(ERR_BAD_REQUEST.to_string()),
        Step::Allowed(origin) => return Ok(origin),
        Step::Ask(origin) => origin,
    };
    // Not asked when the answer could not be kept.
    if crate::secure_storage::get_secure_storage().is_none() {
        return Err(ERR_STORAGE.to_string());
    }
    let Some(_question) = Question::open() else {
        return Err(ERR_BUSY.to_string());
    };
    if !ask_user(&app, &origin).await {
        return Err(ERR_NOT_ALLOWED.to_string());
    }
    secure_entry::write_reserved(CUSTOM_ENDPOINT_ENTRY, &origin)
        .map_err(|_| ERR_STORAGE.to_string())?;
    Ok(origin)
}

/// Withdraws the permission. Not an error when none was given.
#[tauri::command]
pub fn provider_http_forget_custom_endpoint(webview: Webview) -> Result<(), String> {
    require_app_window(&webview)?;
    secure_entry::remove_reserved(CUSTOM_ENDPOINT_ENTRY).map_err(|_| ERR_STORAGE.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_that_breaks_the_rules_is_refused_without_a_question() {
        for bad in [
            "http://llm.example.com/v1",
            "http://192.168.1.10:8080/v1",
            "https://user:pw@llm.example.com/v1",
            "https://llm.example.com/v1?key=1",
            "ftp://llm.example.com/v1",
            "file:///C:/models",
            "not a url",
            "",
        ] {
            assert_eq!(next_step(bad, None), Step::Refuse, "{bad}");
            // An earlier yes to that very text does not help either.
            assert_eq!(next_step(bad, Some(bad)), Step::Refuse, "{bad}");
        }
    }

    #[test]
    fn a_new_origin_is_asked_and_the_allowed_one_is_not() {
        let ask = Step::Ask("https://llm.example.com:8443".to_string());
        assert_eq!(next_step("https://llm.example.com:8443/v1", None), ask);
        assert_eq!(
            next_step("https://llm.example.com:8443/v1", Some("https://llm.example.com")),
            ask
        );
        assert_eq!(
            next_step(
                " https://LLM.example.com:8443/v1/ ",
                Some("https://llm.example.com:8443")
            ),
            Step::Allowed("https://llm.example.com:8443".to_string())
        );
        assert_eq!(
            next_step("http://localhost:8080/v1", None),
            Step::Ask("http://localhost:8080".to_string())
        );
    }

    #[test]
    fn a_host_backstage_talks_to_anyway_needs_no_question() {
        assert_eq!(
            next_step("https://api.openai.com/v1", None),
            Step::Allowed("https://api.openai.com".to_string())
        );
        assert_eq!(
            next_step("http://localhost:11434/v1", None),
            Step::Allowed("http://localhost:11434".to_string())
        );
        // The same host on another port is not that host.
        assert_eq!(
            next_step("https://api.openai.com:8443/v1", None),
            Step::Ask("https://api.openai.com:8443".to_string())
        );
    }

    #[test]
    fn a_stored_value_that_is_not_a_clean_origin_counts_as_no_permission() {
        for stored in [
            "https://llm.example.com/v1",
            "https://llm.example.com/",
            "https://LLM.example.com",
            "http://llm.example.com",
            "llm.example.com",
            "",
        ] {
            assert_eq!(still_valid(stored.to_string()), None, "{stored}");
        }
        assert_eq!(
            still_valid("https://llm.example.com:8443".to_string()).as_deref(),
            Some("https://llm.example.com:8443")
        );
    }

    #[test]
    fn only_one_question_is_open_at_a_time() {
        let first = Question::open();
        assert!(first.is_some());
        assert!(Question::open().is_none());
        drop(first);
        assert!(Question::open().is_some());
    }

    #[test]
    fn the_question_names_the_origin() {
        let text = question_text("https://xn--bcher-kva.example");
        assert!(text.contains("\n\nhttps://xn--bcher-kva.example\n\n"));
    }
}

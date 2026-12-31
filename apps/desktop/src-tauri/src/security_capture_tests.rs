//! The capture toolbar and overlay may call only their own commands, and only
//! while they show the app's own page (`security::window_may_call`).

use super::{
    is_app_call_on, is_app_window, window_may_call, CAPTURE_HUD_COMMANDS, CAPTURE_OVERLAY_COMMANDS,
    CAPTURE_SHARED_COMMANDS, MAIN_WINDOW_LABEL,
};
use crate::studio::capture_windows::{HUD_LABEL, OVERLAY_LABEL};

const HTTP: bool = true; // Windows, Android

fn url(raw: &str) -> tauri::Url {
    tauri::Url::parse(raw).expect("test URL parses")
}

/// Commands no capture window may call: keys, agents, the bridge, files,
/// capture settings, and the overlay's click-through switch (main only).
const MAIN_ONLY: &[&str] = &[
    "secure_storage_retrieve",
    "secure_storage_retrieve_batch",
    "secure_storage_clear_all",
    "acp_prompt",
    "agent_write_export",
    "agent_read_image_file",
    "mcp_bridge_token_reveal",
    "mcp_bridge_set_enabled",
    "import_backup",
    "export_backup",
    "backup_manifest",
    "backup_size",
    "wipe_app_data",
    "studio_start_recording",
    "studio_export_start",
    "studio_capture_settings_get",
    "studio_capture_settings_set",
    "studio_capture_shortcuts_pause",
    "studio_overlay_set_passthrough",
    "studio_capture_display_set",
    "studio_capture_area_remember",
    "studio_close_quits",
    "studio_quit_hold",
    "studio_quit",
    "youtube_oauth_initiate",
];

#[test]
fn the_window_labels_are_the_capture_windows_own() {
    assert_eq!(HUD_LABEL, "capture-hud");
    assert_eq!(OVERLAY_LABEL, "capture-overlay");
}

#[test]
fn the_main_window_may_call_every_command() {
    for command in CAPTURE_HUD_COMMANDS.iter().chain(CAPTURE_OVERLAY_COMMANDS).chain(MAIN_ONLY) {
        assert!(window_may_call(MAIN_WINDOW_LABEL, command), "{command}");
    }
}

#[test]
fn each_capture_window_may_call_only_its_own_commands() {
    for command in CAPTURE_HUD_COMMANDS {
        assert!(window_may_call(HUD_LABEL, command), "{command}");
        assert!(!window_may_call(OVERLAY_LABEL, command), "{command}");
    }
    for command in CAPTURE_OVERLAY_COMMANDS {
        assert!(window_may_call(OVERLAY_LABEL, command), "{command}");
        assert!(!window_may_call(HUD_LABEL, command), "{command}");
    }
    for command in MAIN_ONLY {
        assert!(!window_may_call(HUD_LABEL, command), "{command}");
        assert!(!window_may_call(OVERLAY_LABEL, command), "{command}");
    }
    assert!(!window_may_call(HUD_LABEL, ""));
    assert!(!window_may_call(HUD_LABEL, "studio_hud_show "));
}

#[test]
fn both_capture_windows_may_only_report_an_error_besides_their_own_commands() {
    assert_eq!(CAPTURE_SHARED_COMMANDS, ["problem_report_send"]);
    for label in [HUD_LABEL, OVERLAY_LABEL] {
        assert!(window_may_call(label, "problem_report_send"), "{label}");
    }
}

#[test]
fn any_other_window_may_call_nothing() {
    for label in ["preview", "Main", "Capture-HUD", "capture-hud ", "capture", ""] {
        assert!(!is_app_window(label), "{label}");
        assert!(!window_may_call(label, "studio_hud_show"), "{label}");
        assert!(!window_may_call(label, "secure_storage_retrieve"), "{label}");
        assert!(!window_may_call(label, "problem_report_send"), "{label}");
    }
}

#[test]
fn a_capture_window_is_answered_only_on_an_app_page() {
    for label in [HUD_LABEL, OVERLAY_LABEL] {
        assert!(is_app_window(label));
        assert!(is_app_call_on(
            label,
            &url("http://tauri.localhost/capture.html#hud"),
            &["http://tauri.localhost"],
            None,
            false,
            HTTP
        ));
        for page in ["https://example.com/", "http://tauri.localhost:8080/capture.html", "about:blank"] {
            assert!(!is_app_call_on(label, &url(page), &[], None, false, HTTP), "{label} {page}");
        }
        assert!(!is_app_call_on(
            label,
            &url("http://tauri.localhost/capture.html"),
            &["https://example.com"],
            None,
            false,
            HTTP
        ));
    }
}

#[test]
fn every_allowed_capture_command_is_a_registered_command() {
    // A rename in the handler must not leave a stale name here (the window
    // would be refused) or a name that later means something else.
    let handler = include_str!("lib.rs");
    let commands = CAPTURE_HUD_COMMANDS.iter().chain(CAPTURE_OVERLAY_COMMANDS);
    for command in commands.chain(CAPTURE_SHARED_COMMANDS) {
        assert!(handler.contains(&format!("::{command},")), "{command} is not in lib.rs");
    }
}

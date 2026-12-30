// The availability report of `capture_shortcuts.rs`, without the plugin.

use super::*;
use crate::studio::capture_settings::CaptureSettings;

#[test]
fn registered_keys_are_available() {
    let settings = CaptureSettings::default();
    let checks = plan(&settings);
    let report = availability(&settings, &checks, [true; KEY_COUNT]);
    for (entry, check) in report.iter().zip(&checks) {
        // A window key is not planned where windows cannot be picked.
        assert_eq!(entry.available, matches!(check, Ok(Some(_))));
        assert_eq!(entry.error, None);
    }
    assert_eq!(report[0].label, label_for("Alt+Shift+S", cfg!(target_os = "macos")));
}

#[test]
fn a_failed_registration_says_another_app_holds_the_key() {
    let settings = CaptureSettings::default();
    let checks = plan(&settings);
    let mut registered = [true; KEY_COUNT];
    registered[1] = false;
    let report = availability(&settings, &checks, registered);
    assert!(!report[1].available);
    assert!(report[1].error.as_deref().unwrap().contains("Another app"));
}

#[test]
fn unbound_keys_are_unavailable_without_an_error() {
    let mut settings = CaptureSettings::default();
    settings.shortcuts.toggle_toolbar = String::new();
    let checks = plan(&settings);
    let report = availability(&settings, &checks, [true; KEY_COUNT]);
    assert!(!report[2].available);
    assert_eq!(report[2].error, None);
    assert_eq!(report[2].label, "");
}

#[test]
fn plan_errors_come_through_and_win_over_registration() {
    let mut settings = CaptureSettings::default();
    settings.shortcuts.record = "Alt+Shift+S".to_string();
    let checks = plan(&settings);
    let report = availability(&settings, &checks, [true; KEY_COUNT]);
    assert!(!report[3].available);
    assert!(report[3].error.as_deref().unwrap().contains("Already used"));
}

#[test]
fn the_shortcut_event_payload_is_camel_case() {
    let json = serde_json::to_value(CaptureShortcutEvent::new("record")).unwrap();
    assert_eq!(json, serde_json::json!({ "action": "record" }));
    let mut event = CaptureShortcutEvent::new("recordDisplay");
    event.display_id = Some("a@0,0".to_string());
    let json = serde_json::to_value(event).unwrap();
    assert_eq!(json, serde_json::json!({ "action": "recordDisplay", "displayId": "a@0,0" }));
}

#[test]
fn a_latch_of_all_keys_fires_once_per_press() {
    let mut latch = PressLatch::<KEY_COUNT>::default();
    assert!(latch.on_event(CaptureShortcutKey::Record, true));
    assert!(!latch.on_event(CaptureShortcutKey::Record, true));
    assert!(latch.on_event(CaptureShortcutKey::ScreenshotArea, true));
    assert!(latch.on_event(CaptureShortcutKey::CancelRecording, true));
    assert!(!latch.on_event(CaptureShortcutKey::Record, false));
    assert!(latch.on_event(CaptureShortcutKey::Record, true));
}

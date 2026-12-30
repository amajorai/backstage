// Pure parts of `global_hotkeys.rs`: no plugin, no real hotkey.

use super::*;
use crate::studio::capture_settings::CaptureSettings;

fn shortcut(text: &str) -> Shortcut {
    text.parse().unwrap()
}

#[test]
fn bindings_come_from_the_settings() {
    let mut settings = CaptureSettings::default();
    let [pause, stop, cancel] = bindings(&settings, false);
    assert_eq!(pause.label, "Alt+Shift+P");
    assert_eq!(stop.shortcut, Some(shortcut("Alt+Shift+R")));
    assert_eq!(cancel.shortcut, Some(shortcut("Alt+Shift+X")));
    settings.shortcuts.pause_recording = "Ctrl+Alt+F9".to_string();
    settings.shortcuts.cancel_recording = String::new();
    let [pause, _, cancel] = bindings(&settings, true);
    assert_eq!(pause.label, "Control+Option+F9");
    assert_eq!(cancel, Binding::default());
    settings.shortcuts_enabled = false;
    assert!(bindings(&settings, false).iter().all(|binding| *binding == Binding::default()));
}

#[test]
fn every_key_has_its_own_settings_row() {
    for key in ALL_KEYS {
        assert!(key.setting().recording_only(), "{key:?}");
    }
}

#[test]
fn latch_fires_once_per_press() {
    let mut latch = KeyLatch::default();
    assert!(latch.on_event(HotkeyKey::Pause, true));
    // Auto-repeat while held.
    assert!(!latch.on_event(HotkeyKey::Pause, true));
    assert!(!latch.on_event(HotkeyKey::Pause, true));
    assert!(!latch.on_event(HotkeyKey::Pause, false));
    assert!(latch.on_event(HotkeyKey::Pause, true));
}

#[test]
fn latch_keeps_the_keys_apart() {
    let mut latch = KeyLatch::default();
    assert!(latch.on_event(HotkeyKey::Pause, true));
    assert!(latch.on_event(HotkeyKey::Stop, true));
    assert!(!latch.on_event(HotkeyKey::Stop, true));
    assert!(!latch.on_event(HotkeyKey::Pause, false));
    assert!(!latch.on_event(HotkeyKey::Stop, true), "stop is still held");
}

#[test]
fn a_release_without_a_press_does_nothing() {
    let mut latch = KeyLatch::default();
    assert!(!latch.on_event(HotkeyKey::Stop, false));
    assert!(latch.on_event(HotkeyKey::Stop, true));
}

#[test]
fn registry_starts_once_and_gives_back_what_it_holds() {
    let mut registry = HotkeyRegistry::default();
    assert!(!registry.is_active());
    assert!(registry.begin());
    assert!(registry.is_active());
    assert!(!registry.begin(), "a second start while active");
    let pause = shortcut("Alt+Shift+P");
    registry.record(HotkeyKey::Pause, "Alt+Shift+P", Some(pause));
    registry.record(HotkeyKey::Stop, "Alt+Shift+R", None);
    assert_eq!(registry.end(), vec![pause]);
    assert!(!registry.is_active());
    // Ending again (stop after cancel) unregisters nothing.
    assert!(registry.end().is_empty());
}

#[test]
fn releasing_the_keys_keeps_the_recording_active() {
    let mut registry = HotkeyRegistry::default();
    registry.begin();
    registry.record(HotkeyKey::Cancel, "Alt+Shift+X", Some(shortcut("Alt+Shift+X")));
    assert_eq!(registry.release().len(), 1);
    assert!(registry.is_active());
    assert!(!registry.report(None).cancel.available);
}

#[test]
fn registry_report_marks_a_taken_key_unavailable() {
    let mut registry = HotkeyRegistry::default();
    registry.begin();
    registry.record(HotkeyKey::Pause, "Alt+Shift+P", Some(shortcut("Alt+Shift+P")));
    registry.record(HotkeyKey::Stop, "Alt+Shift+R", None);
    registry.record(HotkeyKey::Cancel, "", None);
    let entry = |label: &str, available: bool| HotkeyAvailability { label: label.to_string(), available };
    assert_eq!(
        registry.report(None),
        GlobalHotkeys {
            pause: entry("Alt+Shift+P", true),
            stop: entry("Alt+Shift+R", false),
            cancel: entry("", false),
        }
    );
    // The permanent record key stops too.
    assert_eq!(registry.report(Some("Ctrl+F9".to_string())).stop, entry("Ctrl+F9", true));
}

#[test]
fn registry_reports_nothing_available_when_idle_and_ignores_late_results() {
    let mut registry = HotkeyRegistry::default();
    registry.record(HotkeyKey::Pause, "Alt+Shift+P", Some(shortcut("Alt+Shift+P")));
    let report = registry.report(None);
    assert!(!report.pause.available);
    assert!(!report.stop.available);
    assert!(registry.end().is_empty());
    // A new session starts clean, even after an earlier one held keys.
    registry.begin();
    registry.record(HotkeyKey::Stop, "Alt+Shift+R", Some(shortcut("Alt+Shift+R")));
    registry.end();
    registry.begin();
    assert!(!registry.report(None).stop.available);
}

#[test]
fn event_payload_is_camel_case() {
    let json = serde_json::to_string(&RecorderHotkeyEvent { key: HotkeyKey::Pause }).unwrap();
    assert_eq!(json, r#"{"key":"pause"}"#);
    let json = serde_json::to_string(&RecorderHotkeyEvent { key: HotkeyKey::Stop }).unwrap();
    assert_eq!(json, r#"{"key":"stop"}"#);
}

#[test]
fn a_latch_ignores_an_index_out_of_range() {
    let mut latch = PressLatch::<2>::default();
    assert!(!latch.on_event(7usize, true));
    assert!(latch.on_event(1usize, true));
}

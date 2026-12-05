// Pure parts of `global_hotkeys.rs`: no plugin, no real hotkey.

use super::*;

#[test]
fn shortcuts_parse_in_the_plugin_syntax_and_differ() {
    assert_eq!(shortcut_text(HotkeyKey::Pause), "Alt+Shift+P");
    assert_eq!(shortcut_text(HotkeyKey::Stop), "Alt+Shift+R");
    for key in ALL_KEYS {
        let parsed: Result<tauri_plugin_global_shortcut::Shortcut, _> = shortcut_text(key).parse();
        assert!(parsed.is_ok(), "{} must parse", shortcut_text(key));
    }
}

#[test]
fn labels_say_option_on_macos() {
    assert_eq!(shortcut_label(HotkeyKey::Pause, false), "Alt+Shift+P");
    assert_eq!(shortcut_label(HotkeyKey::Stop, true), "Option+Shift+R");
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
fn registry_registers_once_and_unregisters_what_it_holds() {
    let mut registry = HotkeyRegistry::default();
    assert!(!registry.is_active());
    assert_eq!(registry.begin(), vec![HotkeyKey::Pause, HotkeyKey::Stop]);
    assert!(registry.is_active());
    // A second start while active registers nothing.
    assert!(registry.begin().is_empty());
    registry.record(HotkeyKey::Pause, true);
    registry.record(HotkeyKey::Stop, false);
    assert_eq!(registry.end(), vec![HotkeyKey::Pause]);
    assert!(!registry.is_active());
    // Ending again (stop after cancel) unregisters nothing.
    assert!(registry.end().is_empty());
}

#[test]
fn registry_report_marks_a_taken_key_unavailable() {
    let mut registry = HotkeyRegistry::default();
    registry.begin();
    registry.record(HotkeyKey::Pause, true);
    registry.record(HotkeyKey::Stop, false);
    let report = registry.report(false);
    assert_eq!(
        report,
        GlobalHotkeys {
            pause: HotkeyAvailability {
                label: "Alt+Shift+P".to_string(),
                available: true
            },
            stop: HotkeyAvailability {
                label: "Alt+Shift+R".to_string(),
                available: false
            },
        }
    );
}

#[test]
fn registry_reports_nothing_available_when_idle_and_ignores_late_results() {
    let mut registry = HotkeyRegistry::default();
    registry.record(HotkeyKey::Pause, true);
    let report = registry.report(true);
    assert!(!report.pause.available);
    assert!(!report.stop.available);
    assert!(registry.end().is_empty());
    // A new session starts clean, even after an earlier one held both keys.
    registry.begin();
    registry.record(HotkeyKey::Pause, true);
    registry.record(HotkeyKey::Stop, true);
    registry.end();
    registry.begin();
    assert!(!registry.report(false).pause.available);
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

#[test]
fn registry_holds_only_while_active() {
    let mut registry = HotkeyRegistry::default();
    registry.begin();
    registry.record(HotkeyKey::Stop, true);
    assert!(registry.holds(HotkeyKey::Stop));
    assert!(!registry.holds(HotkeyKey::Pause));
    // The stop key is given up for the capture toolbar's record key.
    registry.record(HotkeyKey::Stop, false);
    assert!(!registry.holds(HotkeyKey::Stop));
    registry.record(HotkeyKey::Stop, true);
    registry.end();
    assert!(!registry.holds(HotkeyKey::Stop));
}

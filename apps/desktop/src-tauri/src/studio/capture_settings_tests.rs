// Pure parts of `capture_settings.rs`, i.e. defaults, serde shape and the checks.

use super::*;

fn with(key: CaptureShortcutKey, text: &str) -> CaptureSettings {
    let mut settings = CaptureSettings::default();
    *settings.shortcuts.get_mut(key) = text.to_string();
    settings
}

#[test]
fn defaults_are_the_spec_bindings_and_all_plan_to_register() {
    let settings = CaptureSettings::default();
    assert_eq!(settings.shortcuts.screenshot_area, "Alt+Shift+S");
    assert_eq!(settings.shortcuts.screenshot_display, "Alt+Shift+F");
    assert_eq!(settings.shortcuts.toggle_toolbar, "Alt+Shift+T");
    assert_eq!(settings.shortcuts.record, "Alt+Shift+R");
    assert!(settings.shortcuts_enabled && settings.hide_from_capture);
    assert!(settings.copy_to_clipboard && settings.show_preview);
    assert_eq!(settings.save_folder, None);
    assert!(settings.keep_in_tray);
    for (key, check) in ALL_CAPTURE_KEYS.iter().zip(plan(&settings)) {
        if key.needs_windows() && !WINDOW_CAPTURE {
            assert!(matches!(check, Ok(None)), "{key:?}");
        } else {
            assert!(matches!(check, Ok(Some(_))), "{key:?}");
        }
    }
}

#[test]
fn serde_uses_the_contract_names_and_fills_missing_fields() {
    let json = serde_json::to_value(CaptureSettings::default()).unwrap();
    for key in ["shortcutsEnabled", "shortcuts", "hideFromCapture", "copyToClipboard", "showPreview", "saveFolder", "keepInTray"] {
        assert!(json.get(key).is_some(), "{key}");
    }
    for key in ALL_CAPTURE_KEYS {
        let name = serde_json::to_value(key).unwrap();
        assert!(json["shortcuts"].get(name.as_str().unwrap()).is_some(), "{key:?}");
    }
    let partial: CaptureSettings =
        serde_json::from_value(serde_json::json!({ "copyToClipboard": false, "shortcuts": { "record": "" } })).unwrap();
    assert!(!partial.copy_to_clipboard);
    assert!(partial.shortcuts_enabled);
    assert_eq!(partial.shortcuts.record, "");
    assert_eq!(partial.shortcuts.screenshot_area, "Alt+Shift+S");
    // A save of an older version has none of the newer keys.
    assert_eq!(partial.shortcuts.record_area, "Alt+Shift+2");
    assert_eq!(partial.shortcuts.pause_recording, "Alt+Shift+P");
    assert!(partial.keep_in_tray);
}

#[test]
fn unbound_and_disabled_plan_nothing() {
    let settings = with(CaptureShortcutKey::Record, "");
    assert_eq!(plan(&settings)[CaptureShortcutKey::Record.index()], Ok(None));
    let mut off = CaptureSettings::default();
    off.shortcuts_enabled = false;
    assert!(plan(&off).iter().all(|check| *check == Ok(None)));
}

#[test]
fn invalid_strings_are_errors_not_panics() {
    for text in ["Alt+Shift+", "Alt++S", "Shift+Nope", "Ctrl+S+T", "+"] {
        let settings = with(CaptureShortcutKey::ScreenshotArea, text);
        let check = &plan(&settings)[0];
        assert!(check.is_err(), "{text}");
    }
}

#[test]
fn a_typing_key_needs_a_strong_modifier() {
    assert!(plan(&with(CaptureShortcutKey::ScreenshotArea, "S"))[0].is_err());
    assert!(plan(&with(CaptureShortcutKey::ScreenshotArea, "Shift+S"))[0].is_err());
    assert!(matches!(plan(&with(CaptureShortcutKey::ScreenshotArea, "PrintScreen"))[0], Ok(Some(_))));
    assert!(matches!(plan(&with(CaptureShortcutKey::ScreenshotArea, "Shift+F9"))[0], Ok(Some(_))));
    assert!(matches!(plan(&with(CaptureShortcutKey::ScreenshotArea, "Ctrl+Shift+2"))[0], Ok(Some(_))));
}

#[test]
fn stop_may_share_the_record_key_and_no_other() {
    let stop = CaptureShortcutKey::StopRecording.index();
    let settings = CaptureSettings::default();
    assert_eq!(settings.shortcuts.record, settings.shortcuts.stop_recording);
    assert!(matches!(plan(&settings)[stop], Ok(Some(_))));
    let check = plan(&with(CaptureShortcutKey::StopRecording, "Alt+Shift+S"))[stop].clone();
    assert!(check.unwrap_err().contains("Screenshot of an area"));
}

#[test]
fn an_older_binding_keeps_its_keys_over_a_new_default() {
    // Someone already uses Alt+Shift+P for the toolbar: that stays, and the
    // pause row says so.
    let checks = plan(&with(CaptureShortcutKey::ToggleToolbar, "Shift+Alt+P"));
    assert!(matches!(checks[CaptureShortcutKey::ToggleToolbar.index()], Ok(Some(_))));
    let error = checks[CaptureShortcutKey::PauseRecording.index()].clone().unwrap_err();
    assert!(error.contains("Show or hide the toolbar"), "{error}");
}

#[test]
fn a_duplicate_is_an_error_on_the_later_key_only() {
    // Same keys in another order and spelling.
    let settings = with(CaptureShortcutKey::Record, "shift+alt+s");
    let checks = plan(&settings);
    assert!(matches!(checks[0], Ok(Some(_))));
    let error = checks[3].as_ref().unwrap_err();
    assert!(error.contains("Screenshot of an area"), "{error}");
}

#[test]
fn normalize_trims_and_drops_a_relative_folder() {
    let mut settings = with(CaptureShortcutKey::Record, "  Alt+Shift+R  ");
    settings.save_folder = Some("relative".to_string());
    let normalized = normalize(settings);
    assert_eq!(normalized.shortcuts.record, "Alt+Shift+R");
    assert_eq!(normalized.save_folder, None);
}

#[test]
fn labels_read_like_the_keyboard() {
    assert_eq!(label_for("Alt+Shift+S", false), "Alt+Shift+S");
    assert_eq!(label_for("Alt+Shift+S", true), "Option+Shift+S");
    assert_eq!(label_for("ctrl+shift+KeyA", false), "Ctrl+Shift+A");
    assert_eq!(label_for("CommandOrControl+Digit3", true), "Cmd+3");
    assert_eq!(label_for("", false), "");
}

#[test]
fn keys_index_in_contract_order() {
    let names: Vec<String> = ALL_CAPTURE_KEYS
        .iter()
        .map(|key| serde_json::to_value(key).unwrap().as_str().unwrap().to_string())
        .collect();
    assert_eq!(
        names,
        [
            "screenshotArea",
            "screenshotDisplay",
            "toggleToolbar",
            "record",
            "recordDisplay",
            "recordArea",
            "recordWindow",
            "recordLastArea",
            "screenshotWindow",
            "screenshotLastArea",
            "pauseRecording",
            "stopRecording",
            "cancelRecording",
        ]
    );
    for (index, key) in ALL_CAPTURE_KEYS.iter().enumerate() {
        assert_eq!(key.index(), index);
        assert_eq!(usize::from(*key), index);
    }
}

use super::super::capture_keys::{CaptureShortcutKey, CaptureShortcuts, ALL_CAPTURE_KEYS};
use super::{action_for, model, DisplayItem, Entry, TrayAction, KEY_PREFIX, POINTER_DISPLAY_ID};

fn keys(entries: &[Entry]) -> Vec<CaptureShortcutKey> {
    entries
        .iter()
        .filter_map(|entry| match entry {
            Entry::Item { id, .. } => match action_for(id) {
                Some(TrayAction::Key(key)) => Some(key),
                _ => None,
            },
            _ => None,
        })
        .collect()
}

fn two_displays() -> Vec<DisplayItem> {
    vec![
        DisplayItem { id: "display:1".into(), title: "One".into(), checked: true },
        DisplayItem { id: "display:2".into(), title: "Two".into(), checked: false },
    ]
}

#[test]
fn every_key_but_the_general_record_is_in_one_of_the_menus() {
    let mut all = keys(&model(false, true, None, Vec::new()));
    all.extend(keys(&model(true, true, None, Vec::new())));
    for key in ALL_CAPTURE_KEYS {
        // "Record" repeats the last mode; the menu names each mode instead.
        assert_eq!(all.contains(&key), key != CaptureShortcutKey::Record, "{key:?}");
    }
}

#[test]
fn a_running_recording_gets_pause_stop_and_delete() {
    let live = keys(&model(true, true, None, Vec::new()));
    assert!(live.contains(&CaptureShortcutKey::StopRecording));
    assert!(!live.contains(&CaptureShortcutKey::RecordDisplay));
    let idle = keys(&model(false, true, None, Vec::new()));
    assert!(!idle.contains(&CaptureShortcutKey::StopRecording));
}

#[test]
fn window_modes_are_left_out_where_windows_cannot_be_picked() {
    let found = keys(&model(false, false, None, Vec::new()));
    assert!(found.iter().all(|key| !key.needs_windows()));
}

#[test]
fn the_displays_show_only_when_there_is_a_choice() {
    let has = |entries: &[Entry]| entries.iter().any(|entry| matches!(entry, Entry::Displays(_)));
    assert!(!has(&model(false, true, None, Vec::new())));
    assert!(has(&model(false, true, None, two_displays())));
    assert!(!has(&model(true, true, None, two_displays())), "not in the middle of a recording");
}

#[test]
fn an_item_shows_its_shortcut_unless_shortcuts_are_off() {
    let shortcut_of = |entries: &[Entry]| {
        let wanted = format!("{KEY_PREFIX}{}", CaptureShortcutKey::RecordDisplay.index());
        entries
            .iter()
            .find_map(|entry| match entry {
                Entry::Item { id, shortcut, .. } if *id == wanted => Some(shortcut.clone()),
                _ => None,
            })
            .expect("record the display is in the menu")
    };
    let shortcuts = CaptureShortcuts::default();
    assert_eq!(shortcut_of(&model(false, true, Some(&shortcuts), Vec::new())), "Alt+Shift+1");
    assert_eq!(shortcut_of(&model(false, true, None, Vec::new())), "");
}

#[test]
fn a_click_is_read_back_from_its_id() {
    assert_eq!(action_for("open"), Some(TrayAction::Open));
    assert_eq!(action_for("quit"), Some(TrayAction::Quit));
    assert_eq!(action_for(POINTER_DISPLAY_ID), Some(TrayAction::Display(None)));
    assert_eq!(action_for("display:a:b"), Some(TrayAction::Display(Some("a:b".into()))));
    assert_eq!(action_for("key:0"), Some(TrayAction::Key(ALL_CAPTURE_KEYS[0])));
    assert_eq!(action_for("key:99"), None);
    assert_eq!(action_for("key:x"), None);
    assert_eq!(action_for("copy"), None);
}

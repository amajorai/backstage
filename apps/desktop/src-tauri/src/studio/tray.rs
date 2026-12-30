//! The tray icon (Windows) and menu bar icon (macOS): every recording and
//! screenshot mode, the display to record, and Quit, with the main window
//! closed. Linux has none (`background::HAS_TRAY`).
//!
//! The menu is worked out as plain data first (`model`), so it is tested
//! without a tray, and the real menu is only replaced when that data changed.

use super::capture_keys::{CaptureShortcutKey, CaptureShortcuts, ALL_CAPTURE_KEYS};

const OPEN_ID: &str = "open";
const QUIT_ID: &str = "quit";
const KEY_PREFIX: &str = "key:";
const DISPLAY_PREFIX: &str = "display:";
/// "The display under the pointer". No display has an empty id.
const POINTER_DISPLAY_ID: &str = "display:";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct DisplayItem {
    pub id: String,
    pub title: String,
    pub checked: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Entry {
    Separator,
    /// `shortcut` is shown beside the title; "" when there is none.
    Item { id: String, title: String, shortcut: String },
    Displays(Vec<DisplayItem>),
}

/// What a click in the menu asks for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum TrayAction {
    Open,
    Quit,
    Key(CaptureShortcutKey),
    /// `None`: the display under the pointer.
    Display(Option<String>),
}

pub(crate) fn action_for(id: &str) -> Option<TrayAction> {
    if let Some(index) = id.strip_prefix(KEY_PREFIX) {
        let key = ALL_CAPTURE_KEYS.get(index.parse::<usize>().ok()?)?;
        return Some(TrayAction::Key(*key));
    }
    if let Some(display) = id.strip_prefix(DISPLAY_PREFIX) {
        return Some(TrayAction::Display((!display.is_empty()).then(|| display.to_string())));
    }
    match id {
        OPEN_ID => Some(TrayAction::Open),
        QUIT_ID => Some(TrayAction::Quit),
        _ => None,
    }
}

/// The recording keys of the menu: the modes, or while a recording runs what
/// can be done with it.
fn recording_keys(recording: bool, windows: bool) -> Vec<CaptureShortcutKey> {
    use CaptureShortcutKey as Key;
    let keys = if recording {
        vec![Key::PauseRecording, Key::StopRecording, Key::CancelRecording]
    } else {
        vec![Key::RecordDisplay, Key::RecordArea, Key::RecordWindow, Key::RecordLastArea]
    };
    keys.into_iter().filter(|key| windows || !key.needs_windows()).collect()
}

fn screenshot_keys(windows: bool) -> Vec<CaptureShortcutKey> {
    use CaptureShortcutKey as Key;
    [Key::ScreenshotDisplay, Key::ScreenshotArea, Key::ScreenshotWindow, Key::ScreenshotLastArea]
        .into_iter()
        .filter(|key| windows || !key.needs_windows())
        .collect()
}

/// The whole menu. `displays` is empty with one display: there is nothing to
/// choose then. `shortcuts` is None while the shortcuts are off.
pub(crate) fn model(
    recording: bool,
    windows: bool,
    shortcuts: Option<&CaptureShortcuts>,
    displays: Vec<DisplayItem>,
) -> Vec<Entry> {
    let item = |key: CaptureShortcutKey| Entry::Item {
        id: format!("{KEY_PREFIX}{}", key.index()),
        title: key.title().to_string(),
        shortcut: shortcuts.map(|all| all.get(key).to_string()).unwrap_or_default(),
    };
    let plain = |id: &str, title: &str| Entry::Item {
        id: id.to_string(),
        title: title.to_string(),
        shortcut: String::new(),
    };
    let mut entries = vec![plain(OPEN_ID, "Open Backstage"), Entry::Separator];
    entries.extend(recording_keys(recording, windows).into_iter().map(item));
    if !recording && !displays.is_empty() {
        entries.push(Entry::Displays(displays));
    }
    entries.push(Entry::Separator);
    entries.extend(screenshot_keys(windows).into_iter().map(item));
    entries.push(Entry::Separator);
    entries.push(item(CaptureShortcutKey::ToggleToolbar));
    entries.push(Entry::Separator);
    entries.push(plain(QUIT_ID, "Quit Backstage"));
    entries
}

#[cfg(any(target_os = "windows", target_os = "macos"))]
pub use native::{create, is_shown, refresh};

#[cfg(any(target_os = "windows", target_os = "macos"))]
mod native {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;
    use std::time::Duration;

    use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::{AppHandle, Wry};

    use super::super::capture::list_displays;
    use super::super::capture_settings::{self, WINDOW_CAPTURE};
    use super::super::{background, capture_displays, capture_shortcuts, global_hotkeys, lock, StudioResult};
    use super::{action_for, model, DisplayItem, Entry, TrayAction, DISPLAY_PREFIX, OPEN_ID, POINTER_DISPLAY_ID, QUIT_ID};

    const TRAY_ID: &str = "backstage";
    /// The menu fades out before a capture, so it is never in the picture.
    const MENU_FADE: Duration = Duration::from_millis(300);

    static SHOWN: AtomicBool = AtomicBool::new(false);
    /// The entries the menu has now. Held while the menu is replaced; the
    /// main thread never takes it.
    static CURRENT: Mutex<Vec<Entry>> = Mutex::new(Vec::new());

    /// Whether the icon is there, so a hidden window can come back.
    pub fn is_shown() -> bool {
        SHOWN.load(Ordering::SeqCst)
    }

    /// In the app's setup, on the main thread. The full menu follows from
    /// `refresh`; until then it has Open and Quit.
    pub fn create(app: &AppHandle) -> tauri::Result<()> {
        let Some(icon) = app.default_window_icon().cloned() else {
            eprintln!("[tray] this build has no icon");
            return Ok(());
        };
        let open = MenuItem::with_id(app, OPEN_ID, "Open Backstage", true, None::<&str>)?;
        let quit = MenuItem::with_id(app, QUIT_ID, "Quit Backstage", true, None::<&str>)?;
        let menu = Menu::with_items(app, &[&open, &quit])?;
        TrayIconBuilder::with_id(TRAY_ID)
            .icon(icon)
            .tooltip("Backstage")
            .menu(&menu)
            // macOS opens the menu with any click; on Windows a left click
            // opens the app and a right click the menu.
            .show_menu_on_left_click(cfg!(target_os = "macos"))
            .on_menu_event(|app, event| {
                if let Some(action) = action_for(event.id().as_ref()) {
                    run(app, action);
                }
            })
            .on_tray_icon_event(|tray, event| match event {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } if cfg!(target_os = "windows") => background::show_main(tray.app_handle()),
                // A display may have been plugged in since.
                TrayIconEvent::Enter { .. } => refresh(tray.app_handle()),
                _ => {}
            })
            .build(app)?;
        SHOWN.store(true, Ordering::SeqCst);
        Ok(())
    }

    fn run(app: &AppHandle, action: TrayAction) {
        match action {
            TrayAction::Open => background::show_main(app),
            TrayAction::Quit => background::quit(app),
            TrayAction::Key(key) => {
                let app = app.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    std::thread::sleep(MENU_FADE);
                    capture_shortcuts::dispatch(&app, key);
                });
            }
            TrayAction::Display(id) => {
                let app = app.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    if let Err(error) = capture_displays::choose(&app, id.as_deref()) {
                        eprintln!("[tray] the display could not be chosen: {error}");
                    }
                    // The click already moved the check mark by itself.
                    update(&app, true);
                });
            }
        }
    }

    /// Brings the menu up to date from any thread, without waiting for it.
    pub fn refresh(app: &AppHandle) {
        if !is_shown() {
            return;
        }
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || update(&app, false));
    }

    fn update(app: &AppHandle, always: bool) {
        let mut current = lock(&CURRENT);
        let recording = global_hotkeys::is_active(app);
        let settings = capture_settings::load(app);
        let shortcuts = settings.shortcuts_enabled.then_some(&settings.shortcuts);
        // Without the list the rest of the menu still works.
        let displays = display_items(app).unwrap_or_default();
        let entries = model(recording, WINDOW_CAPTURE, shortcuts, displays);
        if !always && *current == entries {
            return;
        }
        let Some(tray) = app.tray_by_id(TRAY_ID) else {
            return;
        };
        let tooltip = if recording { "Backstage is recording" } else { "Backstage" };
        let shown = build(app, &entries)
            .and_then(|menu| tray.set_menu(Some(menu)))
            .and_then(|()| tray.set_tooltip(Some(tooltip)));
        match shown {
            Ok(()) => *current = entries,
            Err(error) => eprintln!("[tray] the menu could not be changed: {error}"),
        }
    }

    /// The displays to choose from; empty with only one.
    fn display_items(app: &AppHandle) -> StudioResult<Vec<DisplayItem>> {
        let displays = list_displays(app)?;
        if displays.len() < 2 {
            return Ok(Vec::new());
        }
        let chosen = capture_displays::choice(app)?.chosen;
        let names = capture_displays::monitor_names();
        let mut items = vec![DisplayItem {
            id: POINTER_DISPLAY_ID.to_string(),
            title: "The one under the pointer".to_string(),
            checked: chosen.is_none(),
        }];
        items.extend(displays.iter().enumerate().map(|(index, display)| {
            let name = capture_displays::display_title(display, index, &names);
            DisplayItem {
                id: format!("{DISPLAY_PREFIX}{}", display.id),
                title: format!("{name}, {} x {}", display.width, display.height),
                checked: chosen.as_deref() == Some(display.id.as_str()),
            }
        }));
        Ok(items)
    }

    fn menu_item(app: &AppHandle, id: &str, title: &str, shortcut: &str) -> tauri::Result<MenuItem<Wry>> {
        let with = |keys: Option<&str>| MenuItem::with_id(app, id, title, true, keys);
        if shortcut.is_empty() {
            return with(None);
        }
        // Keys the menu cannot show are left out; the item still works.
        with(Some(shortcut)).or_else(|_| with(None))
    }

    fn build(app: &AppHandle, entries: &[Entry]) -> tauri::Result<Menu<Wry>> {
        let mut items: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::with_capacity(entries.len());
        for entry in entries {
            items.push(match entry {
                Entry::Separator => Box::new(PredefinedMenuItem::separator(app)?),
                Entry::Item { id, title, shortcut } => Box::new(menu_item(app, id, title, shortcut)?),
                Entry::Displays(displays) => {
                    let submenu = Submenu::with_id(app, "displays", "Display to record", true)?;
                    for display in displays {
                        submenu.append(&CheckMenuItem::with_id(
                            app,
                            display.id.as_str(),
                            display.title.as_str(),
                            true,
                            display.checked,
                            None::<&str>,
                        )?)?;
                    }
                    Box::new(submenu)
                }
            });
        }
        let all: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|item| &**item).collect();
        Menu::with_items(app, &all)
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn create(_app: &tauri::AppHandle) -> tauri::Result<()> {
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn is_shown() -> bool {
    false
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn refresh(_app: &tauri::AppHandle) {}

#[cfg(test)]
#[path = "tray_tests.rs"]
mod tests;

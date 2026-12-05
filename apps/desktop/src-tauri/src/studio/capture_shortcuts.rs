//! The permanent, system-wide capture shortcuts (area screenshot, display
//! screenshot, toolbar toggle, record), registered from Rust through
//! `tauri-plugin-global-shortcut` like `global_hotkeys.rs`. The webview
//! never calls the plugin, so no capability grants it.
//!
//! The bindings come from the capture settings (`capture_settings.rs`) and
//! are registered at startup and again on every settings change. A held key
//! fires once (`PressLatch`). The screenshot keys run entirely in Rust, so
//! the screen is grabbed before any JavaScript runs.
//!
//! Coexistence with `global_hotkeys.rs`. While the permanent `record` key is
//! registered, a recording does not register its own stop key a second
//! time. The permanent key stops a running recording itself (it emits
//! `studio-recorder-hotkey { key: "stop" }`, the event the recorder already
//! handles) and otherwise emits `studio-capture-shortcut { action: "record" }`
//! to `main`. Registration here and there is serialized by one lock.

use std::sync::{Arc, Mutex, MutexGuard};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcut, Shortcut, ShortcutState};

use super::capture_settings::{
    label_for, load, plan, CaptureSettings, CaptureShortcutKey, ShortcutAvailability, ALL_CAPTURE_KEYS,
};
use super::global_hotkeys::{self, HotkeyKey, PressLatch, RecorderHotkeyEvent, RECORDER_HOTKEY_EVENT};
use super::screenshot::{self, OverlayMode, OverlayPurpose};
use super::{capture_windows, lock, StudioState};

pub const CAPTURE_SHORTCUT_EVENT: &str = "studio-capture-shortcut";

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CaptureShortcutEvent {
    pub action: &'static str,
}

/// A registered binding and its label.
type Held = Option<(Shortcut, String)>;

/// Kept in `StudioState`.
#[derive(Default)]
pub struct CaptureShortcutState {
    /// Serializes registration runs, here and in `global_hotkeys`.
    sync: Mutex<()>,
    held: Mutex<[Held; 4]>,
    /// The report of the last registration run.
    availability: Mutex<Option<[ShortcutAvailability; 4]>>,
    latch: Arc<Mutex<PressLatch<4>>>,
}

impl CaptureShortcutState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Held while shortcuts are registered or unregistered.
    pub(crate) fn registration_lock(&self) -> MutexGuard<'_, ()> {
        lock(&self.sync)
    }
}

fn is_mac() -> bool {
    cfg!(target_os = "macos")
}

/// The report for each key from the plan and the registration outcome
/// (`registered[i]` is only read for a planned shortcut).
pub fn availability(
    settings: &CaptureSettings,
    checks: &[Result<Option<Shortcut>, String>; 4],
    registered: [bool; 4],
) -> [ShortcutAvailability; 4] {
    ALL_CAPTURE_KEYS.map(|key| {
        let index = key.index();
        let label = label_for(settings.shortcuts.get(key), is_mac());
        let (available, error) = match &checks[index] {
            Ok(None) => (false, None),
            Err(message) => (false, Some(message.clone())),
            Ok(Some(_)) if registered[index] => (true, None),
            Ok(Some(_)) => (
                false,
                Some("Another app already uses this shortcut. Pick another one.".to_string()),
            ),
        };
        ShortcutAvailability { label, available, error }
    })
}

/// The report for Settings: the last registration run's, or (before the
/// first run finished) what is held right now.
pub fn current_availability(app: &AppHandle, settings: &CaptureSettings) -> [ShortcutAvailability; 4] {
    let checks = plan(settings);
    let Some(studio) = app.try_state::<StudioState>() else {
        return availability(settings, &checks, [false; 4]);
    };
    if let Some(report) = lock(&studio.capture_shortcuts.availability).clone() {
        return report;
    }
    let held = lock(&studio.capture_shortcuts.held);
    let registered = ALL_CAPTURE_KEYS.map(|key| held[key.index()].is_some());
    availability(settings, &checks, registered)
}

/// The label of the permanent record key while it is registered.
pub fn record_binding_label(app: &AppHandle) -> Option<String> {
    let studio = app.try_state::<StudioState>()?;
    let held = lock(&studio.capture_shortcuts.held);
    held[CaptureShortcutKey::Record.index()]
        .as_ref()
        .map(|(_, label)| label.clone())
}

/// Registers the bindings at startup, off the main thread.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = load(&app);
        apply(&app, &settings);
    });
}

/// Replaces the registered bindings with those of `settings` and returns
/// the report. Never fails. Blocks (the plugin waits for the main thread):
/// call it from a blocking thread.
pub fn apply(app: &AppHandle, settings: &CaptureSettings) -> [ShortcutAvailability; 4] {
    let checks = plan(settings);
    let Some(studio) = app.try_state::<StudioState>() else {
        return availability(settings, &checks, [false; 4]);
    };
    let state = &studio.capture_shortcuts;
    let _sync = state.registration_lock();
    let plugin = app.try_state::<GlobalShortcut<Wry>>();

    let previous = std::mem::take(&mut *lock(&state.held));
    if let Some(plugin) = plugin.as_ref() {
        for (shortcut, _) in previous.iter().flatten() {
            let _ = plugin.unregister(*shortcut);
        }
    }
    *lock(&state.latch) = PressLatch::default();
    // A recording's own stop key may hold the combination the record
    // binding wants; it comes back below when no record binding is held.
    global_hotkeys::release_stop_key(app);

    let mut registered = [false; 4];
    for key in ALL_CAPTURE_KEYS {
        let Ok(Some(shortcut)) = &checks[key.index()] else {
            continue;
        };
        let ok = match plugin.as_ref() {
            Some(plugin) => {
                let latch = state.latch.clone();
                plugin
                    .on_shortcut(*shortcut, move |app, _shortcut, event| {
                        let pressed = event.state == ShortcutState::Pressed;
                        if lock(&latch).on_event(key, pressed) {
                            dispatch(app, key);
                        }
                    })
                    .is_ok()
            }
            None => false,
        };
        if ok {
            let label = label_for(settings.shortcuts.get(key), is_mac());
            lock(&state.held)[key.index()] = Some((*shortcut, label));
        }
        registered[key.index()] = ok;
    }

    global_hotkeys::restore_stop_key(app);
    let report = availability(settings, &checks, registered);
    *lock(&state.availability) = Some(report.clone());
    report
}

/// Runs a key's action. Called on the main thread by the plugin, so the
/// work goes to the async runtime at once.
fn dispatch(app: &AppHandle, key: CaptureShortcutKey) {
    let app = app.clone();
    match key {
        CaptureShortcutKey::ScreenshotArea => {
            tauri::async_runtime::spawn(async move {
                let result = screenshot::begin_session(&app, OverlayPurpose::Screenshot, OverlayMode::Area).await;
                if let Err(error) = result {
                    eprintln!("[capture] area screenshot shortcut failed: {error}");
                }
            });
        }
        CaptureShortcutKey::ScreenshotDisplay => {
            tauri::async_runtime::spawn(async move {
                if let Err(error) = screenshot::take_display_screenshot(&app).await {
                    eprintln!("[capture] display screenshot shortcut failed: {error}");
                }
            });
        }
        CaptureShortcutKey::ToggleToolbar => {
            tauri::async_runtime::spawn(async move {
                if let Err(error) = capture_windows::toggle_hud(&app).await {
                    eprintln!("[capture] toolbar shortcut failed: {error}");
                }
            });
        }
        CaptureShortcutKey::Record => {
            // A running recording (its keys are registered) stops; anything
            // else is decided by the main window (start, or cancel a countdown).
            let _ = if global_hotkeys::is_active(&app) {
                app.emit(RECORDER_HOTKEY_EVENT, RecorderHotkeyEvent { key: HotkeyKey::Stop })
            } else {
                app.emit_to("main", CAPTURE_SHORTCUT_EVENT, CaptureShortcutEvent { action: "record" })
            };
        }
    }
}

#[cfg(test)]
#[path = "capture_shortcuts_tests.rs"]
mod tests;

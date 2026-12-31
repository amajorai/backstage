//! The permanent, system-wide capture shortcuts (screenshots, toolbar toggle,
//! record), registered from Rust through `tauri-plugin-global-shortcut` like
//! `global_hotkeys.rs`. The webview never calls the plugin, so no capability
//! grants it.
//!
//! The bindings come from the capture settings (`capture_settings.rs`) and
//! are registered at startup and again on every settings change. A held key
//! fires once (`PressLatch`). The screenshot keys run entirely in Rust, so
//! the screen is grabbed before any JavaScript runs. They work while the
//! window is hidden in the tray (`background.rs`).
//!
//! Coexistence with `global_hotkeys.rs`. While the permanent `record` key is
//! registered, a recording does not register the same combination for its
//! stop key. Every permanent record key stops a running recording (it emits
//! `studio-recorder-hotkey { key: "stop" }`, the event the recorder already
//! handles). Registration here and there is serialized by one lock.
//!
//! While Settings waits for the keys of a new shortcut, all of them are let
//! go (`set_paused`): the system gives a registered combination to its owner
//! only, so the field would never see it and the action would run instead.
//!
//! `studio-capture-shortcut` tells `main` what a key asked for that only the
//! recorder in the webview can do, or that a key could not run.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcut, Shortcut, ShortcutState};

use super::capture_settings::{
    label_for, load, plan, CaptureSettings, CaptureShortcutKey, ShortcutAvailability, ALL_CAPTURE_KEYS, KEY_COUNT,
};
use super::global_hotkeys::{self, HotkeyKey, PressLatch};
use super::screenshot::{self, OverlayMode, OverlayPurpose};
use super::{capture_displays, capture_windows, lock, shortcut_layout, StudioError, StudioResult, StudioState};

pub const CAPTURE_SHORTCUT_EVENT: &str = "studio-capture-shortcut";

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureShortcutEvent {
    pub action: &'static str,
    /// The display to record (`recordDisplay`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_id: Option<String>,
    /// Why a key could not run (`problem`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

impl CaptureShortcutEvent {
    pub fn new(action: &'static str) -> Self {
        Self { action, display_id: None, message: None }
    }
}

/// Sends an event to the main window, which holds the recorder.
pub fn tell_main(app: &AppHandle, event: CaptureShortcutEvent) -> tauri::Result<()> {
    app.emit_to("main", CAPTURE_SHORTCUT_EVENT, event)
}

/// A registered binding and its label.
type Held = Option<(Shortcut, String)>;

/// Kept in `StudioState`.
#[derive(Default)]
pub struct CaptureShortcutState {
    /// Serializes registration runs, here and in `global_hotkeys`.
    sync: Mutex<()>,
    held: Mutex<[Held; KEY_COUNT]>,
    /// The report of the last registration run.
    availability: Mutex<Option<[ShortcutAvailability; KEY_COUNT]>>,
    latch: Arc<Mutex<PressLatch<KEY_COUNT>>>,
    /// Let go for a shortcut field (`set_paused`). Changed under `sync`.
    paused: AtomicBool,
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
    checks: &[Result<Option<Shortcut>, String>; KEY_COUNT],
    registered: [bool; KEY_COUNT],
) -> [ShortcutAvailability; KEY_COUNT] {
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
pub fn current_availability(app: &AppHandle, settings: &CaptureSettings) -> [ShortcutAvailability; KEY_COUNT] {
    let checks = plan(settings);
    let Some(studio) = app.try_state::<StudioState>() else {
        return availability(settings, &checks, [false; KEY_COUNT]);
    };
    if let Some(report) = lock(&studio.capture_shortcuts.availability).clone() {
        return report;
    }
    let held = lock(&studio.capture_shortcuts.held);
    // The keys of a running recording are not tried yet: no news is no error.
    let registered = ALL_CAPTURE_KEYS.map(|key| key.recording_only() || held[key.index()].is_some());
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

/// True while a permanent key holds this combination.
pub fn holds(app: &AppHandle, shortcut: Shortcut) -> bool {
    app.try_state::<StudioState>().is_some_and(|studio| {
        lock(&studio.capture_shortcuts.held)
            .iter()
            .flatten()
            .any(|(held, _)| held.id() == shortcut.id())
    })
}

/// Registers the bindings at startup, off the main thread.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = load(&app);
        apply(&app, &settings);
        super::tray::refresh(&app);
    });
}

/// Replaces the registered bindings with those of `settings` and returns
/// the report. Never fails. Blocks (the plugin waits for the main thread):
/// call it from a blocking thread.
pub fn apply(app: &AppHandle, settings: &CaptureSettings) -> [ShortcutAvailability; KEY_COUNT] {
    let Some(studio) = app.try_state::<StudioState>() else {
        return availability(settings, &plan(settings), [false; KEY_COUNT]);
    };
    let _sync = studio.capture_shortcuts.registration_lock();
    register(app, &studio.capture_shortcuts, settings)
}

/// Lets go of every shortcut while a field in Settings waits for keys, and
/// registers the saved ones again after. Blocks like `apply`.
pub fn set_paused(app: &AppHandle, paused: bool) {
    let Some(studio) = app.try_state::<StudioState>() else {
        return;
    };
    let state = &studio.capture_shortcuts;
    let _sync = state.registration_lock();
    if paused {
        state.paused.store(true, Ordering::Relaxed);
        let_go(app, state);
    } else if state.paused.load(Ordering::Relaxed) {
        // Read under the lock, so a shortcut saved meanwhile is not undone.
        register(app, state, &load(app));
    }
}

pub fn is_paused(app: &AppHandle) -> bool {
    app.try_state::<StudioState>()
        .is_some_and(|studio| studio.capture_shortcuts.paused.load(Ordering::Relaxed))
}

/// Unregisters the permanent keys and those of a running recording. Call it
/// with the registration lock held.
fn let_go(app: &AppHandle, state: &CaptureShortcutState) {
    let previous = std::mem::take(&mut *lock(&state.held));
    if let Some(plugin) = app.try_state::<GlobalShortcut<Wry>>() {
        for (shortcut, _) in previous.iter().flatten() {
            let _ = plugin.unregister(*shortcut);
        }
    }
    *lock(&state.latch) = PressLatch::default();
    global_hotkeys::release_keys(app);
}

/// `apply` with the registration lock held.
fn register(
    app: &AppHandle,
    state: &CaptureShortcutState,
    settings: &CaptureSettings,
) -> [ShortcutAvailability; KEY_COUNT] {
    // A running recording's own keys may hold a combination a permanent key
    // wants; they come back below.
    let_go(app, state);
    state.paused.store(false, Ordering::Relaxed);
    // The user may have changed the keyboard layout since the last time.
    shortcut_layout::refresh(app);
    let checks = plan(settings);
    let plugin = app.try_state::<GlobalShortcut<Wry>>();

    let mut registered = [false; KEY_COUNT];
    for key in ALL_CAPTURE_KEYS.into_iter().filter(|key| !key.recording_only()) {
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

    let recording = global_hotkeys::restore_or_try_keys(app, settings);
    for (key, works) in global_hotkeys::ALL_KEYS.into_iter().zip(recording) {
        registered[key.setting().index()] = works;
    }
    let report = availability(settings, &checks, registered);
    *lock(&state.availability) = Some(report.clone());
    report
}

/// Runs a key's action. Called on the main thread by the plugin and by the
/// tray menu, so the work goes to the async runtime at once.
pub fn dispatch(app: &AppHandle, key: CaptureShortcutKey) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = run(&app, key).await {
            eprintln!("[capture] {} failed: {error}", key.title());
            report_problem(&app, &error);
        }
    });
}

/// Shows why a capture did not work: in the main window, or in the toolbar
/// when the main window is not in front.
pub(super) fn report_problem(app: &AppHandle, error: &StudioError) {
    let mut event = CaptureShortcutEvent::new("problem");
    event.message = Some(error.to_string());
    let _ = tell_main(app, event);
}

async fn run(app: &AppHandle, key: CaptureShortcutKey) -> StudioResult<()> {
    let sent = |result: tauri::Result<()>| result.map_err(|e| StudioError::new(e.to_string()));
    // A running recording (its countdown included) stops with every record key.
    let records = matches!(
        key,
        CaptureShortcutKey::Record
            | CaptureShortcutKey::RecordDisplay
            | CaptureShortcutKey::RecordArea
            | CaptureShortcutKey::RecordWindow
            | CaptureShortcutKey::RecordLastArea
    );
    if records && global_hotkeys::is_active(app) {
        global_hotkeys::press(app, HotkeyKey::Stop);
        return Ok(());
    }
    match key {
        CaptureShortcutKey::ScreenshotArea => {
            screenshot::begin_session(app, OverlayPurpose::Screenshot, OverlayMode::Area).await?;
        }
        CaptureShortcutKey::ScreenshotWindow => {
            screenshot::begin_session(app, OverlayPurpose::Screenshot, OverlayMode::Window).await?;
        }
        CaptureShortcutKey::ScreenshotDisplay => {
            screenshot::take_display_screenshot(app).await?;
        }
        CaptureShortcutKey::ScreenshotLastArea => screenshot::repeat_area(app, OverlayPurpose::Screenshot).await?,
        CaptureShortcutKey::ToggleToolbar => {
            capture_windows::toggle_hud(app).await?;
        }
        // The main window decides (start, or go back to the toolbar).
        CaptureShortcutKey::Record => sent(tell_main(app, CaptureShortcutEvent::new("record")))?,
        CaptureShortcutKey::RecordDisplay => {
            let mut event = CaptureShortcutEvent::new("recordDisplay");
            event.display_id = Some(capture_displays::recording_display(app)?.id);
            sent(tell_main(app, event))?;
        }
        CaptureShortcutKey::RecordArea => {
            screenshot::begin_session(app, OverlayPurpose::Record, OverlayMode::Area).await?;
        }
        CaptureShortcutKey::RecordWindow => {
            screenshot::begin_session(app, OverlayPurpose::Record, OverlayMode::Window).await?;
        }
        CaptureShortcutKey::RecordLastArea => screenshot::repeat_area(app, OverlayPurpose::Record).await?,
        CaptureShortcutKey::PauseRecording => global_hotkeys::press(app, HotkeyKey::Pause),
        CaptureShortcutKey::StopRecording => global_hotkeys::press(app, HotkeyKey::Stop),
        CaptureShortcutKey::CancelRecording => global_hotkeys::press(app, HotkeyKey::Cancel),
    }
    Ok(())
}

#[cfg(test)]
#[path = "capture_shortcuts_tests.rs"]
mod tests;

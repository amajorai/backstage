//! System-wide recorder hotkeys: pause or resume, stop, and cancel, from any
//! app.
//!
//! The keys come from the capture settings (`pauseRecording`,
//! `stopRecording`, `cancelRecording`) and are registered from Rust with
//! `tauri-plugin-global-shortcut` only while a recording runs
//! (`register_for_recording` at start, `unregister_for_recording` at stop
//! and cancel; at app exit the OS frees them with the process). The webview
//! never calls the plugin, so no capability entry exists for it. A press of
//! pause or stop emits `studio-recorder-hotkey` with
//! `{ key: "pause" | "stop" }`; the recorder store in the webview decides
//! what that means in its phase. A press of cancel emits
//! `studio-capture-shortcut { action: "cancelRecording" }` to `main`, which
//! asks before it deletes the take.
//!
//! The defaults use Alt+Shift (Option+Shift on macOS). The in-app keys
//! (Ctrl+Shift+P and Ctrl+Shift+R) are taken by common apps (command palette
//! of VS Code, private window and hard reload of browsers), which a
//! system-wide grab would break while recording them.
//!
//! A key that another program holds is reported as not available; the
//! recording goes on and the recording bar says so. Settings shows the same
//! without a recording: `capture_shortcuts::apply` tries each key once and
//! lets go of it.
//!
//! The capture toolbar's permanent `record` key (`capture_shortcuts.rs`)
//! stops a running recording too. While it holds the stop key's combination,
//! that is not registered a second time. Both modules register under one
//! lock (`CaptureShortcutState::registration_lock`).

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcut, Shortcut, ShortcutState};

use super::capture_settings::{label_for, load, plan, CaptureSettings, CaptureShortcutKey};
use super::capture_shortcuts::{self, CaptureShortcutEvent};
use super::{lock, StudioState};

pub const RECORDER_HOTKEY_EVENT: &str = "studio-recorder-hotkey";

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HotkeyKey {
    /// Pause while recording, resume while paused.
    Pause,
    Stop,
    Cancel,
}

pub const ALL_KEYS: [HotkeyKey; 3] = [HotkeyKey::Pause, HotkeyKey::Stop, HotkeyKey::Cancel];

impl HotkeyKey {
    fn index(self) -> usize {
        self as usize
    }

    /// The settings row that holds this key's combination.
    pub fn setting(self) -> CaptureShortcutKey {
        match self {
            HotkeyKey::Pause => CaptureShortcutKey::PauseRecording,
            HotkeyKey::Stop => CaptureShortcutKey::StopRecording,
            HotkeyKey::Cancel => CaptureShortcutKey::CancelRecording,
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyAvailability {
    /// Empty when the user cleared the key.
    pub label: String,
    /// False when another program holds the key (or registering failed).
    pub available: bool,
}

/// What the webview shows on the recording bar.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GlobalHotkeys {
    pub pause: HotkeyAvailability,
    pub stop: HotkeyAvailability,
    pub cancel: HotkeyAvailability,
}

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecorderHotkeyEvent {
    pub key: HotkeyKey,
}

/// What the settings ask for one key: its label and its combination (`None`
/// when cleared, refused, or the shortcuts are off).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Binding {
    pub label: String,
    pub shortcut: Option<Shortcut>,
}

pub fn bindings(settings: &CaptureSettings, is_mac: bool) -> [Binding; 3] {
    let checks = plan(settings);
    ALL_KEYS.map(|key| {
        let setting = key.setting();
        let shortcut = checks[setting.index()].as_ref().ok().copied().flatten();
        let label = match shortcut {
            Some(_) => label_for(settings.shortcuts.get(setting), is_mac),
            None => String::new(),
        };
        Binding { label, shortcut }
    })
}

// ---------------------------------------------------------------------------
// Pure state (tested in `global_hotkeys_tests.rs`)
// ---------------------------------------------------------------------------

impl From<HotkeyKey> for usize {
    fn from(key: HotkeyKey) -> usize {
        key.index()
    }
}

/// One action per press: a key fires on press and not again until it has
/// been released (macOS and X11 repeat while a key is held). `N` keys, each
/// addressed by its index; also used by `capture_shortcuts.rs`.
#[derive(Debug)]
pub struct PressLatch<const N: usize> {
    down: [bool; N],
}

impl<const N: usize> Default for PressLatch<N> {
    fn default() -> Self {
        Self { down: [false; N] }
    }
}

/// The latch of the recording-time keys.
pub type KeyLatch = PressLatch<3>;

impl<const N: usize> PressLatch<N> {
    /// Returns true when this event should act. An index out of range never acts.
    pub fn on_event(&mut self, key: impl Into<usize>, pressed: bool) -> bool {
        let Some(slot) = self.down.get_mut(key.into()) else {
            return false;
        };
        if !pressed {
            *slot = false;
            return false;
        }
        if *slot {
            return false;
        }
        *slot = true;
        true
    }
}

/// Which keys are registered, so every exit path unregisters exactly those
/// and a second start never registers twice.
#[derive(Default, Debug)]
pub struct HotkeyRegistry {
    active: bool,
    labels: [String; 3],
    held: [Option<Shortcut>; 3],
}

impl HotkeyRegistry {
    /// A recording begins; false when one is already active.
    pub fn begin(&mut self) -> bool {
        if self.active {
            return false;
        }
        self.active = true;
        self.held = [None; 3];
        true
    }

    /// The outcome of registering `key`: its label, and the combination when
    /// it is held.
    pub fn record(&mut self, key: HotkeyKey, label: &str, held: Option<Shortcut>) {
        if self.active {
            self.labels[key.index()] = label.to_string();
            self.held[key.index()] = held;
        }
    }

    /// The keys to unregister, while the recording goes on.
    pub fn release(&mut self) -> Vec<Shortcut> {
        std::mem::take(&mut self.held).into_iter().flatten().collect()
    }

    /// The recording ended: the keys to unregister.
    pub fn end(&mut self) -> Vec<Shortcut> {
        self.active = false;
        self.labels = Default::default();
        self.release()
    }

    pub fn is_active(&self) -> bool {
        self.active
    }

    /// What the bar shows. `record` is the label of the permanent record key
    /// while that is registered: it stops a recording too, so it stands in
    /// for a stop key that is cleared, taken, or the same combination.
    pub fn report(&self, record: Option<String>) -> GlobalHotkeys {
        let availability = |key: HotkeyKey| HotkeyAvailability {
            label: self.labels[key.index()].clone(),
            available: self.active && self.held[key.index()].is_some(),
        };
        let mut stop = availability(HotkeyKey::Stop);
        if let (false, Some(label)) = (stop.available, record) {
            stop = HotkeyAvailability { label, available: true };
        }
        GlobalHotkeys {
            pause: availability(HotkeyKey::Pause),
            stop,
            cancel: availability(HotkeyKey::Cancel),
        }
    }
}

/// Kept in `StudioState`.
#[derive(Default)]
pub struct HotkeyState {
    registry: Mutex<HotkeyRegistry>,
    latch: Arc<Mutex<KeyLatch>>,
}

impl HotkeyState {
    pub fn new() -> Self {
        Self::default()
    }
}

// ---------------------------------------------------------------------------
// Registration (needs the plugin; blocking: call from `spawn_blocking`)
// ---------------------------------------------------------------------------

/// Registers the keys for a recording that is starting and returns what the
/// bar shows. Never fails: a key that cannot be registered is reported as
/// not available. The plugin waits for the main thread, so this blocks.
pub fn register_for_recording(app: &AppHandle) -> GlobalHotkeys {
    let Some(studio) = app.try_state::<StudioState>() else {
        return HotkeyRegistry::default().report(None);
    };
    let report = {
        // One registration run at a time, also against the capture shortcuts.
        let _sync = studio.capture_shortcuts.registration_lock();
        let state = &studio.hotkeys;
        if lock(&state.registry).begin() {
            hold_keys(app, &load(app));
        }
        let record = capture_shortcuts::record_binding_label(app);
        let report = lock(&state.registry).report(record);
        report
    };
    super::tray::refresh(app);
    report
}

/// Registers the keys of the running recording. Returns for each key whether
/// its combination works now. Called under the registration lock. Blocks.
fn hold_keys(app: &AppHandle, settings: &CaptureSettings) -> [bool; 3] {
    let Some(studio) = app.try_state::<StudioState>() else {
        return [false; 3];
    };
    let state = &studio.hotkeys;
    *lock(&state.latch) = KeyLatch::default();
    let bindings = bindings(settings, cfg!(target_os = "macos"));
    ALL_KEYS.map(|key| {
        let binding = &bindings[key.index()];
        // The permanent record key holds this combination and stops the
        // recording itself.
        let shared = binding.shortcut.is_some_and(|shortcut| capture_shortcuts::holds(app, shortcut));
        let held = binding
            .shortcut
            .filter(|shortcut| !shared && register_key(app, state, key, *shortcut));
        lock(&state.registry).record(key, &binding.label, held);
        shared || held.is_some()
    })
}

/// Registers one recording-time key; true on success. Blocks.
fn register_key(app: &AppHandle, state: &HotkeyState, key: HotkeyKey, shortcut: Shortcut) -> bool {
    let Some(plugin) = app.try_state::<GlobalShortcut<Wry>>() else {
        return false;
    };
    let latch = state.latch.clone();
    plugin
        .on_shortcut(shortcut, move |app, _shortcut, event| {
            let pressed = event.state == ShortcutState::Pressed;
            if lock(&latch).on_event(key, pressed) {
                press(app, key);
            }
        })
        .is_ok()
}

/// Runs a key's action, for the key itself and for the tray menu.
pub fn press(app: &AppHandle, key: HotkeyKey) {
    let _ = match key {
        HotkeyKey::Cancel => capture_shortcuts::tell_main(app, CaptureShortcutEvent::new("cancelRecording")),
        HotkeyKey::Pause | HotkeyKey::Stop => app.emit(RECORDER_HOTKEY_EVENT, RecorderHotkeyEvent { key }),
    };
}

/// Lets go of a running recording's keys, so the capture shortcuts can be
/// registered again (they may want the same combinations). Called by
/// `capture_shortcuts::apply` under the registration lock. Blocks.
pub fn release_keys(app: &AppHandle) {
    let Some(studio) = app.try_state::<StudioState>() else {
        return;
    };
    let keys = lock(&studio.hotkeys.registry).release();
    unregister(app, keys);
}

/// After the capture shortcuts are registered: takes the keys of a running
/// recording back, or, without a recording, tries each key once so Settings
/// can say when another app holds it. Called by `capture_shortcuts::apply`
/// under the registration lock. Blocks.
pub fn restore_or_try_keys(app: &AppHandle, settings: &CaptureSettings) -> [bool; 3] {
    if is_active(app) {
        return hold_keys(app, settings);
    }
    let Some(plugin) = app.try_state::<GlobalShortcut<Wry>>() else {
        return [false; 3];
    };
    bindings(settings, cfg!(target_os = "macos")).map(|binding| {
        let Some(shortcut) = binding.shortcut else {
            return false;
        };
        if capture_shortcuts::holds(app, shortcut) {
            return true;
        }
        let free = plugin.register(shortcut).is_ok();
        if free {
            let _ = plugin.unregister(shortcut);
        }
        free
    })
}

fn unregister(app: &AppHandle, keys: Vec<Shortcut>) {
    if keys.is_empty() {
        return;
    }
    if let Some(plugin) = app.try_state::<GlobalShortcut<Wry>>() {
        for shortcut in keys {
            let _ = plugin.unregister(shortcut);
        }
    }
}

/// Unregisters the keys of the recording that ended. Safe to call when none
/// are registered. Blocks like `register_for_recording`.
pub fn unregister_for_recording(app: &AppHandle) {
    let Some(studio) = app.try_state::<StudioState>() else {
        return;
    };
    {
        let _sync = studio.capture_shortcuts.registration_lock();
        let state = &studio.hotkeys;
        let keys = lock(&state.registry).end();
        *lock(&state.latch) = KeyLatch::default();
        unregister(app, keys);
    }
    super::tray::refresh(app);
}

/// True while keys are registered for a recording.
pub fn is_active(app: &AppHandle) -> bool {
    app.try_state::<StudioState>()
        .map(|studio| lock(&studio.hotkeys.registry).is_active())
        .unwrap_or(false)
}

#[cfg(test)]
#[path = "global_hotkeys_tests.rs"]
mod tests;

//! System-wide recorder hotkeys: pause or resume, and stop, from any app.
//!
//! The keys are registered from Rust with `tauri-plugin-global-shortcut`
//! only while a recording runs (`register_for_recording` at start,
//! `unregister_for_recording` at stop and cancel; at app exit the OS frees
//! them with the process). The webview never calls the plugin, so no
//! capability entry exists for it. A press emits `studio-recorder-hotkey`
//! with `{ key: "pause" | "stop" }`; the recorder store in the webview
//! decides what that means in its phase (pause or resume, stop).
//!
//! Keys: Alt+Shift+P (pause and resume) and Alt+Shift+R (stop), Option+Shift
//! on macOS. The in-app keys (Ctrl+Shift+P and Ctrl+Shift+R) are taken by
//! common apps (command palette of VS Code, private window and hard reload
//! of browsers), which a system-wide grab would break while recording them.
//!
//! A key that another program holds is reported as not available; the
//! recording goes on and the recording bar says so.
//!
//! The capture toolbar's permanent `record` key (`capture_shortcuts.rs`,
//! Alt+Shift+R by default) stops a running recording too. While it is
//! registered, the stop key here is not registered a second time and the bar
//! shows the record key's label for stop. Both modules register under one
//! lock (`CaptureShortcutState::registration_lock`).

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcut, ShortcutState};

use super::{lock, StudioState};

pub const RECORDER_HOTKEY_EVENT: &str = "studio-recorder-hotkey";

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HotkeyKey {
    /// Pause while recording, resume while paused.
    Pause,
    Stop,
}

pub const ALL_KEYS: [HotkeyKey; 2] = [HotkeyKey::Pause, HotkeyKey::Stop];

impl HotkeyKey {
    fn index(self) -> usize {
        match self {
            HotkeyKey::Pause => 0,
            HotkeyKey::Stop => 1,
        }
    }
}

/// The shortcut in the plugin's syntax.
pub fn shortcut_text(key: HotkeyKey) -> &'static str {
    match key {
        HotkeyKey::Pause => "Alt+Shift+P",
        HotkeyKey::Stop => "Alt+Shift+R",
    }
}

/// The shortcut as the recording bar shows it.
pub fn shortcut_label(key: HotkeyKey, is_mac: bool) -> String {
    let text = shortcut_text(key);
    if is_mac {
        text.replacen("Alt", "Option", 1)
    } else {
        text.to_string()
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyAvailability {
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
}

#[derive(Serialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecorderHotkeyEvent {
    pub key: HotkeyKey,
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
pub type KeyLatch = PressLatch<2>;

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
    held: [bool; 2],
}

impl HotkeyRegistry {
    /// A recording begins: the keys to register (none when already active).
    pub fn begin(&mut self) -> Vec<HotkeyKey> {
        if self.active {
            return Vec::new();
        }
        self.active = true;
        self.held = [false, false];
        ALL_KEYS.to_vec()
    }

    /// The outcome of registering `key`.
    pub fn record(&mut self, key: HotkeyKey, registered: bool) {
        if self.active {
            self.held[key.index()] = registered;
        }
    }

    /// The recording ended: the keys to unregister.
    pub fn end(&mut self) -> Vec<HotkeyKey> {
        let held: Vec<HotkeyKey> = ALL_KEYS
            .iter()
            .copied()
            .filter(|key| self.held[key.index()])
            .collect();
        self.active = false;
        self.held = [false, false];
        held
    }

    pub fn is_active(&self) -> bool {
        self.active
    }

    /// True while a recording runs and `key` is registered for it.
    pub fn holds(&self, key: HotkeyKey) -> bool {
        self.active && self.held[key.index()]
    }

    pub fn report(&self, is_mac: bool) -> GlobalHotkeys {
        let availability = |key: HotkeyKey| HotkeyAvailability {
            label: shortcut_label(key, is_mac),
            available: self.active && self.held[key.index()],
        };
        GlobalHotkeys {
            pause: availability(HotkeyKey::Pause),
            stop: availability(HotkeyKey::Stop),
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

fn is_mac() -> bool {
    cfg!(target_os = "macos")
}

/// Registers the keys for a recording that is starting and returns what the
/// bar shows. Never fails: a key that cannot be registered is reported as
/// not available. The plugin waits for the main thread, so this blocks.
pub fn register_for_recording(app: &AppHandle) -> GlobalHotkeys {
    let Some(studio) = app.try_state::<StudioState>() else {
        return HotkeyRegistry::default().report(is_mac());
    };
    // One registration run at a time, also against the capture shortcuts.
    let _sync = studio.capture_shortcuts.registration_lock();
    let state = &studio.hotkeys;
    let keys = lock(&state.registry).begin();
    *lock(&state.latch) = KeyLatch::default();
    // The permanent record key of the capture toolbar stops the recording
    // itself, so the stop key is not registered a second time.
    let record_label = super::capture_shortcuts::record_binding_label(app);
    for key in keys {
        if key == HotkeyKey::Stop && record_label.is_some() {
            continue;
        }
        let registered = register_key(app, state, key);
        lock(&state.registry).record(key, registered);
    }
    let mut report = lock(&state.registry).report(is_mac());
    if let Some(label) = record_label {
        report.stop = HotkeyAvailability { label, available: true };
    }
    report
}

/// Registers one recording-time key; true on success. Blocks.
fn register_key(app: &AppHandle, state: &HotkeyState, key: HotkeyKey) -> bool {
    let Some(plugin) = app.try_state::<GlobalShortcut<Wry>>() else {
        return false;
    };
    let latch = state.latch.clone();
    plugin
        .on_shortcut(shortcut_text(key), move |app, _shortcut, event| {
            let pressed = event.state == ShortcutState::Pressed;
            if lock(&latch).on_event(key, pressed) {
                let _ = app.emit(RECORDER_HOTKEY_EVENT, RecorderHotkeyEvent { key });
            }
        })
        .is_ok()
}

/// Lets go of a running recording's stop key, so the capture shortcuts can
/// be registered again (the record binding may want the same keys). Called
/// by `capture_shortcuts::apply` under the registration lock. Blocks.
pub fn release_stop_key(app: &AppHandle) {
    let Some(studio) = app.try_state::<StudioState>() else {
        return;
    };
    let state = &studio.hotkeys;
    if !lock(&state.registry).holds(HotkeyKey::Stop) {
        return;
    }
    if let Some(plugin) = app.try_state::<GlobalShortcut<Wry>>() {
        let _ = plugin.unregister(shortcut_text(HotkeyKey::Stop));
    }
    lock(&state.registry).record(HotkeyKey::Stop, false);
}

/// Registers a running recording's stop key again when no permanent record
/// key took over. Called by `capture_shortcuts::apply` under the
/// registration lock, after the capture shortcuts. Blocks.
pub fn restore_stop_key(app: &AppHandle) {
    let Some(studio) = app.try_state::<StudioState>() else {
        return;
    };
    let state = &studio.hotkeys;
    let needed = {
        let registry = lock(&state.registry);
        registry.is_active() && !registry.holds(HotkeyKey::Stop)
    };
    if !needed || super::capture_shortcuts::record_binding_label(app).is_some() {
        return;
    }
    let registered = register_key(app, state, HotkeyKey::Stop);
    lock(&state.registry).record(HotkeyKey::Stop, registered);
}

/// Unregisters the keys of the recording that ended. Safe to call when none
/// are registered. Blocks like `register_for_recording`.
pub fn unregister_for_recording(app: &AppHandle) {
    let Some(studio) = app.try_state::<StudioState>() else {
        return;
    };
    let state = &studio.hotkeys;
    let keys = lock(&state.registry).end();
    *lock(&state.latch) = KeyLatch::default();
    if keys.is_empty() {
        return;
    }
    if let Some(plugin) = app.try_state::<GlobalShortcut<Wry>>() {
        for key in keys {
            let _ = plugin.unregister(shortcut_text(key));
        }
    }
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

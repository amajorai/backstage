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

/// One action per press: a key fires on press and not again until it has
/// been released (macOS and X11 repeat while a key is held).
#[derive(Default, Debug)]
pub struct KeyLatch {
    down: [bool; 2],
}

impl KeyLatch {
    /// Returns true when this event should act.
    pub fn on_event(&mut self, key: HotkeyKey, pressed: bool) -> bool {
        let slot = &mut self.down[key.index()];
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
    let state = &studio.hotkeys;
    let keys = lock(&state.registry).begin();
    *lock(&state.latch) = KeyLatch::default();
    let plugin = app.try_state::<GlobalShortcut<Wry>>();
    for key in keys {
        let registered = match plugin.as_ref() {
            Some(plugin) => {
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
            None => false,
        };
        lock(&state.registry).record(key, registered);
    }
    let report = lock(&state.registry).report(is_mac());
    report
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

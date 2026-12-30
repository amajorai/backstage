//! The capture shortcuts: one table with each key's name, what it does and
//! its default. The enum, the saved record and the report all come from it,
//! so a new key is one line here (and one in `capture-native.ts`).
//!
//! The order counts: when two keys ask for the same combination, the earlier
//! one gets it.

use serde::{Deserialize, Serialize};

macro_rules! capture_keys {
    ($($variant:ident, $field:ident, $title:literal, $default:literal;)+) => {
        #[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
        #[serde(rename_all = "camelCase")]
        pub enum CaptureShortcutKey {
            $($variant,)+
        }

        pub const ALL_CAPTURE_KEYS: [CaptureShortcutKey; KEY_COUNT] = [$(CaptureShortcutKey::$variant,)+];

        impl CaptureShortcutKey {
            /// What the key does, for error sentences and the tray menu.
            pub fn title(self) -> &'static str {
                match self {
                    $(CaptureShortcutKey::$variant => $title,)+
                }
            }
        }

        /// Plugin syntax ("Alt+Shift+S"); "" means unbound.
        #[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
        #[serde(rename_all = "camelCase", default)]
        pub struct CaptureShortcuts {
            $(pub $field: String,)+
        }

        impl Default for CaptureShortcuts {
            fn default() -> Self {
                Self { $($field: $default.to_string(),)+ }
            }
        }

        impl CaptureShortcuts {
            pub fn get(&self, key: CaptureShortcutKey) -> &str {
                match key {
                    $(CaptureShortcutKey::$variant => &self.$field,)+
                }
            }

            pub fn get_mut(&mut self, key: CaptureShortcutKey) -> &mut String {
                match key {
                    $(CaptureShortcutKey::$variant => &mut self.$field,)+
                }
            }
        }

        /// `Record<CaptureShortcutKey, ShortcutAvailability>` of the contract.
        #[derive(Serialize, Clone, Debug, PartialEq, Eq)]
        #[serde(rename_all = "camelCase")]
        pub struct CaptureAvailability {
            $(pub $field: ShortcutAvailability,)+
        }

        impl CaptureAvailability {
            pub fn from_list([$($field,)+]: [ShortcutAvailability; KEY_COUNT]) -> Self {
                Self { $($field,)+ }
            }
        }
    };
}

pub const KEY_COUNT: usize = 13;

capture_keys! {
    ScreenshotArea, screenshot_area, "Screenshot of an area", "Alt+Shift+S";
    ScreenshotDisplay, screenshot_display, "Screenshot of the display", "Alt+Shift+F";
    ToggleToolbar, toggle_toolbar, "Show or hide the toolbar", "Alt+Shift+T";
    Record, record, "Record", "Alt+Shift+R";
    RecordDisplay, record_display, "Record the display", "Alt+Shift+1";
    RecordArea, record_area, "Record an area", "Alt+Shift+2";
    RecordWindow, record_window, "Record a window", "Alt+Shift+3";
    RecordLastArea, record_last_area, "Record the last area again", "Alt+Shift+4";
    ScreenshotWindow, screenshot_window, "Screenshot of a window", "Alt+Shift+5";
    ScreenshotLastArea, screenshot_last_area, "Screenshot of the last area again", "Alt+Shift+6";
    PauseRecording, pause_recording, "Pause or resume the recording", "Alt+Shift+P";
    StopRecording, stop_recording, "Stop the recording", "Alt+Shift+R";
    CancelRecording, cancel_recording, "Delete the recording", "Alt+Shift+X";
}

impl CaptureShortcutKey {
    pub fn index(self) -> usize {
        self as usize
    }

    /// Held only while a recording runs (`global_hotkeys.rs`).
    pub fn recording_only(self) -> bool {
        matches!(
            self,
            CaptureShortcutKey::PauseRecording
                | CaptureShortcutKey::StopRecording
                | CaptureShortcutKey::CancelRecording
        )
    }

    /// Needs the list of open windows, which only Windows gives today.
    pub fn needs_windows(self) -> bool {
        matches!(self, CaptureShortcutKey::RecordWindow | CaptureShortcutKey::ScreenshotWindow)
    }
}

impl From<CaptureShortcutKey> for usize {
    fn from(key: CaptureShortcutKey) -> usize {
        key.index()
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutAvailability {
    pub label: String,
    pub available: bool,
    pub error: Option<String>,
}

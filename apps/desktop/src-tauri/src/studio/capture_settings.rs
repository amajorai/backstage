//! Capture toolbar settings: the four system-wide shortcuts, hide from
//! capture, copy, preview and the save folder. Kept under the key `capture`
//! of the settings only Rust reads (`private_settings`), so the page cannot
//! set the save folder without the folder picker.
//!
//! Every shortcut is checked with the global-shortcut plugin's own parser.
//! A string that does not parse, a duplicate, a bare letter that would eat
//! typing, or the recording-time pause key becomes an error in the report
//! (`ShortcutAvailability.error`), never a failed command.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::private_settings;
use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

use super::global_hotkeys::{shortcut_text, HotkeyKey};
use super::{capture_shortcuts, capture_windows, screenshot_files, StudioError, StudioResult};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum CaptureShortcutKey {
    ScreenshotArea,
    ScreenshotDisplay,
    ToggleToolbar,
    Record,
}

pub const ALL_CAPTURE_KEYS: [CaptureShortcutKey; 4] = [
    CaptureShortcutKey::ScreenshotArea,
    CaptureShortcutKey::ScreenshotDisplay,
    CaptureShortcutKey::ToggleToolbar,
    CaptureShortcutKey::Record,
];

impl CaptureShortcutKey {
    pub fn index(self) -> usize {
        match self {
            CaptureShortcutKey::ScreenshotArea => 0,
            CaptureShortcutKey::ScreenshotDisplay => 1,
            CaptureShortcutKey::ToggleToolbar => 2,
            CaptureShortcutKey::Record => 3,
        }
    }

    /// What the key does, for error sentences.
    fn title(self) -> &'static str {
        match self {
            CaptureShortcutKey::ScreenshotArea => "Screenshot of an area",
            CaptureShortcutKey::ScreenshotDisplay => "Screenshot of the display",
            CaptureShortcutKey::ToggleToolbar => "Show or hide the toolbar",
            CaptureShortcutKey::Record => "Record",
        }
    }
}

impl From<CaptureShortcutKey> for usize {
    fn from(key: CaptureShortcutKey) -> usize {
        key.index()
    }
}

/// Plugin syntax ("Alt+Shift+S"); "" means unbound.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct CaptureShortcuts {
    pub screenshot_area: String,
    pub screenshot_display: String,
    pub toggle_toolbar: String,
    pub record: String,
}

impl Default for CaptureShortcuts {
    fn default() -> Self {
        Self {
            screenshot_area: "Alt+Shift+S".to_string(),
            screenshot_display: "Alt+Shift+F".to_string(),
            toggle_toolbar: "Alt+Shift+T".to_string(),
            record: "Alt+Shift+R".to_string(),
        }
    }
}

impl CaptureShortcuts {
    pub fn get(&self, key: CaptureShortcutKey) -> &str {
        match key {
            CaptureShortcutKey::ScreenshotArea => &self.screenshot_area,
            CaptureShortcutKey::ScreenshotDisplay => &self.screenshot_display,
            CaptureShortcutKey::ToggleToolbar => &self.toggle_toolbar,
            CaptureShortcutKey::Record => &self.record,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct CaptureSettings {
    pub shortcuts_enabled: bool,
    pub shortcuts: CaptureShortcuts,
    pub hide_from_capture: bool,
    pub copy_to_clipboard: bool,
    pub show_preview: bool,
    pub save_folder: Option<String>,
}

impl Default for CaptureSettings {
    fn default() -> Self {
        Self {
            shortcuts_enabled: true,
            shortcuts: CaptureShortcuts::default(),
            hide_from_capture: true,
            copy_to_clipboard: true,
            show_preview: true,
            save_folder: None,
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutAvailability {
    pub label: String,
    pub available: bool,
    pub error: Option<String>,
}

/// `Record<CaptureShortcutKey, ShortcutAvailability>` of the contract.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CaptureAvailability {
    pub screenshot_area: ShortcutAvailability,
    pub screenshot_display: ShortcutAvailability,
    pub toggle_toolbar: ShortcutAvailability,
    pub record: ShortcutAvailability,
}

impl CaptureAvailability {
    pub fn from_list([screenshot_area, screenshot_display, toggle_toolbar, record]: [ShortcutAvailability; 4]) -> Self {
        Self { screenshot_area, screenshot_display, toggle_toolbar, record }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSettingsReport {
    pub settings: CaptureSettings,
    pub defaults: CaptureSettings,
    pub availability: CaptureAvailability,
    pub default_folder: String,
}

// ---------------------------------------------------------------------------
// Pure checks (tested in `capture_settings_tests.rs`)
// ---------------------------------------------------------------------------

/// Trims the shortcut strings and drops a save folder that is not a full
/// path. Used on load and on set.
pub fn normalize(mut settings: CaptureSettings) -> CaptureSettings {
    for text in [
        &mut settings.shortcuts.screenshot_area,
        &mut settings.shortcuts.screenshot_display,
        &mut settings.shortcuts.toggle_toolbar,
        &mut settings.shortcuts.record,
    ] {
        *text = text.trim().chars().take(64).collect();
    }
    settings.save_folder = settings
        .save_folder
        .filter(|folder| screenshot_files::checked_folder_setting(folder).is_ok());
    settings
}

/// A shortcut as people read it: "Alt+Shift+S", "Option+Shift+S" on macOS.
pub fn label_for(text: &str, is_mac: bool) -> String {
    let parts: Vec<String> = text
        .split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(|part| match part.to_ascii_uppercase().as_str() {
            "ALT" | "OPTION" => if is_mac { "Option" } else { "Alt" }.to_string(),
            "CONTROL" | "CTRL" => if is_mac { "Control" } else { "Ctrl" }.to_string(),
            "SHIFT" => "Shift".to_string(),
            "COMMAND" | "CMD" | "SUPER" | "META" => {
                if is_mac {
                    "Cmd"
                } else if cfg!(target_os = "windows") {
                    "Win"
                } else {
                    "Super"
                }
            }
            .to_string(),
            "COMMANDORCONTROL" | "COMMANDORCTRL" | "CMDORCTRL" | "CMDORCONTROL" => {
                if is_mac { "Cmd" } else { "Ctrl" }.to_string()
            }
            upper => {
                let key = upper.strip_prefix("KEY").filter(|rest| rest.len() == 1);
                let digit = upper.strip_prefix("DIGIT").filter(|rest| rest.len() == 1);
                match key.or(digit) {
                    Some(short) => short.to_string(),
                    None => part.to_string(),
                }
            }
        })
        .collect();
    parts.join("+")
}

fn is_function_key(code: Code) -> bool {
    matches!(
        code,
        Code::F1 | Code::F2 | Code::F3 | Code::F4 | Code::F5 | Code::F6 | Code::F7 | Code::F8
            | Code::F9 | Code::F10 | Code::F11 | Code::F12 | Code::F13 | Code::F14 | Code::F15
            | Code::F16 | Code::F17 | Code::F18 | Code::F19 | Code::F20 | Code::F21 | Code::F22
            | Code::F23 | Code::F24 | Code::PrintScreen
    )
}

/// What to register for each key: `Ok(Some)` a shortcut, `Ok(None)` nothing
/// (unbound or shortcuts off), `Err` the sentence the settings row shows.
pub fn plan(settings: &CaptureSettings) -> [Result<Option<Shortcut>, String>; 4] {
    let pause_text = shortcut_text(HotkeyKey::Pause);
    let pause: Option<Shortcut> = pause_text.parse().ok();
    let mut taken: Vec<(u32, CaptureShortcutKey)> = Vec::new();
    ALL_CAPTURE_KEYS.map(|key| {
        let text = settings.shortcuts.get(key).trim();
        if !settings.shortcuts_enabled || text.is_empty() {
            return Ok(None);
        }
        let shortcut: Shortcut = text
            .parse()
            .map_err(|_| format!("\"{text}\" is not a shortcut. Use a form like Alt+Shift+S."))?;
        let strong = Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER;
        if !shortcut.mods.intersects(strong) && !is_function_key(shortcut.key) {
            return Err("Add Ctrl, Alt or Cmd, so the shortcut does not take a key you type with.".to_string());
        }
        if pause.map(|p| p.id() == shortcut.id()).unwrap_or(false) {
            return Err(format!(
                "{} pauses a recording. Pick another shortcut.",
                label_for(pause_text, cfg!(target_os = "macos"))
            ));
        }
        if let Some((_, first)) = taken.iter().find(|(id, _)| *id == shortcut.id()) {
            return Err(format!("Already used for \"{}\".", first.title()));
        }
        taken.push((shortcut.id(), key));
        Ok(Some(shortcut))
    })
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/// The saved settings, or the defaults when none are saved or they are
/// unreadable. Fields missing from an older save take their defaults.
pub fn load(app: &AppHandle) -> CaptureSettings {
    let saved = super::app_data_dir(app)
        .ok()
        .and_then(|dir| private_settings::get(&dir, private_settings::CAPTURE_KEY))
        .and_then(|value| serde_json::from_value::<CaptureSettings>(value).ok())
        .unwrap_or_default();
    normalize(saved)
}

fn save(app: &AppHandle, settings: &CaptureSettings) -> StudioResult<()> {
    let value = serde_json::to_value(settings).map_err(|e| StudioError::new(e.to_string()))?;
    let dir = super::app_data_dir(app)?;
    private_settings::update(&dir, |values| {
        values.insert(private_settings::CAPTURE_KEY.to_string(), value);
    })
    .map_err(|e| StudioError::new(format!("Cannot save the settings: {e}")))
}

/// The capture settings an older version saved in `settings.json`, held to
/// the checks a new save gets: normalized, and without a save folder that is
/// not a full path or is in a folder the window is denied. `None` when the
/// value is not capture settings at all.
pub(crate) fn migrated(app: &AppHandle, value: serde_json::Value) -> Option<serde_json::Value> {
    let mut settings = normalize(serde_json::from_value::<CaptureSettings>(value).ok()?);
    let folder_ok = settings.save_folder.as_deref().is_none_or(|folder| {
        screenshot_files::checked_folder_setting(folder)
            .and_then(|path| screenshot_files::refuse_protected_folder(app, &path))
            .is_ok()
    });
    if !folder_ok {
        settings.save_folder = None;
    }
    serde_json::to_value(settings).ok()
}

/// Whether the user picked `folder` in a folder dialog this run (the dialog
/// adds it to the fs plugin's runtime scope, which starts empty), or it is
/// inside the app's own folders. A folder the page only typed is neither.
fn chosen_by_user(app: &AppHandle, folder: &std::path::Path) -> bool {
    use tauri_plugin_fs::FsExt;
    app.try_fs_scope().is_some_and(|scope| scope.is_allowed(folder))
        || super::app_folders::is_inside_app_folders(app, folder)
}

fn report(app: &AppHandle, settings: CaptureSettings, availability: [ShortcutAvailability; 4]) -> StudioResult<CaptureSettingsReport> {
    Ok(CaptureSettingsReport {
        settings,
        defaults: CaptureSettings::default(),
        availability: CaptureAvailability::from_list(availability),
        default_folder: screenshot_files::default_folder(app)?.to_string_lossy().into_owned(),
    })
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_capture_settings_get(app: AppHandle) -> StudioResult<CaptureSettingsReport> {
    let settings = load(&app);
    let availability = capture_shortcuts::current_availability(&app, &settings);
    report(&app, settings, availability)
}

#[tauri::command]
pub async fn studio_capture_settings_set(app: AppHandle, settings: CaptureSettings) -> StudioResult<CaptureSettingsReport> {
    if let Some(folder) = settings.save_folder.as_deref() {
        let path = screenshot_files::checked_folder_setting(folder)?;
        let unchanged = load(&app).save_folder.as_deref() == Some(folder);
        if !unchanged && !chosen_by_user(&app, &path) {
            return Err(StudioError::new("Choose the screenshot folder with the folder picker."));
        }
        screenshot_files::refuse_protected_folder(&app, &path)?;
    }
    let settings = normalize(settings);
    save(&app, &settings)?;
    capture_windows::set_hide_from_capture(&app, settings.hide_from_capture);
    let handle = app.clone();
    let for_thread = settings.clone();
    // The plugin waits for the main thread, so registration runs off it.
    let availability = tauri::async_runtime::spawn_blocking(move || capture_shortcuts::apply(&handle, &for_thread))
        .await
        .map_err(|e| StudioError::new(format!("Cannot register the shortcuts: {e}")))?;
    report(&app, settings, availability)
}

#[cfg(test)]
#[path = "capture_settings_tests.rs"]
mod tests;

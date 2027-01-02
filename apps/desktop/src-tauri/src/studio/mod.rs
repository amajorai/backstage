//! Native side of the studio: ffmpeg management, screen recording, cursor
//! telemetry, media tools and the export pipe.
//!
//! The contract with the webview is `apps/desktop/src/studio/lib/native.ts`.
//! Every command and event name and every payload shape in this folder
//! follows that file (serde `rename_all = "camelCase"`).
//!
//! Commands (all registered in `lib.rs` `generate_handler!`):
//! - `ffmpeg::studio_ffmpeg_status`, `studio_ffmpeg_install`, `studio_ffmpeg_choose_custom`
//! - `capture::studio_capture_capabilities`, `studio_list_displays`, `studio_list_windows`,
//!   `studio_open_capture_permission_settings`
//! - `recorder::studio_start_recording`, `studio_pause_recording`, `studio_resume_recording`,
//!   `studio_stop_recording`, `studio_cancel_recording`, `studio_recording_status`,
//!   `studio_recover_recordings`
//! - `media::studio_probe_media`, `studio_finalize_webview_track`, `studio_audio_peaks`
//! - `media_import::studio_import_video`, `studio_import_stills`
//! - `chunks::studio_chunk_open`, `studio_chunk_append`, `studio_chunk_close`
//! - `export::studio_export_start`, `studio_export_write`, `studio_export_finish`,
//!   `studio_export_cancel`, `studio_reveal_export`
//! - `background_image::studio_adopt_background_image`
//! - `reference::studio_reference_measure`, `studio_reference_cancel`,
//!   `studio_reference_keep_frames`, `studio_reference_remove` (contract in
//!   `apps/desktop/src/studio/lib/native-reference.ts`)
//!
//! Capture toolbar, screenshots and capture shortcuts (contract in
//! `apps/desktop/src/studio/lib/capture-native.ts`):
//! - `screenshot::studio_screenshot_begin`, `studio_overlay_ready`, `studio_overlay_display`,
//!   `studio_screenshot_commit`, `studio_screenshot_cancel`, `studio_screenshot_display`, `studio_screenshot_delete`,
//!   `studio_screenshot_reveal`, `studio_screenshot_copy`
//! - `capture_windows::studio_overlay_set_passthrough`, `studio_overlay_hide`,
//!   `studio_hud_show`, `studio_hud_hide`
//! - `capture_settings::studio_capture_settings_get`, `studio_capture_settings_set`,
//!   `studio_capture_shortcuts_pause`
//! - `capture_displays::studio_capture_display_previews`, `studio_capture_display_get`,
//!   `studio_capture_display_set`, `studio_capture_area_remember`
//! - `background::studio_close_quits`, `studio_quit_hold`, `studio_quit` (the app without its
//!   window, with `tray.rs`)
//!
//! Events: `studio-ffmpeg-progress`, `studio-recording-status`, `studio-export-progress`,
//! `studio-reference-progress`, `studio-recorder-hotkey` (`global_hotkeys.rs`),
//! `studio-system-audio-lost` (`system_audio.rs`),
//! `capture-overlay-session` and `capture-screenshot-taken` (`screenshot.rs`),
//! `capture-hud-visibility` (`capture_windows.rs`), `studio-capture-shortcut`
//! (`capture_shortcuts.rs`), `capture-display-choice` (`capture_displays.rs`).
//!
//! The `bscap` custom protocol (`lib.rs`, `capture_protocol.rs`) serves the
//! frozen frame of the current overlay session from memory.
//!
//! None of these commands is reachable from the HTTP MCP bridge
//! (`http_bridge/`). The bridge only forwards tool calls to the webview.

pub(crate) mod app_folders;
pub mod background;
pub mod background_image;
pub mod capture;
pub mod capture_displays;
pub mod capture_image;
pub mod capture_keys;
pub mod capture_protocol;
pub mod capture_settings;
pub mod capture_shortcuts;
pub mod capture_windows;
pub mod chunks;
pub mod clipboard;
pub mod cursor_tracker;
pub mod export;
pub mod ffmpeg;
pub(crate) mod file_manager;
pub mod global_hotkeys;
pub mod media;
pub mod media_import;
pub mod recorder;
pub mod reference;
pub mod screen_grab;
pub mod screenshot;
pub mod screenshot_files;
pub(crate) mod screenshot_pipeline;
pub(crate) mod settings_migration;
mod shortcut_layout;
pub mod system_audio;
pub(crate) mod tray;

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Instant;

use tauri::{AppHandle, Manager};

// ---------------------------------------------------------------------------
// Error type
// ---------------------------------------------------------------------------

/// Error of every studio command. It serializes to a plain string, so the
/// webview gets a sentence it can show to the user as it is.
#[derive(Debug, Clone)]
pub struct StudioError(pub String);

impl StudioError {
    pub fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

impl std::fmt::Display for StudioError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for StudioError {}

impl serde::Serialize for StudioError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.0)
    }
}

impl From<std::io::Error> for StudioError {
    fn from(error: std::io::Error) -> Self {
        Self(error.to_string())
    }
}

impl From<tauri::Error> for StudioError {
    fn from(error: tauri::Error) -> Self {
        Self(error.to_string())
    }
}

impl From<String> for StudioError {
    fn from(message: String) -> Self {
        Self(message)
    }
}

impl From<&str> for StudioError {
    fn from(message: &str) -> Self {
        Self(message.to_string())
    }
}

pub type StudioResult<T> = Result<T, StudioError>;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/// Everything the studio keeps in memory. One instance, managed by Tauri
/// (`app.manage(studio::StudioState::new())` in `lib.rs`).
pub struct StudioState {
    pub ffmpeg: ffmpeg::FfmpegState,
    pub encoders: capture::EncoderCache,
    pub recorder: recorder::RecorderState,
    pub chunks: chunks::ChunkState,
    pub exports: export::ExportState,
    pub hotkeys: global_hotkeys::HotkeyState,
    pub screenshots: screenshot::ScreenshotState,
    pub capture_windows: capture_windows::CaptureWindowState,
    pub capture_shortcuts: capture_shortcuts::CaptureShortcutState,
    pub references: reference::ReferenceState,
}

impl StudioState {
    pub fn new() -> Self {
        Self {
            ffmpeg: ffmpeg::FfmpegState::new(),
            encoders: capture::EncoderCache::new(),
            recorder: recorder::RecorderState::new(),
            chunks: chunks::ChunkState::new(),
            exports: export::ExportState::new(),
            hotkeys: global_hotkeys::HotkeyState::new(),
            screenshots: screenshot::ScreenshotState::new(),
            capture_windows: capture_windows::CaptureWindowState::new(),
            capture_shortcuts: capture_shortcuts::CaptureShortcutState::new(),
            references: reference::ReferenceState::new(),
        }
    }
}

impl Default for StudioState {
    fn default() -> Self {
        Self::new()
    }
}

/// Called from the app exit hook in `lib.rs`. Ends a running recording
/// (ffmpeg gets `q`, then a kill after a short wait) and kills export and
/// reference jobs, so no ffmpeg process outlives the app.
pub fn shutdown_blocking(app: &AppHandle) {
    let Some(state) = app.try_state::<StudioState>() else {
        return;
    };
    let recorder = state.recorder.shared();
    let exports = state.exports.shared();
    let references = state.references.shared();
    tauri::async_runtime::block_on(async move {
        recorder::shutdown(recorder).await;
        export::shutdown(exports).await;
        reference::shutdown(references).await;
    });
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/// Locks a std mutex and keeps going when another thread panicked while it
/// held the lock. The guarded data are plain values, so they stay usable.
pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Milliseconds since `started`, to a tenth.
pub(crate) fn elapsed_ms(started: Instant) -> f64 {
    (started.elapsed().as_secs_f64() * 10_000.0).round() / 10.0
}

/// One timing line of the capture toolbar: `[capture] <step> <ms> ms`.
pub(crate) fn capture_log(step: &str, ms: f64) {
    eprintln!("[capture] {step} {ms:.1} ms");
}

pub(crate) fn now_epoch_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// Random version 4 UUID in the usual 8-4-4-4-12 text form.
pub(crate) fn uuid_v4() -> String {
    let mut bytes: [u8; 16] = rand::random();
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: Vec<String> = bytes.iter().map(|b| format!("{b:02x}")).collect();
    format!(
        "{}-{}-{}-{}-{}",
        hex[0..4].concat(),
        hex[4..6].concat(),
        hex[6..8].concat(),
        hex[8..10].concat(),
        hex[10..16].concat()
    )
}

/// The managed `StudioState`, or an error before setup has put it in place.
pub(crate) fn studio_state(app: &AppHandle) -> StudioResult<tauri::State<'_, StudioState>> {
    app.try_state::<StudioState>()
        .ok_or_else(|| StudioError::new("The studio is not ready."))
}

pub(crate) fn app_data_dir(app: &AppHandle) -> StudioResult<PathBuf> {
    app.path()
        .app_data_dir()
        .map_err(|e| StudioError::new(format!("Cannot find the app data folder: {e}")))
}

/// `<app_data>/recordings/`, created when missing.
pub(crate) fn recordings_root(app: &AppHandle) -> StudioResult<PathBuf> {
    let root = app_data_dir(app)?.join("recordings");
    std::fs::create_dir_all(&root)
        .map_err(|e| StudioError::new(format!("Cannot create the recordings folder: {e}")))?;
    Ok(root)
}

/// Creates a new project folder `<app_data>/recordings/<uuid>/` and returns
/// its id and path.
pub(crate) fn create_project_dir(app: &AppHandle) -> StudioResult<(String, PathBuf)> {
    let root = recordings_root(app)?;
    let id = uuid_v4();
    let dir = root.join(&id);
    std::fs::create_dir(&dir)
        .map_err(|e| StudioError::new(format!("Cannot create the project folder: {e}")))?;
    Ok((id, dir))
}

/// Checks a project folder path that came from the webview. A project folder
/// is always a direct child of `<app_data>/recordings/`. The returned path is
/// built from our own root and the validated folder name, never from the
/// text the webview sent.
pub(crate) fn project_dir_from_webview(app: &AppHandle, project_dir: &str) -> StudioResult<PathBuf> {
    let refused = || StudioError::new("That is not a recording project folder.");
    if project_dir.is_empty() || project_dir.contains('\0') {
        return Err(refused());
    }
    let given = Path::new(project_dir);
    let name = given
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(refused)?;
    let name_ok = !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !name_ok {
        return Err(refused());
    }
    let root = recordings_root(app)?;
    let dir = root.join(name);
    // The folder must be a real directory (not a link) and the path the
    // webview sent must point at this same folder.
    let meta = std::fs::symlink_metadata(&dir).map_err(|_| refused())?;
    if !meta.file_type().is_dir() {
        return Err(refused());
    }
    let canonical_given = std::fs::canonicalize(given).map_err(|_| refused())?;
    let canonical_dir = std::fs::canonicalize(&dir).map_err(|_| refused())?;
    let canonical_root = std::fs::canonicalize(&root).map_err(|_| refused())?;
    if canonical_given != canonical_dir || canonical_dir.parent() != Some(canonical_root.as_path()) {
        return Err(refused());
    }
    Ok(dir)
}

/// A plain file name: no separators, no `..`, no drive or stream colon, no
/// control characters. Returns the name unchanged.
pub(crate) fn validate_file_name(name: &str) -> StudioResult<&str> {
    let bad = name.is_empty()
        || name.len() > 128
        || name == "."
        || name == ".."
        || name.contains("..")
        || name.ends_with('.')
        || name.ends_with(' ')
        || name
            .chars()
            .any(|c| c == '/' || c == '\\' || c == ':' || c == '\0' || c.is_control());
    if bad {
        return Err(StudioError::new(format!(
            "\"{name}\" is not a plain file name."
        )));
    }
    Ok(name)
}

/// An absolute path to an existing regular file, for paths the webview passes
/// to media tools. An absolute path can never be read by ffmpeg as an option
/// (it does not start with `-`) or as a protocol such as `concat:`.
pub(crate) fn require_absolute_file(path: &str) -> StudioResult<PathBuf> {
    if path.is_empty() || path.contains('\0') {
        return Err(StudioError::new("The file path is empty or not valid."));
    }
    let candidate = PathBuf::from(path);
    if !candidate.is_absolute() {
        return Err(StudioError::new(format!(
            "The file path must be absolute, got \"{path}\"."
        )));
    }
    let meta = std::fs::metadata(&candidate)
        .map_err(|_| StudioError::new(format!("The file \"{path}\" does not exist.")))?;
    if !meta.is_file() {
        return Err(StudioError::new(format!("\"{path}\" is not a file.")));
    }
    Ok(candidate)
}

/// `require_absolute_file` for a file Rust reads on the window's behalf: also
/// refused when the window's fs deny covers it, as typed or canonicalized
/// (`protected_paths::denied_to_window`), so a media tool cannot copy or
/// transcode a file out of a secret folder into a folder the page reads.
pub(crate) fn require_readable_file(app: &AppHandle, path: &str) -> StudioResult<PathBuf> {
    let file = require_absolute_file(path)?;
    crate::protected_paths::refuse_denied_path(app, &file, "Backstage does not read files in that folder.")?;
    Ok(file)
}

/// The bytes of a raw IPC call (`invoke(cmd, Uint8Array, { headers })`).
/// Tauri delivers them as a raw body where the IPC custom protocol works and
/// as a JSON array of numbers where it falls back to `postMessage`.
pub(crate) fn body_bytes(request: &tauri::ipc::Request<'_>) -> StudioResult<Vec<u8>> {
    let body = request.body();
    if let tauri::ipc::InvokeBody::Raw(bytes) = body {
        return Ok(bytes.clone());
    }
    if let tauri::ipc::InvokeBody::Json(value) = body {
        if let Some(items) = value.as_array() {
            let mut bytes = Vec::with_capacity(items.len());
            for item in items {
                let byte = item
                    .as_u64()
                    .and_then(|n| u8::try_from(n).ok())
                    .ok_or_else(|| StudioError::new("The data sent is not a byte array."))?;
                bytes.push(byte);
            }
            return Ok(bytes);
        }
    }
    Err(StudioError::new("The data sent is not a byte array."))
}

/// One header of a raw IPC call, e.g. `x-job-id`.
pub(crate) fn header_value(request: &tauri::ipc::Request<'_>, name: &str) -> StudioResult<String> {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| StudioError::new(format!("The request has no {name} header.")))
}

/// The last lines of an ffmpeg stderr capture, for error messages.
pub(crate) fn last_lines(text: &str, count: usize) -> String {
    let mut lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .rev()
        .take(count)
        .collect();
    lines.reverse();
    lines.join("\n")
}
#[cfg(test)] #[path = "mod_tests.rs"] mod tests;

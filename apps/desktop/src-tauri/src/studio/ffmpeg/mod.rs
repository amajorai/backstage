//! ffmpeg: where the binary comes from, how it is checked, how it is started.
//!
//! Two sources and no other:
//! - "managed": `<app_data>/bin/ffmpeg/<version>/ffmpeg(.exe)` and
//!   `ffprobe(.exe)`, downloaded by `studio_ffmpeg_install` from the pinned
//!   URLs and checked against the pinned SHA-256 before they are unpacked or
//!   made executable.
//! - "custom": the program the user picked in the Rust file dialog of
//!   `studio_ffmpeg_choose_custom`, kept in the settings only Rust reads
//!   (`private_settings`).
//!
//! A system ffmpeg on PATH is never looked up or run. ffprobe is only ever
//! run from the managed folder; with a custom ffmpeg and no managed install,
//! media is probed by reading `ffmpeg -i` output (see `media.rs`).
//!
//! Where things are: `pins.rs` the pinned downloads, `install.rs` download,
//! verify and unpack, `binary.rs` which ffmpeg is used and its status,
//! `process.rs` how a command is built and its output read, `job.rs` the
//! Windows job that ends children with the app. The commands are here.

mod binary;
mod install;
mod job;
mod pins;
mod process;

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, State};

use super::{app_data_dir, lock, StudioError, StudioResult, StudioState};
use crate::private_settings;

use binary::{check_custom, current_status, file_sha256_blocking};
use install::install_assets;
use pins::{current_pin, managed_dir};

pub use binary::{BinarySource, FfmpegState, FfmpegStatus, ReadyBinary};
pub(crate) use binary::{parse_major_minor, require_ready};
pub(crate) use job::adopt_child;
pub use pins::{FfmpegPin, PinnedAsset, FFMPEG_PIN_VERSION};
pub(crate) use process::{
    drain_stderr, ffmpeg_command, ffprobe_command, read_lines_lossy, run_to_end, ProgressParser,
    StderrTail, StdinMode,
};

pub const FFMPEG_PROGRESS_EVENT: &str = "studio-ffmpeg-progress";

/// Largest download that is accepted, whatever the pin table says.
const MAX_DOWNLOAD_BYTES: u64 = 300 * 1024 * 1024;

#[cfg(target_os = "windows")]
const FFMPEG_NAME: &str = "ffmpeg.exe";
#[cfg(not(target_os = "windows"))]
const FFMPEG_NAME: &str = "ffmpeg";

#[cfg(target_os = "windows")]
const FFPROBE_NAME: &str = "ffprobe.exe";
#[cfg(not(target_os = "windows"))]
const FFPROBE_NAME: &str = "ffprobe";

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[tauri::command]
pub async fn studio_ffmpeg_status(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<FfmpegStatus> {
    Ok(current_status(&app, &state.ffmpeg).await)
}

/// Resets the "downloading" flag on every way out of the install command.
struct DownloadFlag<'a>(&'a AtomicBool);

impl Drop for DownloadFlag<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn studio_ffmpeg_install(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<FfmpegStatus> {
    let ffmpeg = &state.ffmpeg;
    let pin = match current_pin() {
        Ok(pin) => pin,
        Err(reason) => {
            return Ok(FfmpegStatus {
                state: "unsupported",
                version: None,
                path: None,
                source: None,
                message: Some(reason),
            });
        }
    };
    let dir = managed_dir(&app)?;
    if ffmpeg
        .downloading
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(StudioError::new("ffmpeg is already being downloaded."));
    }
    let flag = DownloadFlag(&ffmpeg.downloading);
    *lock(&ffmpeg.last_error) = None;
    let result = install_assets(&app, pin, &dir).await;
    if let Err(error) = &result {
        *lock(&ffmpeg.last_error) = Some(error.0.clone());
    }
    result?;
    *lock(&ffmpeg.cache) = None;
    drop(flag);
    let status = current_status(&app, ffmpeg).await;
    if status.state != "ready" {
        return Err(StudioError::new(status.message.unwrap_or_else(|| {
            "ffmpeg was downloaded but could not be started.".to_string()
        })));
    }
    Ok(status)
}

/// Lets the user pick an ffmpeg program they already have, in a file dialog
/// Rust opens, so the page never names the program Rust runs. `None` when
/// the user closed the dialog.
///
/// The dialog is the Rust one: unlike the dialog command, it does not add
/// the file to the window's fs scope.
#[tauri::command]
pub async fn studio_ffmpeg_choose_custom(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<Option<FfmpegStatus>> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = app.dialog().file().set_title("Choose your ffmpeg program");
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_file())
        .await
        .map_err(|e| StudioError::new(format!("The file dialog could not open: {e}")))?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let candidate = picked
        .into_path()
        .map_err(|_| StudioError::new("That file is not on this computer."))?;
    let ffmpeg = &state.ffmpeg;
    // The file is checked and run once BEFORE the setting is written, so a
    // path that is not ffmpeg never reaches the settings.
    // The hash is taken first, so the file that is checked and run is the
    // one whose fingerprint is saved, or the next check refuses it.
    let unusable = |reason: String| {
        StudioError::new(format!("\"{}\" cannot be used as ffmpeg: {reason}.", candidate.display()))
    };
    let sha256 = file_sha256_blocking(&candidate).await.map_err(unusable)?;
    check_custom(&app, ffmpeg, &candidate, Some(&sha256)).await.map_err(unusable)?;
    let text = candidate.to_string_lossy().into_owned();
    private_settings::update(&app_data_dir(&app)?, |values| {
        values.insert(private_settings::FFMPEG_PATH_KEY.to_string(), serde_json::Value::String(text));
        values.insert(private_settings::FFMPEG_SHA256_KEY.to_string(), serde_json::Value::String(sha256));
    })
    .map_err(|e| StudioError::new(format!("Cannot save the settings: {e}")))?;
    Ok(Some(current_status(&app, ffmpeg).await))
}
#[cfg(test)]
#[path = "mod_tests.rs"]
mod tests;

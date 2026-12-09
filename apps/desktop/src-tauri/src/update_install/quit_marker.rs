//! The quit marker. A quiet NSIS update always starts the app again (`/R`),
//! also when the user had quit and the update ran on the way out. The
//! frontend writes `update-quit.json` just before that install; the next
//! start finds it and exits before any window exists, so the user's quit
//! stays a quit. Windows only: no other platform starts the app again.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MARKER_FILE: &str = "update-quit.json";
/// Older than this, the marker is from an install that never relaunched.
const MAX_AGE_MS: u64 = 10 * 60 * 1000;

#[derive(Debug, Serialize, Deserialize)]
struct Marker {
    version: String,
    /// Milliseconds since the Unix epoch.
    at: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

/// Whether this start is the installer's relaunch after a quit: the marker
/// names the running version and is younger than 10 minutes. Anything else
/// (a parse error, another version, an old or future time) starts normally.
pub fn should_exit(marker_text: &str, running_version: &str, now_ms: u64) -> bool {
    let Ok(marker) = serde_json::from_str::<Marker>(marker_text) else {
        return false;
    };
    marker.version == running_version
        && marker.at <= now_ms
        && now_ms - marker.at < MAX_AGE_MS
}

/// The marker path in the app data folder (`%APPDATA%\<identifier>`), the
/// same folder `app_data_dir()` gives once the app runs.
fn marker_path(identifier: &str) -> Option<PathBuf> {
    let base = std::env::var_os("APPDATA")?;
    Some(Path::new(&base).join(identifier).join(MARKER_FILE))
}

/// Called first thing in `run()`, before the Tauri builder. The marker is
/// always deleted, so it can stop at most one start.
pub fn exit_if_user_quit<R: tauri::Runtime>(context: &tauri::Context<R>) {
    if !cfg!(target_os = "windows") {
        return;
    }
    let Some(path) = marker_path(&context.config().identifier) else {
        return;
    };
    let Ok(text) = std::fs::read_to_string(&path) else {
        return;
    };
    let _ = std::fs::remove_file(&path);
    let running = context.package_info().version.to_string();
    if should_exit(&text, &running, now_ms()) {
        eprintln!("[updater] updated to {running} after a quit; not opening a window");
        std::process::exit(0);
    }
}

/// Written by the frontend right before a quiet install on quit. A no-op
/// off Windows, where nothing starts the app after an install.
#[tauri::command]
pub fn mark_update_quit(app: tauri::AppHandle, version: String) -> Result<(), String> {
    if !cfg!(target_os = "windows") {
        return Ok(());
    }
    use tauri::Manager;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let marker = Marker { version, at: now_ms() };
    let text = serde_json::to_string(&marker).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(MARKER_FILE), text).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: u64 = 1_800_000_000_000;

    fn marker(version: &str, at: u64) -> String {
        format!(r#"{{"version":"{version}","at":{at}}}"#)
    }

    #[test]
    fn a_fresh_marker_for_this_version_exits() {
        assert!(should_exit(&marker("2.0.9", NOW - 30_000), "2.0.9", NOW));
        assert!(should_exit(&marker("2.0.9", NOW), "2.0.9", NOW));
    }

    #[test]
    fn another_version_starts_normally() {
        assert!(!should_exit(&marker("2.0.8", NOW - 1_000), "2.0.9", NOW));
    }

    #[test]
    fn an_old_or_future_marker_starts_normally() {
        assert!(!should_exit(&marker("2.0.9", NOW - MAX_AGE_MS), "2.0.9", NOW));
        assert!(!should_exit(&marker("2.0.9", NOW - MAX_AGE_MS - 1), "2.0.9", NOW));
        assert!(!should_exit(&marker("2.0.9", NOW + 1), "2.0.9", NOW));
    }

    #[test]
    fn a_broken_marker_starts_normally() {
        for text in ["", "{", "null", r#"{"version":"2.0.9"}"#, r#"{"version":2,"at":1}"#] {
            assert!(!should_exit(text, "2.0.9", NOW), "{text}");
        }
    }

    #[test]
    fn the_marker_round_trips() {
        let text = serde_json::to_string(&Marker { version: "2.0.9".into(), at: NOW }).unwrap();
        assert!(should_exit(&text, "2.0.9", NOW + 5_000));
    }
}

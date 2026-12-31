//! Silent updates: what kind of install this is, the updater plugin's config
//! for it, the rehearsal endpoint hook, the quit marker (`quit_marker`) and the
//! restart on a Mac (`mac_restart`).
//! `lib.rs` only calls in here.
//!
//! The minisign check and the pubkey are not touched: the plugin verifies
//! every download against the key in tauri.conf.json, whatever the endpoint.

#[cfg(any(target_os = "macos", test))]
pub mod mac_restart;
pub mod quit_marker;

pub use quit_marker::exit_if_user_quit;

use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::Manager;

/// Test hook for update rehearsals: one endpoint URL instead of the default.
pub const ENDPOINT_ENV: &str = "BACKSTAGE_UPDATE_ENDPOINT";
/// The only place the override may point to: the update list of one stable
/// release of ours, `<prefix><major>.<minor>.<patch>/latest.json`. Not a
/// beta, not the "latest" alias, not any other file.
const ENDPOINT_PREFIX: &str = "https://github.com/amajorai/backstage/releases/download/v";
const ENDPOINT_FILE: &str = "/latest.json";
/// How long a close of the main window may stay held (see `guard_close`).
const CLOSE_FALLBACK: Duration = Duration::from_secs(30);
/// The same while an install writes the new app: on a slow disk that takes
/// minutes, and an app that ends halfway leaves a file that no longer starts.
const INSTALL_CLOSE_FALLBACK: Duration = Duration::from_secs(15 * 60);
/// Whether an install writes the new app right now (`set_update_installing`).
static INSTALLING: AtomicBool = AtomicBool::new(false);
/// How often a held close was called off (`call_off_close`).
static CALLED_OFF: AtomicUsize = AtomicUsize::new(0);

/// How this copy of Backstage was installed, as far as an update cares.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallKind {
    /// Windows NSIS setup for the current user, in a folder the user can
    /// write: the quiet installer runs with no window and no UAC.
    NsisCurrentUser,
    /// Windows NSIS setup in a folder that needs elevation.
    NsisElevated,
    /// macOS app bundle; `writable` is whether its folder is writable by the
    /// user (if not, the plugin asks for an admin password).
    MacApp { writable: bool },
    /// Linux AppImage; `writable` is whether its folder is writable.
    AppImage { writable: bool },
    /// Anything else: Windows MSI (per machine), deb/rpm, dev builds.
    Other,
}

impl InstallKind {
    fn name(self) -> &'static str {
        match self {
            Self::NsisCurrentUser => "nsisCurrentUser",
            Self::NsisElevated => "nsisElevated",
            Self::MacApp { .. } => "macApp",
            Self::AppImage { .. } => "appImage",
            Self::Other => "other",
        }
    }

    /// An install needs no prompt of any kind (no UAC, no password, no
    /// progress window), so it may run on the way out when the user quits.
    pub fn silent(self) -> bool {
        match self {
            Self::NsisCurrentUser => true,
            Self::MacApp { writable } | Self::AppImage { writable } => writable,
            Self::NsisElevated | Self::Other => false,
        }
    }
}

/// What the Windows updater does for one install: the latest.json key it
/// reads and whether the installer runs quiet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WindowsPlan {
    pub kind: InstallKind,
    /// `windows-{arch}-nsis` or `windows-{arch}-msi`.
    pub target: String,
    /// Quiet (`/S`) only for a per-user NSIS install; passive otherwise.
    pub quiet: bool,
}

/// The three Windows cases, by positive detection only. An NSIS install
/// gets the NSIS setup; anything else gets the MSI, because the NSIS setup
/// run over a per-machine MSI install would add a second per-user copy.
/// `base_target` is the plugin's own `windows-{arch}`.
pub fn windows_plan(base_target: &str, has_uninstaller: bool, dir_writable: bool) -> WindowsPlan {
    match (has_uninstaller, dir_writable) {
        (true, true) => WindowsPlan {
            kind: InstallKind::NsisCurrentUser,
            target: format!("{base_target}-nsis"),
            quiet: true,
        },
        (true, false) => WindowsPlan {
            kind: InstallKind::NsisElevated,
            target: format!("{base_target}-nsis"),
            quiet: false,
        },
        (false, _) => WindowsPlan {
            kind: InstallKind::Other,
            target: format!("{base_target}-msi"),
            quiet: false,
        },
    }
}

/// Whether a file can be created in `dir` without elevation: create one with
/// a name of our own and delete it again. Any error means no.
fn dir_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".backstage-update-probe-{}", std::process::id()));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(file) => {
            drop(file);
            std::fs::remove_file(&probe).is_ok()
        }
        Err(_) => false,
    }
}

/// The `.app` folder of an executable at `X.app/Contents/MacOS/x`.
fn mac_bundle_of(exe: &Path) -> Option<&Path> {
    let bundle = exe.parent()?.parent()?.parent()?;
    let is_app = bundle.extension().is_some_and(|ext| ext == "app");
    is_app.then_some(bundle)
}

fn detect_windows_plan() -> WindowsPlan {
    let base = tauri_plugin_updater::target().unwrap_or_else(|| "windows-x86_64".into());
    let exe_dir = tauri::utils::platform::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf));
    let Some(dir) = exe_dir else {
        return windows_plan(&base, false, false);
    };
    let has_uninstaller = dir.join("uninstall.exe").is_file();
    // The write probe only matters for an NSIS install; skip it otherwise.
    let writable = has_uninstaller && dir_writable(&dir);
    windows_plan(&base, has_uninstaller, writable)
}

fn detect_kind() -> InstallKind {
    if cfg!(target_os = "windows") {
        return windows_plan_cached().kind;
    }
    if cfg!(target_os = "macos") {
        let exe = tauri::utils::platform::current_exe().ok();
        let folder = exe
            .as_deref()
            .and_then(mac_bundle_of)
            .and_then(Path::parent)
            .map(Path::to_path_buf);
        return match folder {
            Some(folder) => InstallKind::MacApp { writable: dir_writable(&folder) },
            None => InstallKind::Other,
        };
    }
    match std::env::var_os("APPIMAGE") {
        Some(path) => {
            let writable = Path::new(&path).parent().is_some_and(dir_writable);
            InstallKind::AppImage { writable }
        }
        None => InstallKind::Other,
    }
}

/// The install kind, detected once per run.
pub fn install_kind() -> InstallKind {
    static KIND: OnceLock<InstallKind> = OnceLock::new();
    *KIND.get_or_init(detect_kind)
}

/// Whether `value` may replace the updater endpoints.
pub fn allowed_endpoint(value: &str) -> bool {
    let version = value
        .strip_prefix(ENDPOINT_PREFIX)
        .and_then(|rest| rest.strip_suffix(ENDPOINT_FILE));
    let Some(version) = version else {
        return false;
    };
    let parts: Vec<&str> = version.split('.').collect();
    let stable = parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()));
    // The parsed URL must be the same text: no normalising trick may change
    // where it points.
    stable && tauri::Url::parse(value).is_ok_and(|url| url.as_str() == value)
}

/// Set by the page right before and after it installs an update, so that a
/// held close does not end the app in the middle of it.
#[tauri::command]
pub fn set_update_installing(installing: bool) {
    INSTALLING.store(installing, Ordering::SeqCst);
}

/// Whether a close held for this long has to be ended from here.
fn close_is_overdue(held: Duration, installing: bool) -> bool {
    let limit = if installing { INSTALL_CLOSE_FALLBACK } else { CLOSE_FALLBACK };
    held >= limit
}

/// What the watch of a held close does next.
#[derive(Debug, PartialEq, Eq)]
enum Watch {
    Wait,
    EndTheClose,
    LetGo,
}

fn watch_close(held: Duration, installing: bool, called_off: bool) -> Watch {
    if called_off {
        Watch::LetGo
    } else if close_is_overdue(held, installing) {
        Watch::EndTheClose
    } else {
        Watch::Wait
    }
}

/// The user goes on working: no close held until now may still end the app.
pub fn call_off_close() {
    CALLED_OFF.fetch_add(1, Ordering::SeqCst);
}

/// The page holds a close of the main window while it writes recovery copies
/// and installs an update on the way out (the JS `onCloseRequested` listener,
/// there only while one of the two is needed). If the webview hangs, that
/// close would never end, so the window is destroyed from here after
/// `CLOSE_FALLBACK`, or `INSTALL_CLOSE_FALLBACK` while an install still
/// writes. A close that is not held has ended long before and this finds no
/// window.
pub fn guard_close<R: tauri::Runtime>(window: &tauri::Window<R>) {
    if window.label() != "main" {
        return;
    }
    let app = window.app_handle().clone();
    let before = CALLED_OFF.load(Ordering::SeqCst);
    std::thread::spawn(move || {
        let held = Instant::now();
        loop {
            let called_off = CALLED_OFF.load(Ordering::SeqCst) != before;
            match watch_close(held.elapsed(), INSTALLING.load(Ordering::SeqCst), called_off) {
                Watch::Wait => std::thread::sleep(Duration::from_millis(500)),
                Watch::LetGo => return,
                Watch::EndTheClose => break,
            }
        }
        if let Some(main) = app.get_webview_window("main") {
            eprintln!("[updater] the main window did not close in time; closing it");
            let _ = main.destroy();
        }
    });
}

/// Writes the install mode and, when given, the one endpoint into the
/// updater plugin's JSON config. Returns false when there is no updater
/// config to change.
pub fn apply_updater_config(updater: &mut Value, quiet: bool, endpoint: Option<&str>) -> bool {
    let Some(config) = updater.as_object_mut() else {
        return false;
    };
    let windows = config
        .entry("windows")
        .or_insert_with(|| Value::Object(Default::default()));
    if let Some(windows) = windows.as_object_mut() {
        let mode = if quiet { "quiet" } else { "passive" };
        windows.insert("installMode".into(), Value::String(mode.into()));
    }
    if let Some(endpoint) = endpoint {
        config.insert("endpoints".into(), Value::Array(vec![Value::String(endpoint.into())]));
    }
    true
}

/// Called at the top of `run()`, before the Tauri builder: quiet installs
/// only where they are safe (`windows_plan`), and the rehearsal endpoint.
pub fn configure<R: tauri::Runtime>(context: &mut tauri::Context<R>) {
    let endpoint = match std::env::var(ENDPOINT_ENV) {
        Ok(value) if allowed_endpoint(&value) => {
            eprintln!("[updater] endpoint from {ENDPOINT_ENV}: {value}");
            Some(value)
        }
        Ok(_) => {
            eprintln!(
                "[updater] {ENDPOINT_ENV} ignored: only {ENDPOINT_PREFIX}<x.y.z>{ENDPOINT_FILE} is allowed"
            );
            None
        }
        Err(_) => None,
    };
    // Off Windows the mode is not read; quiet only where the plan says so.
    let quiet = cfg!(target_os = "windows") && windows_plan_cached().quiet;
    let plugins = &mut context.config_mut().plugins.0;
    let changed = plugins
        .get_mut("updater")
        .is_some_and(|updater| apply_updater_config(updater, quiet, endpoint.as_deref()));
    if !changed {
        eprintln!("[updater] no updater config to change");
    }
}

/// Detected once per run: the config, the plugin target and the command
/// must all agree.
fn windows_plan_cached() -> WindowsPlan {
    static PLAN: OnceLock<WindowsPlan> = OnceLock::new();
    PLAN.get_or_init(detect_windows_plan).clone()
}

/// The updater plugin. On Windows the latest.json key follows the installer
/// type (`windows_plan`); elsewhere the plugin's default key.
pub fn updater_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R, tauri_plugin_updater::Config> {
    let builder = tauri_plugin_updater::Builder::new();
    if cfg!(target_os = "windows") {
        builder.target(windows_plan_cached().target).build()
    } else {
        builder.build()
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct UpdateInstallInfo {
    kind: &'static str,
    silent: bool,
}

fn info_for(kind: InstallKind) -> UpdateInstallInfo {
    UpdateInstallInfo { kind: kind.name(), silent: kind.silent() }
}

/// What the frontend needs to pick the update flow: the install kind and
/// whether an install needs no prompt of any kind.
#[tauri::command]
pub fn update_install_info() -> UpdateInstallInfo {
    info_for(install_kind())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn per_user_nsis_is_quiet_with_the_nsis_key() {
        let plan = windows_plan("windows-x86_64", true, true);
        assert_eq!(plan.kind, InstallKind::NsisCurrentUser);
        assert_eq!(plan.target, "windows-x86_64-nsis");
        assert!(plan.quiet);
        assert!(plan.kind.silent());
    }

    #[test]
    fn nsis_in_a_protected_folder_is_passive_with_the_nsis_key() {
        let plan = windows_plan("windows-aarch64", true, false);
        assert_eq!(plan.kind, InstallKind::NsisElevated);
        assert_eq!(plan.target, "windows-aarch64-nsis");
        assert!(!plan.quiet);
        assert!(!plan.kind.silent());
    }

    #[test]
    fn no_uninstaller_means_msi_key_and_passive() {
        for writable in [true, false] {
            let plan = windows_plan("windows-i686", false, writable);
            assert_eq!(plan.kind, InstallKind::Other);
            assert_eq!(plan.target, "windows-i686-msi");
            assert!(!plan.quiet);
        }
    }

    #[test]
    fn silent_only_without_any_prompt() {
        assert!(InstallKind::MacApp { writable: true }.silent());
        assert!(!InstallKind::MacApp { writable: false }.silent());
        assert!(InstallKind::AppImage { writable: true }.silent());
        assert!(!InstallKind::AppImage { writable: false }.silent());
        assert!(!InstallKind::Other.silent());
        assert_eq!(
            info_for(InstallKind::NsisCurrentUser),
            UpdateInstallInfo { kind: "nsisCurrentUser", silent: true }
        );
    }

    #[test]
    fn a_held_close_waits_for_a_running_install() {
        let second = Duration::from_secs(1);
        assert!(!close_is_overdue(CLOSE_FALLBACK - second, false));
        assert!(close_is_overdue(CLOSE_FALLBACK, false));
        // 140 MB at 3 MB/s, the slow disk of the update test, and far slower.
        assert!(!close_is_overdue(Duration::from_secs(47), true));
        assert!(!close_is_overdue(Duration::from_secs(10 * 60), true));
        assert!(close_is_overdue(INSTALL_CLOSE_FALLBACK, true));
    }

    #[test]
    fn a_close_that_was_called_off_never_ends_the_app() {
        assert_eq!(watch_close(Duration::ZERO, false, false), Watch::Wait);
        assert_eq!(watch_close(CLOSE_FALLBACK, false, false), Watch::EndTheClose);
        assert_eq!(watch_close(CLOSE_FALLBACK, false, true), Watch::LetGo);
        assert_eq!(watch_close(INSTALL_CLOSE_FALLBACK, true, true), Watch::LetGo);
    }

    #[test]
    fn mac_bundle_is_found_from_the_executable() {
        let exe = Path::new("/Applications/Backstage.app/Contents/MacOS/backstage");
        assert_eq!(mac_bundle_of(exe), Some(Path::new("/Applications/Backstage.app")));
        assert_eq!(mac_bundle_of(Path::new("/usr/local/bin/x/y/backstage")), None);
        assert_eq!(mac_bundle_of(Path::new("backstage")), None);
    }

    #[test]
    fn write_probe_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        assert!(dir_writable(dir.path()));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(!dir_writable(&dir.path().join("missing")));
    }

    #[test]
    fn endpoint_override_accepts_only_our_releases() {
        for good in [
            "https://github.com/amajorai/backstage/releases/download/v2.0.9/latest.json",
            "https://github.com/amajorai/backstage/releases/download/v10.20.30/latest.json",
        ] {
            assert!(allowed_endpoint(good), "{good}");
        }
        for bad in [
            "",
            "https://github.com/amajorai/backstage/releases/latest/download/latest.json",
            "https://github.com/amajorai/backstage/releases/download/v2.1.0-beta.1/latest.json",
            "https://github.com/amajorai/backstage/releases/download/v2.0/latest.json",
            "https://github.com/amajorai/backstage/releases/download/v2.0.9/other.json",
            "https://github.com/amajorai/backstage/releases/download/v2.0.9/latest.json?x=1",
            "https://github.com/amajorai/backstage/releases/download/v2..9/latest.json",
            "https://github.com/amajorai/backstage/releases/download/v2.0.9/../v1.0.0/latest.json",
            "http://github.com/amajorai/backstage/releases/latest.json",
            "https://github.com/amajorai/backstage/issues/1",
            "https://github.com/amajorai/backstage-fork/releases/x.json",
            "https://github.com/amajorai/backstage/releases/../../evil/releases/x.json",
            "https://github.com.evil.test/amajorai/backstage/releases/x.json",
            "https://github.com/amajorai/backstage/releases/ x.json",
            " https://github.com/amajorai/backstage/releases/x.json",
        ] {
            assert!(!allowed_endpoint(bad), "{bad}");
        }
    }

    #[test]
    fn config_gets_the_mode_and_keeps_pubkey() {
        let mut updater = json!({
            "pubkey": "KEY",
            "endpoints": ["https://github.com/amajorai/backstage/releases/latest/download/latest.json"],
            "windows": { "installMode": "quiet" }
        });
        assert!(apply_updater_config(&mut updater, false, None));
        assert_eq!(updater["windows"]["installMode"], "passive");
        assert_eq!(updater["pubkey"], "KEY");
        assert_eq!(updater["endpoints"].as_array().unwrap().len(), 1);

        let rehearsal = "https://github.com/amajorai/backstage/releases/download/v9/latest.json";
        let mut bare = json!({ "pubkey": "KEY" });
        assert!(apply_updater_config(&mut bare, true, Some(rehearsal)));
        assert_eq!(bare["windows"]["installMode"], "quiet");
        assert_eq!(bare["endpoints"], json!([rehearsal]));
        assert_eq!(bare["pubkey"], "KEY");

        assert!(!apply_updater_config(&mut json!(null), true, None));
    }
}

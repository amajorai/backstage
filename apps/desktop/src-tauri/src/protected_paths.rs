//! Paths below the home folder that a folder pick must never open up: files
//! that run code at sign-in or when a shell or tool starts, programs on the
//! PATH, the shortcuts the user starts programs from, and files that hold
//! credentials. Also, on every drive, the files a project keeps secrets in
//! (`.env`) and shortcut files (`.lnk`, `.url`, `.desktop`).
//!
//! A folder the user picks in a dialog is added to the fs scope (the folder
//! and the files in it) and to the asset protocol scope (everything below
//! it). Picking the home folder, or a folder above it, would then let the
//! page write a shell profile or into the Startup folder through the fs
//! plugin, and read SSH keys through the asset protocol. `folder_picks`
//! refuses such broad picks; this list is the second line, for what a
//! narrower pick or a save dialog still reaches.
//!
//! - `startup_patterns` and `file_name_patterns` go into the fs deny of the
//!   main window, next to the secret folders
//!   (`secret_folders::window_deny_patterns`).
//! - `deny_asset_access` puts every protected home path and the file name
//!   patterns in the asset protocol deny of the config, before the app is
//!   built (`run` in `lib.rs`). The
//!   asset scope is built from the config, and its runtime API escapes every
//!   path, so a case blind pattern can only go in this way.
//! - `refuse_denied_path` applies the window's fs deny to a path Rust reads
//!   or writes for the window: media the page imports or probes, an agent
//!   image, a video export, the screenshot folder, the ffmpeg program and an
//!   old project's background image. It is the one check for all of them.

use std::path::{Path, PathBuf, MAIN_SEPARATOR};

use tauri::utils::config::FsScope;
use tauri::{AppHandle, Manager};

use crate::secret_folders::{blind, case_blind, deny_patterns, ANY_DEPTH_DIRS, HOME_SECRET_DIRS};

/// Files and folders below the home folder, `/` separated, that start
/// programs or hold logins. Denied on top of `HOME_SECRET_DIRS`.
pub(crate) const HOME_STARTUP_AND_LOGIN_PATHS: &[&str] = &[
    // Windows starts what is in `Programs/Startup` at sign-in, and the user
    // starts programs from the shortcuts in `Programs`.
    "AppData/Roaming/Microsoft/Windows/Start Menu",
    // The shortcuts pinned to the taskbar (`User Pinned/TaskBar`) and to
    // Start.
    "AppData/Roaming/Microsoft/Internet Explorer/Quick Launch",
    // Launchers on Linux desktops, and the programs installed for this user
    // on macOS.
    ".local/share/applications",
    "Applications",
    // Folders on the PATH: a shell runs what is in them by name, so a dropped
    // `npm.cmd` runs the next time the user types `npm`.
    ".cargo/bin",
    ".bun/bin",
    ".deno/bin",
    ".volta/bin",
    "go/bin",
    ".local/bin",
    "scoop/shims",
    "AppData/Roaming/npm",
    "AppData/Local/pnpm",
    "AppData/Local/Microsoft/WindowsApps",
    "Library/pnpm",
    ".local/share/pnpm",
    // Profile scripts PowerShell runs when it starts.
    "Documents/PowerShell",
    "Documents/WindowsPowerShell",
    // Shell start files.
    ".bashrc",
    ".bash_profile",
    ".bash_login",
    ".profile",
    ".zshrc",
    ".zshenv",
    ".zprofile",
    ".zlogin",
    ".config/fish",
    // Login items on macOS and on Linux desktops.
    "Library/LaunchAgents",
    ".config/autostart",
    ".config/systemd/user",
    // Logins and settings that git, npm, yarn, curl and pip read. A git
    // config can name a program git runs, so it is protected too.
    ".git-credentials",
    ".gitconfig",
    ".config/git",
    ".npmrc",
    ".netrc",
    "_netrc",
    ".pypirc",
    ".yarnrc",
    ".yarnrc.yml",
    // Files and folders whose code other programs load: editor extensions,
    // the vim start file, and the programs installed for this user on
    // Windows.
    ".vscode/extensions",
    ".cursor/extensions",
    ".vimrc",
    "AppData/Local/Programs",
];

/// The Start menu of all users, below `%ProgramData%`: its `Programs`
/// shortcuts and its `Programs/StartUp` folder.
const MACHINE_START_MENU_DIR: &str = "Microsoft/Windows/Start Menu";

/// File names denied at any depth on every drive, as case blind globs for one
/// path component: the files projects keep secrets in, which tools load on
/// their own (`.env`, `.env.local`, `.env.production`), and shortcut files,
/// which run whatever they point at when the user opens them (`.lnk` and
/// `.url` on Windows, `.desktop` on Linux). Each also with a trailing dot,
/// space or stream suffix, which Windows drops.
const DENIED_FILE_NAMES: &[&str] = &[".env", "*.lnk", "*.url", "*.desktop"];

/// The base directory variable tauri resolves to the home folder.
const HOME_VARIABLE: &str = "$HOME";

/// `tail` (`/` separated) below `base`.
pub(crate) fn home_path(base: &Path, tail: &str) -> PathBuf {
    tail.split('/').fold(base.to_path_buf(), |path, part| path.join(part))
}

/// The Start menu of all users, on Windows.
pub(crate) fn machine_start_menu_dir() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    std::env::var_os("ProgramData").map(|data| home_path(Path::new(&data), MACHINE_START_MENU_DIR))
}

/// Case blind fs deny patterns for `HOME_STARTUP_AND_LOGIN_PATHS` below
/// `home` and for the Start menu of all users, each with what is in it.
pub(crate) fn startup_patterns(home: &Path) -> Vec<String> {
    HOME_STARTUP_AND_LOGIN_PATHS
        .iter()
        .map(|tail| home_path(home, tail))
        .chain(machine_start_menu_dir())
        .flat_map(|path| deny_patterns(&path))
        .collect()
}

/// Deny patterns for `DENIED_FILE_NAMES` at any depth on every drive, share
/// and volume, mounted now or later. Each starts with `**`, which matches
/// whatever comes before the name: the root, a drive letter, a `\\?\` prefix
/// and the folders. Used by the fs deny of the window and by the asset
/// protocol deny. On macOS and Linux the fs plugin's `**` does not go through
/// a folder whose name starts with a dot, so a file below one is not covered
/// there.
pub(crate) fn file_name_patterns() -> Vec<String> {
    let mut patterns = Vec::new();
    for name in DENIED_FILE_NAMES {
        let name = match name.strip_prefix('*') {
            Some(rest) => format!("*{}", blind(rest)),
            None => blind(name),
        };
        patterns.push(format!("**{MAIN_SEPARATOR}{name}"));
        patterns.push(format!("**{MAIN_SEPARATOR}{name}[.: ]*"));
    }
    patterns
}

/// Whether the main window's fs deny covers `path`, an absolute path, as
/// given or with its existing part canonicalized (links, short names and
/// other Windows aliases resolved). A `*` here may cross a folder, so this
/// denies more than the fs plugin does, never less.
pub(crate) fn denied_to_window(home: &Path, app_data_dir: &Path, path: &Path) -> bool {
    let patterns: Vec<tauri::scope::fs::Pattern> =
        crate::secret_folders::window_deny_patterns(home, app_data_dir)
            .iter()
            .filter_map(|pattern| tauri::scope::fs::Pattern::new(pattern).ok())
            .collect();
    std::iter::once(path.to_path_buf())
        .chain(crate::secret_folders::canonical_form(path))
        .any(|form| patterns.iter().any(|pattern| pattern.matches_path(&form)))
}

/// Refuses `path` with `refusal` when `denied_to_window` covers it. Every
/// path Rust reads or writes on the window's behalf goes through here.
pub(crate) fn refuse_denied_path(app: &AppHandle, path: &Path, refusal: &str) -> Result<(), String> {
    let home = app.path().home_dir().map_err(|e| format!("Cannot find the home folder: {e}"))?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot find the app data folder: {e}"))?;
    if denied_to_window(&home, &app_data_dir, path) {
        return Err(refusal.to_string());
    }
    Ok(())
}

/// Asset protocol deny entries for every protected home path, as `$HOME`
/// relative config entries: each secret folder and each startup or login
/// path with everything in it, every `ANY_DEPTH_DIRS` folder (browser
/// profiles, PowerShell profiles) at any depth, and on Windows the alias
/// names of `windows_aliases`. Letters match either case. The asset protocol
/// serves only existing files and canonicalizes them first, so the long
/// names on disk are what these must match.
pub(crate) fn asset_deny_entries() -> Vec<PathBuf> {
    let home = Path::new(HOME_VARIABLE);
    let mut entries = Vec::new();
    for tail in HOME_SECRET_DIRS.iter().chain(HOME_STARTUP_AND_LOGIN_PATHS) {
        let relative = home_path(Path::new(""), tail);
        for pattern in case_blind(&relative) {
            let path = home.join(pattern);
            entries.push(path.join("**"));
            entries.push(path);
        }
    }
    for name in ANY_DEPTH_DIRS {
        let folder = home.join("**").join(blind(name));
        entries.push(folder.join("**"));
        entries.push(folder);
    }
    entries.extend(crate::windows_aliases::asset_alias_entries(HOME_VARIABLE));
    entries
}

/// Adds `asset_deny_entries` and `file_name_patterns` to an asset protocol
/// scope from the config.
pub(crate) fn deny_asset_access(scope: &mut FsScope) {
    let mut entries = asset_deny_entries();
    entries.extend(file_name_patterns().into_iter().map(PathBuf::from));
    match scope {
        FsScope::Scope { deny, .. } => deny.extend(entries),
        FsScope::AllowedPaths(allow) => {
            let allow = std::mem::take(allow);
            *scope = FsScope::Scope { allow, deny: entries, require_literal_leading_dot: None };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_asset_entry_starts_at_the_home_folder() {
        let entries = asset_deny_entries();
        assert!(entries.iter().all(|entry| entry.starts_with(HOME_VARIABLE)));
        let ssh = Path::new(HOME_VARIABLE).join(".[sS][sS][hH]");
        assert!(entries.contains(&ssh));
        assert!(entries.contains(&ssh.join("**")));
    }

    #[test]
    fn a_scope_without_a_deny_list_gets_one() {
        let mut scope = FsScope::AllowedPaths(vec![PathBuf::from("$APPDATA/recordings/**")]);
        deny_asset_access(&mut scope);
        let FsScope::Scope { allow, deny, .. } = scope else {
            panic!("the scope has a deny list");
        };
        assert_eq!(allow, vec![PathBuf::from("$APPDATA/recordings/**")]);
        let mut expected = asset_deny_entries();
        expected.extend(file_name_patterns().into_iter().map(PathBuf::from));
        assert_eq!(deny, expected);
    }

    #[test]
    fn env_and_shortcut_files_are_denied_on_every_drive() {
        let patterns: Vec<tauri::scope::fs::Pattern> = file_name_patterns()
            .iter()
            .map(|pattern| tauri::scope::fs::Pattern::new(pattern).expect(pattern))
            .collect();
        // The options the fs plugin matches with.
        let options = glob::MatchOptions {
            require_literal_separator: true,
            require_literal_leading_dot: !cfg!(windows),
            ..Default::default()
        };
        let denied = |path: &str| patterns.iter().any(|pattern| pattern.matches_with(path, options));
        let (denied_paths, allowed_paths): (&[&str], &[&str]) = if cfg!(windows) {
            (
                &[
                    r"C:\Users\me\Code\app\.env",
                    r"c:\users\me\code\app\.ENV",
                    r"\\?\D:\work\app\.env.local",
                    r"Z:\app\.env.production",
                    r"E:\app\.env.",
                    r"E:\app\.env::$DATA",
                    r"\\server\share\app\.env",
                    r"C:\Users\me\Desktop\Editor.lnk",
                    r"C:\Users\me\Desktop\Site.URL",
                    r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs\App.lnk",
                ],
                &[r"C:\Users\me\Code\app\env.ts", r"C:\Users\me\Code\app\.envrc", r"C:\Users\me\Videos\clip.mp4"],
            )
        } else {
            (
                &[
                    "/home/me/code/app/.env",
                    "/Users/me/Code/app/.ENV.local",
                    "/Volumes/Work/app/.env.production",
                    "/home/me/Desktop/editor.desktop",
                    "/home/me/Desktop/Site.url",
                ],
                &["/home/me/code/app/env.ts", "/home/me/code/app/.envrc", "/home/me/Videos/clip.mp4"],
            )
        };
        for path in denied_paths {
            assert!(denied(path), "{path} should be denied");
        }
        for path in allowed_paths {
            assert!(!denied(path), "{path} should be allowed");
        }
    }
}

//! The main window's file access, with the home folder picked in a dialog:
//! secrets, logins, login items, shell start files, PATH tools, shortcuts
//! and `.env` files stay refused by the fs plugin and by the asset protocol,
//! in any letter case, while the app's own folders and a picked export
//! folder keep working. Also which folder picks `folder_picks` refuses as
//! too broad.
//!
//! Mirrors tauri-plugin-fs `resolve_path` (2.4.4): a path is refused when a
//! deny matches it, from the capability's global `fs:scope` (the static one
//! in `capabilities/default.json` and the runtime one from
//! `secret_folders::deny_window_access`) or from the command's own entry.
//! Otherwise it is allowed when the plugin's runtime scope (what dialogs
//! add) or the command's entry allows it. An existing path is canonicalized
//! first, a missing one is matched as typed. Capability entries are not
//! escaped; a dialog pick is (tauri `allow_directory`, `allow_file`).
//!
//! This file holds the model of the window's fs access and the tests that
//! need no home pick. `fs_scope_home_pick_tests.rs` picks the home folder,
//! `fs_scope_folder_picks_tests.rs` covers which picks are too broad.

use std::path::{Path, PathBuf, MAIN_SEPARATOR};

use tauri::scope::fs::Pattern;

use crate::asset_scope_tests::{self as asset, file, forms, patterns};
use crate::protected_paths::{
    asset_deny_entries, denied_to_window, file_name_patterns, home_path, machine_start_menu_dir,
};
use crate::secret_folders::window_deny_patterns;

#[path = "fs_scope_folder_picks_tests.rs"]
mod folder_picks_tests;
#[path = "fs_scope_home_pick_tests.rs"]
mod home_pick_tests;

const CAPABILITY: &str = include_str!("../capabilities/default.json");

/// The one fs permission without a scope of its own: a deny.
const UNSCOPED_FS_PERMISSIONS: &[&str] = &["fs:deny-webview-data-windows"];
/// Commands the window must not have: they write or open files for writing.
const UNGRANTED_FS_COMMANDS: &[&str] = &["copy-file", "truncate", "ftruncate", "open", "create", "write"];

/// Test folders in place of the base directories tauri resolves.
struct Folders {
    _root: tempfile::TempDir,
    home: PathBuf,
    data: PathBuf,
    app_data: PathBuf,
    app_cache: PathBuf,
}

impl Folders {
    fn new() -> Self {
        // Not the default `.tmp` name: on macOS and Linux the fs plugin's `**`
        // does not go through a folder whose name starts with a dot.
        let root = tempfile::Builder::new().prefix("backstage").tempdir().expect("temp dir");
        let home = long_name(root.path()).join("home");
        let data = home.join("AppData").join("Roaming");
        let app_data = data.join("com.backstage.desktop");
        let app_cache = home.join("AppData").join("Local").join("com.backstage.desktop");
        std::fs::create_dir_all(&app_data).expect("app data folder");
        Self { _root: root, home, data, app_data, app_cache }
    }

    /// A capability path with its base directory variable resolved.
    fn resolve(&self, raw: &str) -> PathBuf {
        let (base, rest) = raw.split_once('/').unwrap_or((raw, ""));
        let base = match base {
            "$APPDATA" => &self.app_data,
            "$APPCACHE" => &self.app_cache,
            "$DATA" => &self.data,
            _ => panic!("unexpected capability path {raw}: only the app's folders belong here"),
        };
        rest.split('/').filter(|part| !part.is_empty()).fold(base.clone(), |path, part| path.join(part))
    }
}

/// `path` with every folder in its long name, as tauri gives the home and
/// app data folders. A Windows runner's temp folder can be an 8.3 short name
/// (`C:\Users\RUNNER~1\...`), which `windows_aliases` denies as typed.
fn long_name(path: &Path) -> PathBuf {
    let canonical = std::fs::canonicalize(path).expect("canonical temp dir");
    let text = canonical.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => canonical,
    }
}

/// How the fs plugin matches: case sensitive, `*` never crosses a folder,
/// a leading dot taken literally on Unix only.
fn options() -> glob::MatchOptions {
    glob::MatchOptions {
        case_sensitive: true,
        require_literal_separator: true,
        require_literal_leading_dot: cfg!(unix),
    }
}

/// The path as the plugin matches it: canonical when it exists, as typed
/// otherwise.
fn as_matched(path: &Path) -> PathBuf {
    if path.exists() {
        std::fs::canonicalize(path).expect("canonical")
    } else {
        path.components().collect()
    }
}

fn hit(list: &[Pattern], path: &Path) -> bool {
    list.iter().any(|pattern| pattern.matches_path_with(path, options()))
}

/// What a dialog adds for a picked folder, `allow_directory(folder,
/// recursive)`: the folder, and what is in it (`**`) or directly in it (`*`).
fn picked_folder(folder: &Path, recursive: bool) -> Vec<Pattern> {
    let tail = if recursive { "**" } else { "*" };
    forms(folder)
        .iter()
        .flat_map(|form| {
            let text = Pattern::escape(&form.to_string_lossy());
            [text.clone(), format!("{text}{MAIN_SEPARATOR}{tail}")]
        })
        .map(|text| Pattern::new(&text).expect("valid glob"))
        .collect()
}

/// What a dialog adds for a picked file, `allow_file(file)`.
fn picked_file(path: &Path) -> Vec<Pattern> {
    forms(path)
        .iter()
        .map(|form| Pattern::new(&Pattern::escape(&form.to_string_lossy())).expect("valid glob"))
        .collect()
}

struct Command {
    name: String,
    allow: Vec<Pattern>,
    deny: Vec<Pattern>,
}

/// The main window's fs access as the plugin decides it.
struct Window {
    /// The global `fs:scope` denies, static and added at runtime.
    deny: Vec<Pattern>,
    /// Each `fs:allow-*` entry of the capability with its own scope.
    commands: Vec<Command>,
    /// The plugin's runtime scope: what dialogs added.
    picked: Vec<Pattern>,
}

fn capability() -> serde_json::Value {
    serde_json::from_str(CAPABILITY).expect("capability parses")
}

impl Window {
    fn new(folders: &Folders) -> Self {
        let entries = |permission: &serde_json::Value, key: &str| -> Vec<Pattern> {
            permission[key]
                .as_array()
                .map(|list| {
                    list.iter()
                        .flat_map(|entry| patterns(&folders.resolve(entry["path"].as_str().expect("a path entry"))))
                        .collect()
                })
                .unwrap_or_default()
        };
        let mut deny: Vec<Pattern> = window_deny_patterns(&folders.home, &folders.app_data)
            .iter()
            .flat_map(|pattern| patterns(Path::new(pattern)))
            .collect();
        let mut commands = Vec::new();
        for permission in capability()["permissions"].as_array().expect("permission list") {
            let Some(identifier) = permission["identifier"].as_str() else {
                continue;
            };
            if identifier == "fs:scope" {
                assert!(entries(permission, "allow").is_empty(), "the global fs scope allows nothing");
                deny.extend(entries(permission, "deny"));
            } else if let Some(name) = identifier.strip_prefix("fs:allow-") {
                commands.push(Command {
                    name: name.to_string(),
                    allow: entries(permission, "allow"),
                    deny: entries(permission, "deny"),
                });
            }
        }
        Self { deny, commands, picked: Vec::new() }
    }

    fn command(&self, name: &str) -> &Command {
        self.commands
            .iter()
            .find(|command| command.name == name)
            .unwrap_or_else(|| panic!("the window has fs:allow-{name}"))
    }

    /// Whether a deny the plugin checks for `command` matches `path`.
    fn forbids(&self, command: &str, path: &Path) -> bool {
        let path = as_matched(path);
        hit(&self.deny, &path) || hit(&self.command(command).deny, &path)
    }

    /// Whether the plugin runs `command` on `path` for the window.
    fn allows(&self, command: &str, path: &Path) -> bool {
        let matched = as_matched(path);
        !self.forbids(command, path) && (hit(&self.picked, &matched) || hit(&self.command(command).allow, &matched))
    }
}

/// The asset scope at runtime: the config's, the protected home paths and
/// file names `run` adds (`protected_paths::deny_asset_access`), and `folder`
/// picked in a dialog (always `allow_directory(folder, true)` on the asset
/// scope).
fn assets_after_pick(folders: &Folders, folder: &Path) -> asset::Scope {
    let mut scope = asset::scope(&folders.app_data, &folders.data);
    for entry in asset_deny_entries() {
        let rest = entry.strip_prefix("$HOME").expect("entries start at the home folder");
        scope.deny.extend(patterns(&folders.home.join(rest)));
    }
    for pattern in file_name_patterns() {
        scope.deny.extend(patterns(Path::new(&pattern)));
    }
    scope.allow.extend(picked_folder(folder, true));
    scope
}

#[test]
fn the_start_menu_of_all_users_is_denied() {
    let Some(start_menu) = machine_start_menu_dir() else {
        assert!(!cfg!(windows) || std::env::var_os("ProgramData").is_none());
        return;
    };
    let folders = Folders::new();
    let window = Window::new(&folders);
    for path in [
        start_menu.join("Programs").join("Editor.lnk"),
        start_menu.join("Programs").join("StartUp").join("run.cmd"),
        start_menu.join("PROGRAMS").join("tool.exe"),
    ] {
        for command in ["write-file", "rename", "remove", "mkdir"] {
            assert!(window.forbids(command, &path), "{command} {}", path.display());
        }
        assert!(denied_to_window(&folders.home, &folders.app_data, &path), "{}", path.display());
    }
}

#[test]
fn app_folders_and_a_picked_export_folder_stay_usable() {
    let folders = Folders::new();
    let app = |tail: &str| home_path(&folders.app_data, tail);
    let mut window = Window::new(&folders);

    for (command, path) in [
        ("write-file", app("thumbnails/p1/full.webp")),
        ("read-file", app("thumbnails/p1/full.webp")),
        ("write-file", app("recordings/p1/poster.jpg")),
        ("write-file", app("preset-images/x.png")),
        ("read-file", app("preset-images/x.png")),
        ("write-file", app("ai-projects/a1/graph.json")),
        ("write-file", app("revisions/p1/1.json")),
        ("write-file", app("recovery/p1.json")),
        ("write-file", app("studio-import/drop.mp4")),
        ("remove", app("studio-import/drop.mp4")),
        ("write-text-file", app("recordings/p1/project.json.tmp")),
        ("rename", app("recordings/p1/project.json")),
        ("read-text-file", app("recordings/p1/project.json")),
        ("mkdir", app("thumbnails/p2")),
        ("rename", app("trash/p2")),
        ("read-dir", app("recordings")),
        ("read-file", app("gallery.db")),
        ("remove", app("gallery.db-wal")),
        ("size", app("revisions")),
        ("exists", home_path(&folders.app_cache, "updates")),
        ("remove", home_path(&folders.app_cache, "updates")),
    ] {
        assert!(window.allows(command, &path), "{command} {}", path.display());
    }

    let export = file(&home_path(&folders.home, "Desktop/Export/old.png")).parent().expect("folder").to_path_buf();
    let backup = home_path(&folders.home, "Documents/backup.zip");
    let elsewhere = home_path(&folders.home, "Documents/other.txt");
    assert!(!window.allows("write-file", &export.join("page_01.png")), "nothing outside before a pick");
    assert!(!window.allows("write-file", &backup));

    // Dialog defaults: a folder pick opens what is directly in it.
    window.picked.extend(picked_folder(&export, false));
    window.picked.extend(picked_file(&backup));
    for command in ["write-file", "read-file"] {
        assert!(window.allows(command, &export.join("page_01.png")), "{command} export");
        assert!(window.allows(command, &backup), "{command} backup");
    }
    assert!(window.allows("write-text-file", &export.join("captions.srt")));
    assert!(!window.allows("write-file", &export.join("sub").join("page_01.png")));
    assert!(!window.allows("write-file", &elsewhere));

    for (command, path) in [
        ("write-file", app("settings.json")),
        ("write-file", app("secure_storage/master.key")),
        ("read-file", app("SECURE_STORAGE/master.key")),
        ("write-file", app("gallery.db")),
    ] {
        assert!(!window.allows(command, &path), "{command} {}", path.display());
    }
}

#[test]
fn every_fs_command_the_window_has_is_scoped() {
    for permission in capability()["permissions"].as_array().expect("permission list") {
        if let Some(name) = permission.as_str() {
            assert!(!name.starts_with("fs:") || UNSCOPED_FS_PERMISSIONS.contains(&name), "{name} has no scope");
            continue;
        }
        let identifier = permission["identifier"].as_str().expect("identifier");
        let Some(command) = identifier.strip_prefix("fs:allow-") else {
            continue;
        };
        assert!(!UNGRANTED_FS_COMMANDS.contains(&command), "{identifier} is granted");
        let allow = permission["allow"].as_array().expect("a scoped fs command lists what it allows");
        assert!(!allow.is_empty(), "{identifier} allows nothing");
    }
}

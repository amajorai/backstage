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

use std::path::{Path, PathBuf, MAIN_SEPARATOR};

use tauri::scope::fs::Pattern;

use crate::asset_scope_tests::{self as asset, file, forms, patterns, served};
use crate::folder_picks::{too_broad, TooBroad};
use crate::protected_paths::{
    asset_deny_entries, denied_to_window, file_name_patterns, home_path, machine_start_menu_dir,
};
use crate::secret_folders::window_deny_patterns;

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

/// Picks the home folder (recursive, in the fs and asset scopes), then
/// checks that each existing file of `tails`, and the same path recased,
/// is refused for reading and writing, while a document next to them is
/// not.
fn assert_closed_after_home_pick(tails: &[&str]) {
    let folders = Folders::new();
    let home = &folders.home;
    let notes = file(&home.join("Documents").join("notes.txt"));
    let mut window = Window::new(&folders);
    window.picked.extend(picked_folder(home, true));
    let assets = assets_after_pick(&folders, home);

    assert!(window.allows("read-file", &notes), "the pick itself opens the home folder");
    assert!(window.allows("write-file", &notes));
    assert!(served(&assets, &notes));
    for tail in tails {
        let existing = file(&home_path(home, tail));
        let recased = home_path(home, &tail.to_uppercase());
        for path in [existing, recased] {
            for command in ["read-file", "write-file", "exists"] {
                assert!(window.forbids(command, &path), "{command} {}", path.display());
                assert!(!window.allows(command, &path), "{command} {}", path.display());
            }
            assert!(!served(&assets, &path), "asset {}", path.display());
        }
    }
}

#[test]
fn a_picked_home_folder_never_opens_ssh_keys() {
    assert_closed_after_home_pick(&[".ssh/id_ed25519", ".Ssh/config"]);
}

#[test]
fn a_picked_home_folder_never_opens_git_or_npm_logins() {
    assert_closed_after_home_pick(&[".git-credentials", ".npmrc", ".netrc", ".yarnrc.yml", ".docker/config.json"]);
}

#[test]
fn a_picked_home_folder_never_opens_editor_token_stores() {
    assert_closed_after_home_pick(&[
        "AppData/Roaming/Code/User/globalStorage/state.vscdb",
        ".config/Code/Local State",
        "AppData/Roaming/JetBrains/IntelliJIdea2026.1/c.kdbx",
        ".config/gh/hosts.yml",
    ]);
}

#[test]
fn a_picked_home_folder_never_lets_the_page_write_login_items_or_shell_files() {
    let folders = Folders::new();
    let home = &folders.home;
    let startup = home_path(home, "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup");
    std::fs::create_dir_all(&startup).expect("startup folder");
    let mut window = Window::new(&folders);
    window.picked.extend(picked_folder(home, true));

    assert!(window.allows("write-file", &home.join("Documents").join("new.txt")));
    for path in [
        startup.join("run.cmd"),
        home_path(home, "APPDATA/roaming/microsoft/windows/START MENU/programs/startup/run.cmd"),
        file(&home.join(".bashrc")),
        home.join(".BASHRC"),
        home.join(".zshrc"),
        home_path(home, "Documents/WindowsPowerShell/Microsoft.PowerShell_profile.ps1"),
        home_path(home, "Library/LaunchAgents/com.example.plist"),
        home_path(home, ".config/autostart/run.desktop"),
    ] {
        for command in ["write-file", "write-text-file", "mkdir", "rename", "remove"] {
            assert!(window.forbids(command, &path), "{command} {}", path.display());
            assert!(!window.allows(command, &path), "{command} {}", path.display());
        }
    }
}

/// The folders tauri gives `folder_picks` as settings roots: its data, local
/// data and config folders.
fn settings_roots(folders: &Folders) -> Vec<PathBuf> {
    vec![folders.data.clone(), home_path(&folders.home, "AppData/Local"), home_path(&folders.home, ".config")]
}

#[test]
fn a_home_app_data_or_drive_pick_is_refused_as_too_broad() {
    let folders = Folders::new();
    let home = &folders.home;
    let roots = settings_roots(&folders);
    let refused = |path: &Path| too_broad(home, &roots, path);

    assert_eq!(refused(home), Some(TooBroad::Home));
    assert_eq!(refused(home.parent().expect("the folder of all homes")), Some(TooBroad::Home));
    assert_eq!(refused(&home.join(".")), Some(TooBroad::Home));
    assert_eq!(refused(&home.join("Documents").join("..")), Some(TooBroad::Home));
    for tail in [
        "AppData",
        "AppData/Roaming",
        "AppData/Local",
        "AppData/LocalLow",
        "Library",
        "Library/Application Support",
        ".config",
        ".local",
        ".local/share",
    ] {
        assert_eq!(refused(&home_path(home, tail)), Some(TooBroad::AppSettings), "{tail}");
    }
    std::fs::create_dir_all(home_path(home, "AppData/LocalLow")).expect("LocalLow");
    assert_eq!(refused(&home_path(home, "AppData/LocalLow")), Some(TooBroad::AppSettings));
    assert_eq!(refused(&folders.data), Some(TooBroad::AppSettings));
    if cfg!(any(windows, target_os = "macos")) {
        // These disks ignore letter case, and Windows drops trailing dots.
        let text = home.to_string_lossy();
        assert_eq!(refused(Path::new(&text.to_uppercase())), Some(TooBroad::Home));
        assert_eq!(refused(&home_path(home, "APPDATA/roaming")), Some(TooBroad::AppSettings));
    }
    if cfg!(windows) {
        assert_eq!(refused(&home_path(home, "AppData.")), Some(TooBroad::AppSettings));
        for drive in [r"C:\", "C:", r"d:\", r"\\?\C:\", r"\\server\share", r"\\server\share\", r"\\?\UNC\server\share"] {
            assert_eq!(refused(Path::new(drive)), Some(TooBroad::Drive), "{drive}");
        }
        let drive_root = home.ancestors().last().expect("the drive of the home folder");
        assert_eq!(refused(drive_root), Some(TooBroad::Drive), "{}", drive_root.display());
    } else {
        for drive in ["/", "/Volumes", "/Volumes/Work", "/System/Volumes/Data", "/mnt", "/mnt/usb", "/media/me/usb", "/run/media/me/usb"] {
            assert_eq!(refused(Path::new(drive)), Some(TooBroad::Drive), "{drive}");
        }
    }
}

#[test]
fn a_project_folder_pick_still_works_but_not_its_env_or_shortcut_files() {
    let folders = Folders::new();
    let home = &folders.home;
    let roots = settings_roots(&folders);
    let project = home_path(home, "Documents/Projects/Launch video");
    let clip = file(&project.join("clip.mp4"));
    let env = file(&project.join(".env"));
    let env_local = file(&project.join(".env.local"));
    let shortcut = file(&project.join("Editor.lnk"));
    let other_drive = if cfg!(windows) { r"D:\Videos\Launch" } else { "/Volumes/Work/Videos" };

    for folder in [
        project.clone(),
        home_path(home, "Desktop/Export"),
        home_path(home, "Videos"),
        home_path(home, "AppData/Roaming/SomeApp/exports"),
        PathBuf::from(other_drive),
    ] {
        assert_eq!(too_broad(home, &roots, &folder), None, "{}", folder.display());
        assert!(!denied_to_window(home, &folders.app_data, &folder), "{}", folder.display());
    }

    let mut window = Window::new(&folders);
    window.picked.extend(picked_folder(&project, false));
    let assets = assets_after_pick(&folders, &project);
    for command in ["read-file", "write-file"] {
        assert!(window.allows(command, &clip), "{command} clip");
        assert!(window.allows(command, &project.join("cut.mp4")), "{command} new file");
    }
    assert!(served(&assets, &clip));
    for path in [
        env.clone(),
        env_local.clone(),
        project.join(".ENV"),
        project.join(".env.production"),
        project.join(".Env."),
        shortcut.clone(),
        project.join("Site.URL"),
        project.join("app.desktop"),
    ] {
        for command in ["read-file", "write-file", "write-text-file", "rename", "remove"] {
            assert!(window.forbids(command, &path), "{command} {}", path.display());
            assert!(!window.allows(command, &path), "{command} {}", path.display());
        }
        assert!(denied_to_window(home, &folders.app_data, &path), "{}", path.display());
    }
    for path in [&env, &env_local, &shortcut] {
        assert!(!served(&assets, path), "asset {}", path.display());
    }
    // Names that only start like them stay usable.
    for name in [".envrc", "env.ts", "links.txt"] {
        assert!(window.allows("write-file", &project.join(name)), "{name}");
    }
}

#[test]
fn a_picked_home_folder_never_lets_the_page_write_path_tools_or_shortcuts() {
    let tails = [
        ".cargo/bin/cargo.exe",
        ".bun/bin/bun.exe",
        "AppData/Roaming/npm/npm.cmd",
        "scoop/shims/git.shim",
        ".local/bin/tool",
        "AppData/Local/Microsoft/WindowsApps/python.exe",
        "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Editor.lnk",
        "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Tools/run.cmd",
        "AppData/Roaming/Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar/Editor.lnk",
        "Desktop/Editor.lnk",
        "Desktop/Site.url",
        "Documents/Projects/app/.env",
        "Documents/Projects/app/.env.local",
    ];
    assert_closed_after_home_pick(&tails);

    let folders = Folders::new();
    let home = &folders.home;
    let mut window = Window::new(&folders);
    window.picked.extend(picked_folder(home, true));
    for tail in tails {
        for path in [home_path(home, tail), home_path(home, &tail.to_lowercase())] {
            for command in ["write-file", "write-text-file", "mkdir", "rename", "remove"] {
                assert!(window.forbids(command, &path), "{command} {}", path.display());
                assert!(!window.allows(command, &path), "{command} {}", path.display());
            }
            assert!(denied_to_window(home, &folders.app_data, &path), "{}", path.display());
        }
    }
    // A folder of the PATH or the Start menu cannot be picked either.
    for tail in [".cargo/bin", "AppData/Roaming/npm", "AppData/Roaming/Microsoft/Windows/Start Menu/Programs"] {
        assert!(denied_to_window(home, &folders.app_data, &home_path(home, tail)), "{tail}");
    }
    // What else is on the Desktop stays usable.
    assert!(window.allows("write-file", &home_path(home, "Desktop/notes.txt")));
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
fn a_picked_home_folder_never_moves_a_folder_that_holds_a_protected_one() {
    let folders = Folders::new();
    let home = &folders.home;
    let legacy = folders.data.join("pub.youtube.desktop");
    std::fs::create_dir_all(legacy.join("secure_storage")).expect("old app folder");
    std::fs::create_dir_all(folders.app_data.join("private")).expect("private folder");
    let mut window = Window::new(&folders);
    window.picked.extend(picked_folder(home, true));

    // `fs:rename` checks only the two ends of a move, so each folder above a
    // protected one is itself denied, in any letter case.
    for path in [
        folders.app_data.clone(),
        legacy.clone(),
        folders.data.clone(),
        home.join("AppData"),
        home_path(home, "APPDATA/ROAMING/PUB.YOUTUBE.DESKTOP"),
        home.join(".config"),
        home_path(home, "Library/Application Support"),
        home_path(home, "AppData/Roaming/Microsoft"),
    ] {
        assert!(window.forbids("rename", &path), "rename {}", path.display());
        assert!(!window.allows("rename", &path), "rename {}", path.display());
    }
    // The home folder, what else is in those folders, and `Documents` (above
    // the PowerShell profiles, denied under any parent) stay usable.
    assert!(!window.forbids("read-dir", home));
    assert!(window.allows("rename", &home.join("Documents")));
    assert!(window.allows("rename", &folders.data.join("SomeApp")));
    // A pick opens dot folders on Windows only, so this checks the deny.
    assert!(!window.forbids("write-file", &home.join(".config").join("other.toml")));
}

#[test]
fn a_picked_home_folder_never_opens_the_programs_and_models_rust_runs() {
    let folders = Folders::new();
    let app = |tail: &str| home_path(&folders.app_data, tail);
    let mut window = Window::new(&folders);
    window.picked.extend(picked_folder(&folders.home, true));

    for path in [
        app("bin/ffmpeg/7.1/ffmpeg.exe"),
        app("BIN/FFMPEG/7.1/ffprobe.exe"),
        app("upscaler/realesrgan-ncnn-vulkan.exe"),
        app("models/rmbg/model.onnx"),
        app("models/embeddings/tokenizer.json"),
        app("bin"),
    ] {
        for command in ["write-file", "rename", "remove", "mkdir"] {
            assert!(!window.allows(command, &path), "{command} {}", path.display());
        }
    }
}

#[test]
fn a_picked_home_folder_never_opens_windows_credentials_chat_logins_or_histories() {
    assert_closed_after_home_pick(&[
        "AppData/Roaming/Microsoft/Protect/S-1-5-21/key",
        "AppData/Local/Microsoft/Credentials/ABC",
        "AppData/Roaming/discord/Local Storage/leveldb/000.ldb",
        ".config/Slack/Cookies",
        ".bash_history",
        ".zsh_history",
    ]);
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

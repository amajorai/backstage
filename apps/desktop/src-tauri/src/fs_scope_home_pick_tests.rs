//! The home folder picked in a dialog (recursive, in the fs and the asset
//! scope): secrets, logins, login items, shell start files, PATH tools,
//! shortcuts, `.env` files and the programs Rust runs stay refused, in any
//! letter case. The model is in `fs_scope_tests.rs`.

use crate::asset_scope_tests::{file, served};
use crate::protected_paths::{denied_to_window, home_path};

use super::{assets_after_pick, picked_folder, Folders, Window};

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

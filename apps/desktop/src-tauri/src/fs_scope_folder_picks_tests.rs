//! Which folder picks `folder_picks` refuses as too broad (the home folder,
//! the app settings folders, a whole drive), and that a project folder pick
//! still works without opening its `.env` or shortcut files. The model is
//! in `fs_scope_tests.rs`.

use std::path::{Path, PathBuf};

use crate::asset_scope_tests::{file, served};
use crate::folder_picks::{too_broad, TooBroad};
use crate::protected_paths::{denied_to_window, home_path};

use super::{assets_after_pick, picked_folder, Folders, Window};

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
    // Names that only start like them are not denied. On macOS and Linux the
    // plugin's `*` from a folder pick skips names with a leading dot, so
    // `.envrc` is usable through the pick on Windows only.
    for name in [".envrc", "env.ts", "links.txt"] {
        let path = project.join(name);
        assert!(!window.forbids("write-file", &path), "{name}");
        assert!(!denied_to_window(home, &folders.app_data, &path), "{name}");
        if cfg!(windows) || !name.starts_with('.') {
            assert!(window.allows("write-file", &path), "{name}");
        }
    }
}

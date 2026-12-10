//! Tests for `windows_aliases`.

use super::*;
use tauri::scope::fs::Pattern;

const HOME: &str = "/home/a";

fn alias_list() -> Vec<Pattern> {
    alias_names_below(&[HOME.to_string()])
        .iter()
        .map(|pattern| Pattern::new(pattern).expect("valid glob"))
        .collect()
}

/// Matched as tauri's fs scope matches on Windows, where these names
/// matter: case sensitive, a `*` never crosses a separator, a leading dot
/// not taken literally.
fn denied(list: &[Pattern], tail: &str) -> bool {
    let options = glob::MatchOptions {
        case_sensitive: true,
        require_literal_separator: true,
        require_literal_leading_dot: false,
    };
    let path = PathBuf::from(format!("{HOME}/{tail}"));
    list.iter().any(|pattern| pattern.matches_path_with(&path, options))
}

#[test]
fn names_windows_reads_as_a_protected_folder_are_denied_at_any_depth() {
    let list = alias_list();
    for tail in [
        ".ssh./authorized_keys",
        ".ssh /authorized_keys",
        ".gitconfig.",
        ".npmrc ",
        ".bashrc::$DATA",
        "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup./run.cmd",
        "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup::$INDEX_ALLOCATION/run.cmd",
        "Application Data/Microsoft/Windows/Start Menu/Programs/Startup/run.cmd",
        "APPLICATION DATA/Microsoft/x.cmd",
        "application data/Microsoft/x.cmd",
        "My Documents/WindowsPowerShell/profile.ps1",
        "AppData/Roaming/Microsoft/Windows/START MENU/Programs/Startup/run.cmd",
        "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/STARTU~1/run.cmd",
        "APPDAT~1/Roaming/x.cmd",
    ] {
        assert!(denied(&list, tail), "{tail}");
    }
}

#[test]
fn plain_names_and_short_looking_file_names_stay_usable() {
    let list = alias_list();
    for tail in [
        "Videos/clip.mp4",
        "Videos/clip~1.mp4",
        "Documents/notes.txt",
        "Pictures/Backstage/shot.png",
        "Documents/My Documents.txt",
    ] {
        assert!(!denied(&list, tail), "{tail}");
    }
}

#[test]
fn a_path_without_a_drive_adds_no_base() {
    assert!(drive_bases(&[Path::new("/home/a"), Path::new("relative/x")]).is_empty());
}

#[cfg(windows)]
#[test]
fn each_drive_is_named_once_in_both_letter_cases() {
    let bases = drive_bases(&[
        Path::new(r"C:\Users\a"),
        Path::new(r"c:\Users\a\AppData"),
        Path::new(r"\\?\D:\data"),
    ]);
    assert_eq!(bases, ["C:", "c:", "D:", "d:"]);
}

// Names, the name check and new-file writing of `screenshot_files.rs`.

use super::*;

fn time() -> LocalTime {
    LocalTime { year: 2026, month: 12, day: 2, hour: 14, minute: 5, second: 33 }
}

#[test]
fn names_follow_the_pattern() {
    let base = base_name(&time());
    assert_eq!(base, "Backstage Screenshot 2026-12-02 at 14.05.33");
    assert_eq!(file_name(&base, 1), "Backstage Screenshot 2026-12-02 at 14.05.33.png");
    assert_eq!(file_name(&base, 2), "Backstage Screenshot 2026-12-02 at 14.05.33 (2).png");
}

#[test]
fn every_name_the_app_makes_passes_the_check() {
    let base = base_name(&time());
    for n in [1, 2, 9, 10, 9_999] {
        assert!(is_app_screenshot_name(&file_name(&base, n)), "{}", file_name(&base, n));
    }
}

#[test]
fn other_names_fail_the_check() {
    for name in [
        "",
        "photo.png",
        "Backstage Screenshot.png",
        "Backstage Screenshot 2026-12-02 at 14.05.33.jpg",
        "Backstage Screenshot 2026-12-02 at 14.05.33.png.exe",
        "backstage screenshot 2026-12-02 at 14.05.33.png",
        "Backstage Screenshot 2026-12-02 at 14.05.3x.png",
        "Backstage Screenshot 2026-12-02 at 14:05:33.png",
        "Backstage Screenshot 2026-12-02 at 14.05.33 (1).png",
        "Backstage Screenshot 2026-12-02 at 14.05.33 (02).png",
        "Backstage Screenshot 2026-12-02 at 14.05.33 (10000).png",
        "Backstage Screenshot 2026-12-02 at 14.05.33 ().png",
        "Backstage Screenshot 2026-12-02 at 14.05.33 (2)x.png",
        "Backstage Screenshot 2026-12-02 at 14.05.33/../x.png",
        "Backstage Screenshot 2026-12-\u{e9}2 at 14.05.33.png",
    ] {
        assert!(!is_app_screenshot_name(name), "{name}");
    }
}

#[test]
fn write_new_file_never_overwrites() {
    let folder = tempfile::tempdir().unwrap();
    let base = base_name(&time());
    let first = write_new_file(folder.path(), &base, b"one").unwrap();
    let second = write_new_file(folder.path(), &base, b"two").unwrap();
    let third = write_new_file(folder.path(), &base, b"three").unwrap();
    assert_eq!(first.file_name().unwrap().to_str().unwrap(), file_name(&base, 1));
    assert_eq!(second.file_name().unwrap().to_str().unwrap(), file_name(&base, 2));
    assert_eq!(third.file_name().unwrap().to_str().unwrap(), file_name(&base, 3));
    assert_eq!(std::fs::read(&first).unwrap(), b"one");
    assert_eq!(std::fs::read(&second).unwrap(), b"two");
}

#[test]
fn write_new_file_reports_a_missing_folder() {
    let folder = tempfile::tempdir().unwrap();
    let missing = folder.path().join("missing");
    assert!(write_new_file(&missing, "Backstage Screenshot x", b"one").is_err());
}

#[test]
fn folder_setting_must_be_a_full_path() {
    assert!(checked_folder_setting("relative/folder").is_err());
    assert!(checked_folder_setting("").is_err());
    assert!(checked_folder_setting("C:\\a\0b").is_err());
    let absolute = std::env::temp_dir();
    assert!(checked_folder_setting(absolute.to_str().unwrap()).is_ok());
}

#[test]
fn local_now_is_a_plausible_time() {
    let now = local_now();
    assert!(now.year >= 2024);
    assert!((1..=12).contains(&now.month));
    assert!((1..=31).contains(&now.day));
    assert!(now.hour <= 23 && now.minute <= 59 && now.second <= 60);
    assert!(is_app_screenshot_name(&file_name(&base_name(&now), 1)));
}

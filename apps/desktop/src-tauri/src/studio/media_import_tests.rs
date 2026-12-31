//! Tests of what the start deletes after an import that was cut short.

use super::clear_cut_short_imports;
use std::path::{Path, PathBuf};

/// A folder in `recordings` with these files in it.
fn project(app_data: &Path, id: &str, files: &[&str]) -> PathBuf {
    let dir = app_data.join("recordings").join(id);
    std::fs::create_dir_all(&dir).unwrap();
    for file in files {
        std::fs::write(dir.join(file), b"data").unwrap();
    }
    dir
}

#[test]
fn deletes_the_copies_of_dropped_files() {
    let app_data = tempfile::tempdir().unwrap();
    let work = app_data.path().join("studio-import");
    std::fs::create_dir_all(work.join("design")).unwrap();
    std::fs::write(work.join("copy.mp4"), b"data").unwrap();
    std::fs::write(work.join("design").join("1.png"), b"data").unwrap();

    clear_cut_short_imports(app_data.path());

    assert!(!work.exists());
    assert!(app_data.path().exists());
}

#[test]
fn deletes_projects_that_are_only_half_made() {
    let app_data = tempfile::tempdir().unwrap();
    let video = project(app_data.path(), "video", &["display.mp4.part"]);
    let stills = project(app_data.path(), "stills", &["display.mp4.part", "stills.ffconcat"]);

    clear_cut_short_imports(app_data.path());

    assert!(!video.exists());
    assert!(!stills.exists());
}

#[test]
fn keeps_every_other_project() {
    let app_data = tempfile::tempdir().unwrap();
    let kept = [
        project(app_data.path(), "finished", &["display.mp4", "project.json"]),
        project(app_data.path(), "lost-take", &["display.mp4.part", "recording.json"]),
        project(app_data.path(), "segments", &["display.mp4.part", "segment-0.mp4"]),
        project(app_data.path(), "saved", &["display.mp4.part", "project.json"]),
        project(app_data.path(), "not-listed", &["display.mp4"]),
        project(app_data.path(), "empty", &[]),
    ];

    clear_cut_short_imports(app_data.path());

    for dir in kept {
        assert!(dir.exists(), "{} was deleted", dir.display());
    }
}

#[test]
fn does_nothing_when_there_is_nothing() {
    let app_data = tempfile::tempdir().unwrap();
    clear_cut_short_imports(app_data.path());
    assert!(app_data.path().exists());
}

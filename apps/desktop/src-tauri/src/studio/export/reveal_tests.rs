//! Tests of what may be shown in the file manager.

use super::is_revealable_path;
use std::path::PathBuf;

#[cfg(windows)]
const ROOT: &str = "C:\\Videos";
#[cfg(not(windows))]
const ROOT: &str = "/home/user/Videos";

#[test]
fn accepts_export_files_only() {
    let root = PathBuf::from(ROOT);
    assert!(is_revealable_path(&root.join("clip.mp4")));
    assert!(is_revealable_path(&root.join("clip.WEBM")));
    assert!(is_revealable_path(&root.join("clip.gif")));
    assert!(!is_revealable_path(&root.join("tool.exe")));
    assert!(!is_revealable_path(&root.join("notes")));
    assert!(!is_revealable_path(&root.join("..").join("clip.mp4")));
    assert!(!is_revealable_path(&PathBuf::from("clip.mp4")));
}

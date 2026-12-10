//! The app's own folders (data, local data, cache and config). The window can
//! write files into parts of them, so a program that runs from there could be
//! one the page put there.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

fn app_folders(app: &AppHandle) -> Vec<PathBuf> {
    let paths = app.path();
    [paths.app_data_dir(), paths.app_local_data_dir(), paths.app_cache_dir(), paths.app_config_dir()]
        .into_iter()
        .filter_map(Result::ok)
        .collect()
}

/// `path` with links and short names resolved, or as given when it does not
/// exist.
fn resolved(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// Whether `path`, links resolved, is one of `folders` or inside one.
fn is_inside(path: &Path, folders: &[PathBuf]) -> bool {
    let path = resolved(path);
    folders.iter().any(|folder| path.starts_with(resolved(folder)))
}

/// Whether `path` is inside one of the app's own folders.
pub(crate) fn is_inside_app_folders(app: &AppHandle, path: &Path) -> bool {
    is_inside(path, &app_folders(app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_in_the_app_folders_is_found_through_any_path() {
        let root = tempfile::tempdir().expect("temp dir");
        let app_data = root.path().join("com.backstage.desktop");
        let program = app_data.join("recordings").join("p1").join("ffmpeg.exe");
        std::fs::create_dir_all(program.parent().expect("parent")).expect("folder");
        std::fs::write(&program, b"x").expect("program");
        let folders = [app_data.clone()];

        assert!(is_inside(&program, &folders));
        let roundabout = app_data.join("recordings").join(".").join("p1").join("ffmpeg.exe");
        assert!(is_inside(&roundabout, &folders));
        assert!(is_inside(&program.canonicalize().expect("canonical"), &folders));

        let outside = root.path().join("tools").join("ffmpeg.exe");
        std::fs::create_dir_all(outside.parent().expect("parent")).expect("folder");
        std::fs::write(&outside, b"x").expect("program");
        assert!(!is_inside(&outside, &folders));
        assert!(!is_inside(&root.path().join("com.backstage.desktop-old").join("ffmpeg.exe"), &folders));
    }
}

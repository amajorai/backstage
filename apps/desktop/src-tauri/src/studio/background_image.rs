//! Moves the background image of an old project into its project folder.
//!
//! Projects saved by 2.0.9 or earlier keep the absolute path of a background
//! image the user picked then, anywhere on disk. The window's file access
//! reaches only the app's own folders and what the user picks in this run,
//! so the copy is made here. Only an image file is copied: its name must end
//! in an image extension and its whole header must be that kind of image
//! (`image_header`). A file in a folder the window is denied is never read,
//! and an earlier copy is kept as it is.

use std::io::{Read, Write};
use std::path::Path;

use serde::Deserialize;
use tauri::{AppHandle, Manager};

use super::{project_dir_from_webview, require_absolute_file, validate_file_name, StudioError, StudioResult};

/// Prefix of a background image copied into a project folder (the same as
/// `BACKGROUND_IMAGE_PREFIX` in `studio/lib/background-image.ts`).
const BACKGROUND_IMAGE_PREFIX: &str = "background-";
const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp"];
/// Larger files are not taken as a background image.
const MAX_IMAGE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AdoptImageArgs {
    pub project_dir: String,
    pub source_path: String,
    /// File name of the copy in the project folder.
    pub name: String,
}

#[tauri::command]
pub async fn studio_adopt_background_image(app: AppHandle, args: AdoptImageArgs) -> StudioResult<()> {
    let dir = project_dir_from_webview(&app, &args.project_dir)?;
    let name = copy_name(&args.name)?.to_string();
    let home = app.path().home_dir()?;
    let app_data = super::app_data_dir(&app)?;
    let source = args.source_path;
    tauri::async_runtime::spawn_blocking(move || adopt(&dir.join(name), &source, &home, &app_data))
        .await
        .map_err(|e| StudioError::new(format!("The background image could not be copied: {e}")))?
}

/// A name `background-<...>.<image extension>` without folders.
fn copy_name(name: &str) -> StudioResult<&str> {
    let name = validate_file_name(name)?;
    let extension = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !name.starts_with(BACKGROUND_IMAGE_PREFIX) || !IMAGE_EXTENSIONS.contains(&extension.as_str()) {
        return Err(StudioError::new("That is not the name of a background image copy."));
    }
    Ok(name)
}

/// Copies `source` to `target` unless `target` is already there.
fn adopt(target: &Path, source: &str, home: &Path, app_data: &Path) -> StudioResult<()> {
    if std::fs::symlink_metadata(target).is_ok() {
        return Ok(());
    }
    let source = std::fs::canonicalize(require_absolute_file(source)?)?;
    if crate::protected_paths::denied_to_window(home, app_data, &source) {
        return Err(StudioError::new("Backstage does not read files in that folder."));
    }
    let bytes = read_image(&source)?;
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(target)?;
    file.write_all(&bytes)?;
    Ok(())
}

/// The bytes of an image file of at most `MAX_IMAGE_BYTES`.
fn read_image(path: &Path) -> StudioResult<Vec<u8>> {
    let mut bytes = Vec::new();
    std::fs::File::open(path)?.take(MAX_IMAGE_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(StudioError::new("The background image is too large."));
    }
    if !is_image(path, &bytes) {
        return Err(StudioError::new("The background image is not a PNG, JPEG, WebP, GIF or BMP file."));
    }
    Ok(bytes)
}

/// Whether `path` has an image extension and `bytes`, the whole file, are
/// that kind of image by their full header (`image_header`).
fn is_image(path: &Path, bytes: &[u8]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .and_then(|extension| crate::image_header::kind_matching_extension(bytes, extension))
        .is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    const JPEG: &[u8] = &[0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];

    #[test]
    fn only_a_background_copy_name_is_taken() {
        assert!(copy_name("background-0a1b2c3d4e5f-Beach-day.jpg").is_ok());
        assert!(copy_name("background-0a1b2c3d4e5f.PNG").is_ok());
        for refused in ["display.mp4", "background-x.exe", "background-x", "../background-x.png", "poster.png"] {
            assert!(copy_name(refused).is_err(), "{refused}");
        }
    }

    #[test]
    fn only_image_bytes_count_as_an_image() {
        let jpg = Path::new("/p/beach.JPG");
        assert!(is_image(jpg, JPEG));
        // The name must say image, and the header must be that image.
        assert!(!is_image(Path::new("/p/beach"), JPEG));
        assert!(!is_image(Path::new("/p/beach.png"), JPEG));
        assert!(!is_image(Path::new("/p/notes.bmp"), b"BM not really a bitmap"));
        assert!(!is_image(jpg, b"-----BEGIN OPENSSH PRIVATE KEY-----"));
        assert!(!is_image(jpg, b""));
    }

    #[test]
    fn an_image_is_copied_once_and_a_key_never() {
        let root = tempfile::tempdir().expect("temp dir");
        let home = root.path().join("home");
        let app_data = root.path().join("app-data");
        let project = app_data.join("recordings").join("p1");
        std::fs::create_dir_all(&project).expect("project");
        std::fs::create_dir_all(home.join("Pictures")).expect("pictures");
        std::fs::create_dir_all(home.join(".ssh")).expect("ssh");
        let picture = home.join("Pictures").join("beach.jpg");
        std::fs::write(&picture, JPEG).expect("picture");
        let target = project.join("background-1-beach.jpg");

        adopt(&target, &picture.to_string_lossy(), &home, &app_data).expect("copied");
        assert_eq!(std::fs::read(&target).expect("copy"), JPEG);
        // An earlier copy stays, even when the source is gone.
        std::fs::remove_file(&picture).expect("removed");
        adopt(&target, &picture.to_string_lossy(), &home, &app_data).expect("kept");
        assert_eq!(std::fs::read(&target).expect("copy"), JPEG);

        // A JPEG named like a key in a secret folder is refused there.
        let key = home.join(".ssh").join("id_ed25519.jpg");
        std::fs::write(&key, JPEG).expect("key");
        let other = project.join("background-2-key.jpg");
        assert!(adopt(&other, &key.to_string_lossy(), &home, &app_data).is_err());
        let text = home.join("Pictures").join("notes.jpg");
        std::fs::write(&text, b"not an image").expect("text");
        assert!(adopt(&other, &text.to_string_lossy(), &home, &app_data).is_err());
        assert!(!other.exists());
    }
}

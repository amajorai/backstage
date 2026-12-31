//! Writes the finished file of an export: a page, an image, a GIF or an MP4.
//!
//! A file the user picked in the save dialog may hold an older export. The
//! new one goes into a temporary file next to it and takes its place only when
//! all of it is on the disk, so a full disk or a failed write leaves the old
//! file as it was. The page cannot do that itself: the save dialog opens up
//! the picked file only, not the folder it is in.

use std::fs::File;
use std::io::{Error, ErrorKind, Write};
use std::path::{Component, Path, PathBuf};

use tauri::AppHandle;

/// The file as the page names it, and whether it may replace one that is
/// there. A header holds plain ASCII only, so both come as a query string.
fn parse_target(text: &str) -> Result<(PathBuf, bool), String> {
    let invalid = || "The place to save the export is not a valid file path.".to_string();
    let query = tauri::Url::parse(&format!("export:?{text}")).map_err(|_| invalid())?;
    let mut path = PathBuf::new();
    let mut replace = false;
    for (name, value) in query.query_pairs() {
        match &*name {
            "path" => path = PathBuf::from(value.into_owned()),
            "replace" => replace = value == "true",
            _ => {}
        }
    }
    let goes_up = path.components().any(|part| matches!(part, Component::ParentDir));
    if !path.is_absolute() || goes_up || path.file_name().is_none() {
        return Err(invalid());
    }
    Ok((path, replace))
}

/// The file a link points at. Writing used to follow links; putting a new
/// file in place would replace the link itself.
fn behind_link(path: &Path) -> PathBuf {
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => std::fs::canonicalize(path).unwrap_or_else(|_| path.into()),
        _ => path.into(),
    }
}

fn write_error(error: &Error) -> String {
    match error.kind() {
        ErrorKind::StorageFull => "The disk is full. Free up some space and try again.".into(),
        _ => format!("The file could not be written: {error}"),
    }
}

fn name_of(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// Puts a new file at `path`, in the place of one that is there. The old file
/// stays as it was until the new one is complete, and the temporary file is
/// removed when anything fails.
fn replace_file(path: &Path, fill: impl FnOnce(&mut File) -> std::io::Result<()>) -> Result<(), String> {
    let not_replaced = |why: &str| format!("\"{}\" could not be replaced. {why}", name_of(path));
    let old = std::fs::metadata(path).ok().map(|meta| meta.permissions());
    if old.as_ref().is_some_and(|permissions| permissions.readonly()) {
        return Err(not_replaced("It is read-only."));
    }
    let folder = path.parent().ok_or("The place to save the export is not a valid file path.")?;
    let mut builder = tempfile::Builder::new();
    builder.prefix(".backstage-export-").suffix(".part");
    #[cfg(unix)]
    {
        // Without this only the user could read the file. The system still
        // takes away what its umask says, as for any new file.
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o666));
    }
    let mut temporary = builder.tempfile_in(folder).map_err(|error| write_error(&error))?;
    fill(temporary.as_file_mut()).map_err(|error| write_error(&error))?;
    #[cfg(unix)]
    if let Some(permissions) = old {
        let _ = temporary.as_file().set_permissions(permissions);
    }
    temporary.as_file().sync_all().map_err(|error| write_error(&error))?;
    temporary
        .persist(path)
        .map_err(|failed| not_replaced(&format!("It may be open in another app ({}).", failed.error)))?;
    Ok(())
}

/// Makes a file that is not there yet. One that came there meanwhile is an
/// error, never replaced. A file that could not be completed is removed.
fn create_file(path: &Path, fill: impl FnOnce(&mut File) -> std::io::Result<()>) -> Result<(), String> {
    let mut file = File::options().write(true).create_new(true).open(path).map_err(|error| match error.kind() {
        ErrorKind::AlreadyExists => format!("There is already a file named \"{}\" in that folder.", name_of(path)),
        _ => write_error(&error),
    })?;
    if let Err(error) = fill(&mut file) {
        // Windows removes a file only after it is closed.
        drop(file);
        let _ = std::fs::remove_file(path);
        return Err(write_error(&error));
    }
    Ok(())
}

/// Writes the bytes in the body to the file in the `x-target` header. Only a
/// file from the save dialog or in a picked folder, the same as for the file
/// system plugin.
#[tauri::command]
pub async fn write_export(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;

    let target = crate::studio::header_value(&request, "x-target").map_err(|error| error.to_string())?;
    let bytes = crate::studio::body_bytes(&request).map_err(|error| error.to_string())?;
    // The request is not needed any more; only owned data crosses an await.
    drop(request);
    let (path, replace) = parse_target(&target)?;
    if !app.try_fs_scope().is_some_and(|scope| scope.is_allowed(&path)) {
        return Err("Choose where to save the export in the save dialog.".into());
    }
    let real = behind_link(&path);
    for place in [&path, &real] {
        crate::protected_paths::refuse_denied_path(&app, place, "Backstage does not save exports in that folder.")?;
    }
    tauri::async_runtime::spawn_blocking(move || {
        if replace {
            replace_file(&real, |file| file.write_all(&bytes))
        } else {
            create_file(&path, |file| file.write_all(&bytes))
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The disk fills up after the first bytes.
    fn half_written(file: &mut File) -> std::io::Result<()> {
        file.write_all(b"half")?;
        Err(ErrorKind::StorageFull.into())
    }

    fn names_in(folder: &Path) -> Vec<String> {
        std::fs::read_dir(folder).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect()
    }

    #[test]
    fn a_failed_write_leaves_the_old_file_and_nothing_else() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("Design.gif");
        std::fs::write(&file, "old").unwrap();
        let error = replace_file(&file, half_written).unwrap_err();
        assert!(error.contains("disk is full"), "{error}");
        assert_eq!(std::fs::read(&file).unwrap(), b"old");
        assert_eq!(names_in(root.path()), ["Design.gif"]);
    }

    #[test]
    fn a_complete_write_replaces_the_old_file() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("Design.gif");
        for text in ["a longer first one", "second"] {
            replace_file(&file, |out| out.write_all(text.as_bytes())).unwrap();
            assert_eq!(std::fs::read_to_string(&file).unwrap(), text);
            assert_eq!(names_in(root.path()), ["Design.gif"]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_replaced_file_keeps_its_link_and_its_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let (file, link) = (root.path().join("real.png"), root.path().join("link.png"));
        std::fs::write(&file, "old").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o640)).unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        replace_file(&behind_link(&link), |out| out.write_all(b"new")).unwrap();
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read(&file).unwrap(), b"new");
        assert_eq!(std::fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o640);
    }

    #[test]
    fn a_new_file_never_replaces_one_and_leaves_no_half() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("Deck_page_01.png");
        assert!(create_file(&file, half_written).is_err());
        assert!(names_in(root.path()).is_empty());
        create_file(&file, |out| out.write_all(b"mine")).unwrap();
        let error = create_file(&file, |out| out.write_all(b"other")).unwrap_err();
        assert!(error.contains("already a file named \"Deck_page_01.png\""), "{error}");
        assert_eq!(std::fs::read(&file).unwrap(), b"mine");
    }

    #[test]
    fn the_target_is_read_as_the_page_writes_it() {
        // As `URLSearchParams` writes "Büro & Co+1.png"
        let name = "B%C3%BCro+%26+Co%2B1.png";
        let (folder, start) = if cfg!(windows) { ("C%3A%5Cout%5C", "C:\\out\\") } else { ("%2Fout%2F", "/out/") };
        let wanted = PathBuf::from(format!("{start}Büro & Co+1.png"));
        assert_eq!(parse_target(&format!("path={folder}{name}&replace=true")), Ok((wanted.clone(), true)));
        assert_eq!(parse_target(&format!("path={folder}{name}&replace=false")), Ok((wanted, false)));
        for refused in ["", "replace=true", "path=Design.png", &format!("path={folder}..%2FDesign.png")] {
            assert!(parse_target(refused).is_err(), "{refused}");
        }
    }
}

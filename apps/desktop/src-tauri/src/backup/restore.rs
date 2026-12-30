//! Puts a backup back. All of it is unpacked and checked in a folder beside
//! the data before the first file is replaced; then the files are renamed
//! into place, not copied. So a restore needs room for the unpacked backup
//! once, next to the data it replaces.

use std::fs::File;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

use tempfile::TempDir;

use super::{archive, copy, is_left_behind, safe_name, space, CopyError, Folders, COPY_BUFFER, GALLERY, MANIFEST, SETTINGS};

pub(super) const STAGE_PREFIX: &str = ".backstage-restore-";
/// Room on top of the files: a small file takes a whole block on the disk.
const SPARE: u64 = 64 * 1024 * 1024;
const BLOCK: u64 = 4096;

fn reject_destination_links(root: &Path, relative: &Path) -> Result<(), String> {
    let mut current = root.to_path_buf();
    for component in relative.components() {
        current.push(component.as_os_str());
        match std::fs::symlink_metadata(&current) {
            Ok(meta) if meta.file_type().is_symlink() => {
                return Err(format!(
                    "\"{}\" in the app folder is a link, so nothing can be restored there. Replace it with a real folder and try again.",
                    component.as_os_str().to_string_lossy()
                ))
            }
            Ok(_) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    Ok(())
}

/// Removes what a restore left when the computer went down in the middle of
/// it. That can be as large as the whole library.
fn remove_old_stages(folder: &Path) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
        if is_folder && entry.file_name().to_string_lossy().starts_with(STAGE_PREFIX) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// A folder files go to, with the folder they wait in until all are checked.
/// Both are on one disk, so a file moves in one step. A wipe uses it the
/// other way round.
pub(super) struct Place {
    pub folder: PathBuf,
    pub stage: TempDir,
}

impl Place {
    pub fn new(folder: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
        remove_old_stages(folder);
        let stage = tempfile::Builder::new()
            .prefix(STAGE_PREFIX)
            .tempdir_in(folder)
            .map_err(|e| space::write_error(folder, &e))?;
        Ok(Self { folder: folder.to_path_buf(), stage })
    }
}

/// The settings of a backup without its coding agents: those are programs to
/// run, and a backup from somebody else could name any.
fn without_agents(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut settings: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| "Backup settings are corrupt")?;
    let object = settings.as_object_mut().ok_or("Backup settings must be an object")?;
    object.insert("acp_agents".into(), serde_json::json!([]));
    object.insert("acp_text_gen_agent_id".into(), serde_json::Value::Null);
    serde_json::to_vec(&settings).map_err(|e| e.to_string())
}

/// `progress` gets the work done, all work and the file. Unpacking counts by
/// bytes, moving a file into place as one.
pub(super) fn restore(path: &Path, folders: &Folders, mut progress: impl FnMut(u64, u64, &str)) -> Result<(), String> {
    let archive::Backup { mut archive, files: count, bytes: needed } = archive::open(path)?;
    let total = needed + count;
    // The gallery is in a folder of its own only on Linux.
    let mut places = vec![Place::new(&folders.data)?];
    if folders.gallery != folders.data {
        places.push(Place::new(&folders.gallery)?);
    }
    let gallery_place = places.len() - 1;
    let room = needed.saturating_add(count * BLOCK).saturating_add(SPARE);
    space::require(&folders.data, room, "Restoring this backup")?;

    let mut buffer = vec![0; COPY_BUFFER];
    let mut done = 0u64;
    let mut files = Vec::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|e| format!("The backup is damaged: {e}"))?;
        let name = entry.name().map_err(|e| e.to_string())?.trim_end_matches('/').to_string();
        let relative = safe_name(&name)?;
        let place = if name == GALLERY { gallery_place } else { 0 };
        let Place { folder, stage } = &places[place];
        // An empty folder is not restored: each is made for the files in it.
        if entry.is_dir() || is_left_behind(&name) {
            continue;
        }
        reject_destination_links(folder, &relative)?;
        let temporary = index.to_string();
        let staged = stage.path().join(&temporary);
        let failed = |error: std::io::Error| space::write_error(folder, &error);
        let mut file = File::create(&staged).map_err(failed)?;
        // One byte more than declared is enough to know that it is a lie.
        let declared = entry.size();
        let actual = copy(&mut (&mut entry).take(declared.saturating_add(1)), &mut file, &mut buffer, |bytes| {
            if name != MANIFEST {
                done += bytes;
                progress(done.min(needed), total, &name);
            }
        })
        .map_err(|error| match error {
            CopyError::Read(error) => format!("\"{name}\" in the backup is damaged: {error}"),
            CopyError::Write(error) => failed(error),
        })?;
        if actual != declared {
            return Err(format!("\"{name}\" in the backup is damaged: its size is not the one it should have."));
        }
        if name == MANIFEST {
            archive::parse_manifest(&std::fs::read(&staged).map_err(|e| e.to_string())?)?;
            continue;
        }
        if name == SETTINGS {
            let settings = without_agents(&std::fs::read(&staged).map_err(|e| e.to_string())?)?;
            drop(file);
            std::fs::write(&staged, settings).map_err(failed)?;
            file = File::options().write(true).open(&staged).map_err(failed)?;
        }
        file.sync_all().map_err(failed)?;
        files.push((place, relative, temporary));
    }

    let open = |folder: &Path| {
        cap_std::fs::Dir::open_ambient_dir(folder, cap_std::ambient_authority()).map_err(|e| e.to_string())
    };
    let mut handles = Vec::new();
    for place in &places {
        handles.push((open(&place.folder)?, open(place.stage.path())?));
    }
    for (index, (place, relative, temporary)) in files.iter().enumerate() {
        let (root, staged) = &handles[*place];
        reject_destination_links(&places[*place].folder, relative)?;
        let parent = relative.parent().filter(|p| !p.as_os_str().is_empty());
        let output = if let Some(parent) = parent {
            root.create_dir_all(parent).map_err(|e| e.to_string())?;
            root.open_dir(parent).map_err(|e| e.to_string())?
        } else {
            root.try_clone().map_err(|e| e.to_string())?
        };
        let file_name = relative.file_name().ok_or("Missing backup filename")?;
        staged.rename(temporary, &output, file_name).map_err(|e| e.to_string())?;
        progress(needed + index as u64 + 1, total, &relative.to_string_lossy());
    }
    // The log files of the database that was replaced.
    if files.iter().any(|(_, relative, _)| relative == Path::new(GALLERY)) {
        for name in ["gallery.db-wal", "gallery.db-shm"] {
            match handles[gallery_place].0.remove_file(name) {
                Ok(()) => {}
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(error.to_string()),
            }
        }
    }
    Ok(())
}

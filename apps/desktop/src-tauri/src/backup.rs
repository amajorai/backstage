//! The full backup: one ZIP file with the user's projects, recordings and
//! settings (`export`), putting it back (`restore`), and deleting them (`wipe`).
//!
//! What a backup holds is decided here, by `FILES` and `DIRS`: the export
//! writes what they name and the restore refuses anything else. Keys
//! (`secure_storage`), `private` and downloaded models are in neither list.
//! Every written file passes the checks of the restore (`archive::open`)
//! before it gets its name, so a finished backup can always be restored.

use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

mod archive;
pub mod commands;
mod export;
mod replace;
mod restore;
mod space;
mod wipe;

#[cfg(test)]
#[path = "backup_tests.rs"]
mod tests;

const MAX_MANIFEST: u64 = 64 * 1024;
const MAX_LICENSE: u64 = 1024 * 1024;
/// Files that are read into memory as a whole.
const MAX_SETTINGS: u64 = 16 * 1024 * 1024;
const GALLERY: &str = "gallery.db";
const SETTINGS: &str = "settings.json";
const LICENSE: &str = "license.json";
const MANIFEST: &str = "manifest.json";
const RECORDINGS: &str = "recordings";
/// The search index (`embeddings.db*`) was part of backups up to 2.0.23. It
/// is still accepted, but neither written nor restored: `is_left_behind`.
const FILES: &[&str] = &[
    "gallery.db",
    "embeddings.db",
    "embeddings.db-wal",
    "embeddings.db-shm",
    "settings.json",
    "license.json",
    "presets.json",
    "manifest.json",
];
const DIRS: &[&str] = &[
    "thumbnails",
    "trash",
    "revisions",
    "recovery",
    "ai-projects",
    "preset-images",
    "recordings",
];

/// Where the backed up data is. `gallery.db` has its own folder because the
/// database plugin keeps it in the config folder, which on Linux is not the
/// data folder.
#[derive(Clone, Debug)]
pub(crate) struct Folders {
    pub data: PathBuf,
    pub gallery: PathBuf,
}

impl Folders {
    /// The folder of a top level file or folder of the backup.
    fn of(&self, name: &str) -> &Path {
        if name == GALLERY {
            &self.gallery
        } else {
            &self.data
        }
    }
}

fn safe_name(name: &str) -> Result<PathBuf, String> {
    if name.is_empty() || name.len() > 1024 || name.contains(['\\', ':']) || name.chars().any(char::is_control) {
        return Err("Invalid backup filename".into());
    }
    let path = Path::new(name);
    for segment in name.split('/') {
        let stem = segment.split('.').next().unwrap_or_default().to_ascii_uppercase();
        let numbered = stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit();
        if segment.ends_with(['.', ' ']) || ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || numbered {
            return Err("Backup contains an invalid platform filename".into());
        }
    }
    if path.components().any(|part| !matches!(part, Component::Normal(_)))
        || name.split('/').any(|part| part == "." || part == ".." || part.is_empty())
    {
        return Err("Backup paths must stay within application data".into());
    }
    let first = name.split('/').next().unwrap_or_default();
    if !(FILES.contains(&name) || DIRS.contains(&first)) {
        return Err("Backup contains unsupported application data".into());
    }
    Ok(path.to_path_buf())
}

/// Accepted in a backup, but not taken over: the search index is built again
/// on each computer, and a database never gets another one's log files.
fn is_left_behind(name: &str) -> bool {
    name == "embeddings.db" || name.ends_with(".db-wal") || name.ends_with(".db-shm")
}

/// The most bytes a file may have that is read into memory. The others are
/// bounded by the free disk space and the ratio check in `archive`.
fn entry_limit(name: &str) -> Option<u64> {
    match name {
        MANIFEST => Some(MAX_MANIFEST),
        LICENSE => Some(MAX_LICENSE),
        SETTINGS | "presets.json" => Some(MAX_SETTINGS),
        _ => None,
    }
}

const COPY_BUFFER: usize = 256 * 1024;

enum CopyError {
    Read(std::io::Error),
    Write(std::io::Error),
}

/// `std::io::copy` that tells which side failed and reports each piece.
fn copy(
    reader: &mut impl Read,
    writer: &mut impl Write,
    buffer: &mut [u8],
    mut on_bytes: impl FnMut(u64),
) -> Result<u64, CopyError> {
    let mut total = 0u64;
    loop {
        let count = match reader.read(buffer) {
            Ok(0) => return Ok(total),
            Ok(count) => count,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(CopyError::Read(error)),
        };
        writer.write_all(&buffer[..count]).map_err(CopyError::Write)?;
        total += count as u64;
        on_bytes(count as u64);
    }
}

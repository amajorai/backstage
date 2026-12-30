//! Opens a backup and checks all of it that can be checked without unpacking.
//! A backup can come from anywhere, so nothing in it is trusted.
//!
//! There is no fixed limit on the size: a library of recordings has none.
//! Three things bound a hostile file instead. The directory is measured
//! before anything is allocated for it, the unpacked size must fit the size
//! of the file (`MAX_RATIO`), and the restore checks the free disk space.

use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use zip::read::{ArchiveOffset, Config};
use zip::ZipArchive;

use super::{entry_limit, is_left_behind, safe_name, DIRS, MANIFEST, MAX_MANIFEST};

pub(super) const MAX_ENTRIES: u64 = 500_000;
pub(super) const MAX_DIRECTORY: u64 = 128 * 1024 * 1024;
/// Images and videos hardly shrink and project files shrink about tenfold,
/// so a backup that unpacks to more than this many times its size is a bomb.
const MAX_RATIO: u64 = 100;
/// Below this much, any ratio is fine.
pub(super) const RATIO_FREE: u64 = 1024 * 1024 * 1024;

const END: &[u8] = b"PK\x05\x06";
const END_SIZE: usize = 22;
const LOCATOR: &[u8] = b"PK\x06\x07";
const LOCATOR_SIZE: usize = 20;
const END64: &[u8] = b"PK\x06\x06";
const END64_SIZE: usize = 56;

pub(super) struct Backup {
    pub archive: ZipArchive<File>,
    /// Files the restore writes, and their unpacked size.
    pub files: u64,
    pub bytes: u64,
}

struct Directory {
    entries: u64,
    start: u64,
}

/// A little endian number of `size` bytes at `at`, which the caller checked.
fn number(bytes: &[u8], at: usize, size: usize) -> u64 {
    bytes[at..at + size].iter().rev().fold(0, |value, byte| value << 8 | u64::from(*byte))
}

/// Reads where the directory is and how large, from the end of the file. All
/// records must agree and stand back to back, so the ZIP crate finds the
/// directory that was measured here and no other.
fn directory(file: &mut File) -> Result<Directory, String> {
    let not_a_backup = || "This file is not a complete ZIP file, so it cannot be restored.".to_string();
    let length = file.metadata().map_err(|e| e.to_string())?.len();
    // The end record with the longest comment, and the ZIP64 records before it.
    let tail_length = length.min((END_SIZE + LOCATOR_SIZE + END64_SIZE + usize::from(u16::MAX)) as u64);
    file.seek(SeekFrom::End(-(tail_length as i64))).map_err(|e| e.to_string())?;
    let mut tail = vec![0; tail_length as usize];
    file.read_exact(&mut tail).map_err(|e| e.to_string())?;
    let end = tail.windows(END.len()).rposition(|bytes| bytes == END).ok_or_else(not_a_backup)?;
    if end + END_SIZE > tail.len() || end + END_SIZE + number(&tail, end + 20, 2) as usize != tail.len() {
        return Err(not_a_backup());
    }
    let spanned = || "This backup is split over several files, which Backstage cannot restore.".to_string();
    let entries = number(&tail, end + 10, 2);
    if number(&tail, end + 4, 4) != 0 || number(&tail, end + 8, 2) != entries {
        return Err(spanned());
    }
    let (size, start) = (number(&tail, end + 12, 4), number(&tail, end + 16, 4));
    let has_locator = end >= LOCATOR_SIZE && tail[end - LOCATOR_SIZE..].starts_with(LOCATOR);
    let (entries, size, start, record) = if has_locator {
        let locator = end - LOCATOR_SIZE;
        let record = locator.checked_sub(END64_SIZE).ok_or_else(not_a_backup)?;
        let position = length - tail_length + record as u64;
        // A reader looks at the ZIP64 record only when one of these is full.
        let is_used = entries == u64::from(u16::MAX) || size == u64::from(u32::MAX) || start == u64::from(u32::MAX);
        if !is_used || !tail[record..].starts_with(END64) || number(&tail, locator + 8, 8) != position {
            return Err(not_a_backup());
        }
        if number(&tail, locator + 4, 4) != 0
            || number(&tail, locator + 16, 4) > 1
            || number(&tail, record + 16, 8) != 0
            || number(&tail, record + 24, 8) != number(&tail, record + 32, 8)
        {
            return Err(spanned());
        }
        (number(&tail, record + 32, 8), number(&tail, record + 40, 8), number(&tail, record + 48, 8), position)
    } else {
        (entries, size, start, length - tail_length + end as u64)
    };
    if entries > MAX_ENTRIES || size > MAX_DIRECTORY {
        return Err("This backup has more files than Backstage can restore.".into());
    }
    if start.checked_add(size) != Some(record) {
        return Err(not_a_backup());
    }
    Ok(Directory { entries, start })
}

pub(super) fn open(path: &Path) -> Result<Backup, String> {
    let mut file = File::open(path).map_err(|e| format!("The backup cannot be opened: {e}"))?;
    let length = file.metadata().map_err(|e| e.to_string())?.len();
    let directory = directory(&mut file)?;
    file.rewind().map_err(|e| e.to_string())?;
    let config = Config { archive_offset: ArchiveOffset::Known(0) };
    let mut archive = ZipArchive::with_config(config, file).map_err(|e| format!("The backup is damaged: {e}"))?;
    if archive.has_duplicate_names() {
        return Err("Duplicate backup entry".into());
    }
    if archive.len() as u64 != directory.entries
        || archive.offset() != 0
        || archive.central_directory_start() != directory.start
    {
        return Err("The directory of the backup is damaged.".into());
    }
    let mut names = HashSet::new();
    let (mut total, mut files, mut bytes) = (0u64, 0u64, 0u64);
    for index in 0..archive.len() {
        let entry = archive.by_index(index).map_err(|e| format!("The backup is damaged: {e}"))?;
        let name = entry.name().map_err(|e| e.to_string())?;
        let name = name.trim_end_matches('/');
        safe_name(name)?;
        if !names.insert(name.to_string()) {
            return Err("Duplicate backup entry".into());
        }
        if entry.unix_mode().is_some_and(|mode| mode & 0o170000 == 0o120000) {
            return Err("Backup links are unsupported".into());
        }
        if !entry.is_dir() && DIRS.contains(&name) {
            return Err("Backup contains a file in place of a folder".into());
        }
        if entry_limit(name).is_some_and(|limit| entry.size() > limit) {
            return Err(format!("\"{name}\" in the backup is larger than it can be."));
        }
        total = total.checked_add(entry.size()).ok_or("Backup size overflow")?;
        if !entry.is_dir() && name != MANIFEST && !is_left_behind(name) {
            files += 1;
            bytes += entry.size();
        }
    }
    if total > length.saturating_mul(MAX_RATIO).saturating_add(RATIO_FREE) {
        return Err("This backup unpacks to far more than a real one does, so it is not restored.".into());
    }
    Ok(Backup { archive, files, bytes })
}

pub(super) fn parse_manifest(bytes: &[u8]) -> Result<serde_json::Value, String> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| "Backup manifest is corrupt")?;
    if !value.is_object() {
        return Err("Backup manifest must be an object".into());
    }
    Ok(value)
}

/// The manifest of a backup, or None in one from before there was a manifest.
pub(super) fn inspect_manifest(path: &Path) -> Result<Option<serde_json::Value>, String> {
    let mut archive = open(path)?.archive;
    let Ok(entry) = archive.by_name(MANIFEST) else {
        return Ok(None);
    };
    let mut bytes = Vec::new();
    entry.take(MAX_MANIFEST + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_MANIFEST {
        return Err("Backup manifest exceeds size limit".into());
    }
    parse_manifest(&bytes).map(Some)
}

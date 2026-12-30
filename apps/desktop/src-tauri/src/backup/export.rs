//! Writes the full backup. One file is read at a time and written straight
//! into the ZIP file, so the memory used does not grow with the library.

use std::fs::File;
use std::io::{BufWriter, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::backup::{Backup as DatabaseCopy, StepResult};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use super::{
    archive, copy, entry_limit, is_left_behind, safe_name, space, CopyError, Folders, COPY_BUFFER, DIRS, FILES,
    GALLERY, MANIFEST, MAX_MANIFEST, RECORDINGS, SETTINGS,
};

/// Files that are compressed already. Doing it again costs minutes and saves
/// nothing.
const STORED: &[&str] = &[
    "webp", "png", "jpg", "jpeg", "gif", "avif", "mp4", "m4v", "mov", "webm", "mkv", "ts", "m4a", "mp3", "aac",
    "ogg", "opus", "flac",
];
/// Half a file of a write or a recording that is still going on.
const TEMPORARY: &[&str] = &["tmp", "part"];
const COMPRESSION_LEVEL: i64 = 3;
/// From here on a file gets 64 bit sizes. Below 4 GiB, because a compressed
/// file can come out slightly larger than it went in.
const LARGE_FILE: u64 = 0xF000_0000;
/// Room for the ZIP directory, on top of the files.
const SPARE: u64 = 16 * 1024 * 1024;
const GALLERY_TRIES: u32 = 200;
const GALLERY_WAIT: Duration = Duration::from_millis(50);
const SETTINGS_TRIES: u32 = 5;
const SETTINGS_WAIT: Duration = Duration::from_millis(200);

/// What a backup does not hold although it is in the user's folders: links,
/// and names a restore would refuse.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct LeftOut {
    pub count: u64,
    /// One of them, to show.
    pub example: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Written {
    /// Size of the ZIP file.
    pub bytes: u64,
    pub left_out: LeftOut,
}

/// Roughly how large a backup gets, before compression.
#[derive(Debug, Serialize)]
pub struct BackupSize {
    pub total: u64,
    pub recordings: u64,
}

struct Planned {
    /// Path inside the ZIP file.
    name: String,
    path: PathBuf,
    size: u64,
}

#[derive(Default)]
struct Plan {
    files: Vec<Planned>,
    left_out: LeftOut,
}

impl Plan {
    fn leave_out(&mut self, name: &str) {
        self.left_out.count += 1;
        self.left_out.example.get_or_insert_with(|| name.to_string());
    }

    fn total(&self) -> u64 {
        self.files.iter().map(|file| file.size).sum()
    }
}

fn unreadable(name: &str, error: &std::io::Error) -> String {
    format!("\"{name}\" could not be read: {error}")
}

/// Lists what goes into the backup. A file that goes away meanwhile is no
/// error; one that is there and cannot be read is, or a backup could lack it
/// without a word.
fn plan(folders: &Folders) -> Result<Plan, String> {
    let mut plan = Plan::default();
    for name in FILES.iter().copied().filter(|name| *name != MANIFEST && !is_left_behind(name)) {
        let path = folders.of(name).join(name);
        match std::fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_file() && entry_limit(name).is_none_or(|limit| meta.len() <= limit) => {
                plan.files.push(Planned { name: name.to_string(), path, size: meta.len() });
            }
            Ok(_) => plan.leave_out(name),
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(unreadable(name, &error)),
        }
    }
    for name in DIRS.iter().copied() {
        let path = folders.of(name).join(name);
        match std::fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_dir() => add_folder(path, name.to_string(), &mut plan)?,
            Ok(_) => plan.leave_out(name),
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(unreadable(name, &error)),
        }
    }
    Ok(plan)
}

fn add_folder(path: PathBuf, name: String, plan: &mut Plan) -> Result<(), String> {
    let mut folders = vec![(path, name)];
    while let Some((folder, prefix)) = folders.pop() {
        let entries = match std::fs::read_dir(&folder) {
            Ok(entries) => entries,
            Err(error) if error.kind() == ErrorKind::NotFound => continue,
            Err(error) => return Err(unreadable(&prefix, &error)),
        };
        for entry in entries {
            let entry = entry.map_err(|error| unreadable(&prefix, &error))?;
            let file_name = entry.file_name();
            let name = format!("{prefix}/{}", file_name.to_string_lossy());
            // Says "link" for a link, whatever is behind it.
            let kind = entry.file_type().map_err(|error| unreadable(&name, &error))?;
            if kind.is_dir() {
                folders.push((entry.path(), name));
                continue;
            }
            if kind.is_file() && TEMPORARY.contains(&extension(&name).as_str()) {
                continue;
            }
            if !kind.is_file() || file_name.to_str().is_none() || safe_name(&name).is_err() {
                plan.leave_out(&name);
                continue;
            }
            match entry.metadata() {
                Ok(meta) => plan.files.push(Planned { name, path: entry.path(), size: meta.len() }),
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(unreadable(&name, &error)),
            }
        }
    }
    Ok(())
}

pub(super) fn size(folders: &Folders) -> Result<BackupSize, String> {
    let plan = plan(folders)?;
    let is_recording = |file: &&Planned| file.name.split('/').next() == Some(RECORDINGS);
    Ok(BackupSize {
        total: plan.total(),
        recordings: plan.files.iter().filter(is_recording).map(|file| file.size).sum(),
    })
}

fn extension(name: &str) -> String {
    Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase()
}

fn options(name: &str, size: u64) -> SimpleFileOptions {
    let options = SimpleFileOptions::default().large_file(size >= LARGE_FILE);
    if STORED.contains(&extension(name).as_str()) {
        options.compression_method(CompressionMethod::Stored)
    } else {
        options.compression_method(CompressionMethod::Deflated).compression_level(Some(COMPRESSION_LEVEL))
    }
}

/// Copies the database as it is at one moment, with what is still in its log
/// file. The app goes on using it.
fn copy_gallery(source: &Path, target: &Path) -> Result<(), String> {
    let run = || -> rusqlite::Result<bool> {
        let from = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        let mut to = Connection::open(target)?;
        let pages = DatabaseCopy::new(&from, &mut to)?;
        for _ in 0..GALLERY_TRIES {
            if matches!(pages.step(-1)?, StepResult::Done) {
                return Ok(true);
            }
            std::thread::sleep(GALLERY_WAIT);
        }
        Ok(false)
    };
    match run() {
        Ok(true) => Ok(()),
        Ok(false) => Err("The list of your projects is busy. Try again in a moment.".into()),
        Err(error) => Err(format!("The list of your projects could not be read: {error}")),
    }
}

/// The settings once they are whole: the app may be writing them right now,
/// and a restore refuses half a settings file.
fn read_settings(path: &Path) -> Option<Vec<u8>> {
    for attempt in 0..SETTINGS_TRIES {
        if attempt > 0 {
            std::thread::sleep(SETTINGS_WAIT);
        }
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        if serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(&bytes).is_ok() {
            return Some(bytes);
        }
    }
    None
}

/// Puts a steady copy of the two files that change while the app runs into
/// `scratch` and plans that instead.
fn settle(plan: &mut Plan, scratch: &Path) -> Result<(), String> {
    let failed = |error: std::io::Error| space::write_error(scratch, &error);
    let mut damaged = None;
    for (index, file) in plan.files.iter_mut().enumerate() {
        let steady = scratch.join(index.to_string());
        if file.name == GALLERY {
            copy_gallery(&file.path, &steady)?;
        } else if file.name == SETTINGS {
            let Some(bytes) = read_settings(&file.path) else {
                damaged = Some(index);
                continue;
            };
            std::fs::write(&steady, bytes).map_err(failed)?;
        } else {
            continue;
        }
        file.size = std::fs::metadata(&steady).map_err(failed)?.len();
        file.path = steady;
    }
    if let Some(index) = damaged {
        let file = plan.files.remove(index);
        plan.leave_out(&file.name);
    }
    Ok(())
}

/// Writes the backup to a temporary file next to `target` and gives it its
/// name when it is complete and checked. After an error `target` is what it
/// was before. `progress` gets the bytes done, all bytes and the file, or no
/// file once the last one is in.
pub(super) fn write(
    folders: &Folders,
    target: &Path,
    manifest: &serde_json::Value,
    mut progress: impl FnMut(u64, u64, &str),
) -> Result<Written, String> {
    let manifest = serde_json::to_vec_pretty(manifest).map_err(|e| e.to_string())?;
    if manifest.len() as u64 > MAX_MANIFEST {
        return Err("Backup manifest exceeds size limit".into());
    }
    archive::parse_manifest(&manifest)?;
    let parent = target.parent().ok_or("The place to save the backup is not a valid file path.")?;
    let mut plan = plan(folders)?;
    if plan.files.len() as u64 >= archive::MAX_ENTRIES {
        return Err(format!("There are more than {} files, which is more than a backup can hold.", archive::MAX_ENTRIES));
    }
    space::require(parent, plan.total().saturating_add(SPARE), "The backup")?;
    let scratch = tempfile::tempdir().map_err(|e| format!("The temporary folder cannot be used: {e}"))?;
    settle(&mut plan, scratch.path())?;
    let total = plan.total();

    let mut temporary = tempfile::Builder::new()
        .prefix(".backstage-backup-")
        .suffix(".part")
        .tempfile_in(parent)
        .map_err(|e| format!("Backstage cannot write to that folder: {e}"))?;
    let failed = |error: std::io::Error| space::write_error(parent, &error);
    let zip_failed = |error: zip::result::ZipError| failed(error.into());
    let mut zip = ZipWriter::new(BufWriter::with_capacity(1024 * 1024, temporary.as_file_mut()));
    zip.start_file(MANIFEST, options(MANIFEST, manifest.len() as u64)).map_err(zip_failed)?;
    zip.write_all(&manifest).map_err(failed)?;
    let mut buffer = vec![0; COPY_BUFFER];
    let mut done = 0u64;
    for file in &plan.files {
        progress(done, total, &file.name);
        match File::open(&file.path) {
            Ok(input) => {
                // Not more than its size now: a recording may still grow.
                let size = input.metadata().map_err(|e| unreadable(&file.name, &e))?.len();
                zip.start_file(file.name.as_str(), options(&file.name, size)).map_err(zip_failed)?;
                let mut copied = 0;
                copy(&mut input.take(size), &mut zip, &mut buffer, |bytes| {
                    copied += bytes;
                    progress(done + copied.min(file.size), total, &file.name);
                })
                .map_err(|error| match error {
                    CopyError::Read(error) => unreadable(&file.name, &error),
                    CopyError::Write(error) => failed(error),
                })?;
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(unreadable(&file.name, &error)),
        }
        done += file.size;
    }
    // No name: writing out and checking the whole file takes a moment.
    progress(total, total, "");
    let buffered = zip.finish().map_err(zip_failed)?;
    buffered.into_inner().map_err(|error| failed(error.into_error()))?;
    temporary.as_file().sync_all().map_err(failed)?;
    // A backup that cannot be restored must never look like one.
    archive::open(temporary.path()).map_err(|e| format!("The backup did not pass its check. {e}"))?;
    let bytes = temporary.as_file().metadata().map_err(failed)?.len();
    temporary.persist(target).map_err(|error| failed(error.error))?;
    Ok(Written { bytes, left_out: plan.left_out })
}

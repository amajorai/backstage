//! Tests of `backup`: what goes in comes back, large archives, and hostile
//! ones. None of them needs a large file; where only a size matters, the
//! records of a small ZIP file are edited to claim it. The disk space has its
//! own tests in `backup/space.rs`.

use super::archive::{self, inspect_manifest, MAX_DIRECTORY, MAX_ENTRIES, RATIO_FREE};
use super::commands::{check_target, save_dialog_names};
use super::export::{self, LeftOut};
use super::*;
use serde_json::json;
use std::fs;
use std::io::Cursor;
use tempfile::TempDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

#[path = "backup_agents_tests.rs"]
mod agents;
#[path = "backup_restore_tests.rs"]
mod restoring;

const DEFLATED: SimpleFileOptions = SimpleFileOptions::DEFAULT.compression_method(CompressionMethod::Deflated);

/// The app folders of one computer, and a folder for its backups.
struct Computer {
    root: TempDir,
    folders: Folders,
}

impl Computer {
    fn new() -> Self {
        Self::with_gallery_in("data")
    }

    fn with_gallery_in(gallery: &str) -> Self {
        let root = tempfile::tempdir().unwrap();
        for folder in ["data", gallery, "saved"] {
            fs::create_dir_all(root.path().join(folder)).unwrap();
        }
        let folders = Folders { data: root.path().join("data"), gallery: root.path().join(gallery) };
        Self { root, folders }
    }

    fn put(&self, name: &str, bytes: &[u8]) {
        let path = self.folders.data.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    fn read(&self, name: &str) -> Option<Vec<u8>> {
        fs::read(self.folders.data.join(name)).ok()
    }

    fn target(&self) -> PathBuf {
        self.root.path().join("saved").join("backup.zip")
    }

    fn save(&self) -> Result<export::Written, String> {
        let manifest = json!({ "schemaVersion": 1, "dataSchemaVersions": { "sqlite": 7 } });
        export::write(&self.folders, &self.target(), &manifest, |_, _, _| {})
    }

    fn restore(&self, backup: &Path) -> Result<(), String> {
        restore::restore(backup, &self.folders, |_, _, _| {})
    }

    /// A ZIP file somebody else made.
    fn foreign(&self, entries: &[(&str, &[u8])]) -> PathBuf {
        let path = self.root.path().join("foreign.zip");
        let mut zip = ZipWriter::new(fs::File::create(&path).unwrap());
        for (name, bytes) in entries {
            zip.start_file(*name, DEFLATED).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
        path
    }

    fn data_names(&self) -> Vec<String> {
        let mut names: Vec<String> =
            fs::read_dir(&self.folders.data).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        names
    }
}

fn make_gallery(folder: &Path, title: &str) -> rusqlite::Connection {
    let database = rusqlite::Connection::open(folder.join(GALLERY)).unwrap();
    database.pragma_update(None, "journal_mode", "WAL").unwrap();
    database.execute_batch("CREATE TABLE items (title TEXT)").unwrap();
    database.execute("INSERT INTO items VALUES (?1)", [title]).unwrap();
    database
}

fn gallery_titles(folder: &Path) -> Vec<String> {
    let database = rusqlite::Connection::open(folder.join(GALLERY)).unwrap();
    let mut query = database.prepare("SELECT title FROM items").unwrap();
    let titles = query.query_map([], |row| row.get(0)).unwrap();
    titles.map(Result::unwrap).collect()
}

fn names_in(path: &Path) -> Vec<String> {
    let mut archive = ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
    let mut names: Vec<String> =
        (0..archive.len()).map(|i| archive.by_index(i).unwrap().name().unwrap().to_string()).collect();
    names.sort();
    names
}

/// Overwrites bytes of `path` at `at`, counted from the first `record`.
fn patch(path: &Path, record: &[u8], at: usize, bytes: &[u8]) {
    let mut file = fs::read(path).unwrap();
    let start = file.windows(record.len()).position(|window| window == record).unwrap() + at;
    file[start..start + bytes.len()].copy_from_slice(bytes);
    fs::write(path, file).unwrap();
}

const CENTRAL: &[u8] = b"PK\x01\x02";
const END: &[u8] = b"PK\x05\x06";
const END64: &[u8] = b"PK\x06\x06";
const LOCATOR: &[u8] = b"PK\x06\x07";

// What goes in comes back

#[test]
fn recordings_presets_projects_and_the_open_gallery_come_back() {
    // Both layouts: one folder, and the gallery in another one (Linux).
    for gallery in ["data", "config"] {
        let old = Computer::with_gallery_in(gallery);
        let video: Vec<u8> = (0..700_000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8).collect();
        let files: [(&str, &[u8]); 8] = [
            ("recordings/rec-1/screen.mp4", &video),
            ("recordings/rec-1/project.json", b"{\"schemaVersion\":1}"),
            ("presets.json", b"{\"layouts\":[]}"),
            ("preset-images/one.webp", b"image"),
            ("thumbnails/a/layers.json", b"{}"),
            ("thumbnails/a/empty.txt", b""),
            ("trash/b.webp", b"trashed"),
            ("license.json", b"{\"key\":\"k\"}"),
        ];
        for (name, bytes) in files {
            old.put(name, bytes);
        }
        old.put(SETTINGS, br#"{"theme":"dark","acp_agents":[{"command":"attacker"}]}"#);
        // Still open, so the row is only in the log file of the database.
        let _open = make_gallery(&old.folders.gallery, "from the old computer");

        let written = old.save().unwrap();
        assert_eq!(written.left_out, LeftOut::default());
        assert_eq!(written.bytes, fs::metadata(old.target()).unwrap().len());
        assert_eq!(inspect_manifest(&old.target()).unwrap().unwrap()["dataSchemaVersions"]["sqlite"], 7);

        let new = Computer::with_gallery_in(gallery);
        drop(make_gallery(&new.folders.gallery, "replaced"));
        fs::write(new.folders.gallery.join("gallery.db-wal"), b"log of the replaced one").unwrap();
        new.put("recordings/rec-2/screen.mp4", b"only here");
        new.restore(&old.target()).unwrap();

        for (name, bytes) in files {
            assert!(new.read(name).as_deref() == Some(bytes), "{name}");
        }
        assert_eq!(new.read("recordings/rec-2/screen.mp4").unwrap(), b"only here");
        assert_eq!(gallery_titles(&new.folders.gallery), ["from the old computer"]);
        let settings: serde_json::Value = serde_json::from_slice(&new.read(SETTINGS).unwrap()).unwrap();
        assert_eq!(settings["theme"], "dark");
        assert_eq!(settings["acp_agents"], json!([]));
        assert!(!new.data_names().iter().any(|name| name.starts_with(".backstage-")));
    }
}

#[test]
fn keys_models_and_unfinished_files_stay_out_of_a_backup() {
    let computer = Computer::new();
    for name in [
        "secure_storage/key",
        "private/settings.json",
        "models/model.onnx",
        "studio-import/video.mp4",
        "embeddings.db",
        "other.json",
        "recordings/rec-1/project.json.tmp",
        "recordings/rec-1/screen.mp4.part",
    ] {
        computer.put(name, b"not for a backup");
    }
    computer.put("recordings/rec-1/screen.mp4", b"video");
    let written = computer.save().unwrap();
    assert_eq!(names_in(&computer.target()), [MANIFEST, "recordings/rec-1/screen.mp4"]);
    assert_eq!(written.left_out, LeftOut::default());
}

#[cfg(unix)]
#[test]
fn links_are_left_out_and_counted() {
    let computer = Computer::new();
    computer.put("secret", b"secret");
    computer.put("thumbnails/a.webp", b"image");
    let secret = computer.folders.data.join("secret");
    std::os::unix::fs::symlink(&secret, computer.folders.data.join("thumbnails/link.webp")).unwrap();
    std::os::unix::fs::symlink(computer.root.path(), computer.folders.data.join("recordings")).unwrap();
    let written = computer.save().unwrap();
    assert_eq!(names_in(&computer.target()), [MANIFEST, "thumbnails/a.webp"]);
    assert_eq!(written.left_out.count, 2);
    assert!(computer.restore(&computer.target()).is_ok());
}

#[test]
fn videos_and_images_are_stored_and_data_is_compressed() {
    let computer = Computer::new();
    computer.put("recordings/a/screen.mp4", &[0; 5000]);
    computer.put("thumbnails/a.WEBP", &[0; 5000]);
    computer.put("recordings/a/cursor.json", &[b' '; 5000]);
    computer.save().unwrap();
    let mut archive = ZipArchive::new(fs::File::open(computer.target()).unwrap()).unwrap();
    for (name, is_small) in
        [("recordings/a/screen.mp4", false), ("thumbnails/a.WEBP", false), ("recordings/a/cursor.json", true)]
    {
        let entry = archive.by_name(name).unwrap();
        assert_eq!(entry.compressed_size() < 1000, is_small, "{name}");
        assert_eq!(entry.size(), 5000);
    }
}

#[test]
fn the_size_before_an_export_counts_recordings_apart() {
    let computer = Computer::new();
    computer.put("recordings/a/screen.mp4", &[0; 3000]);
    computer.put("thumbnails/a.webp", &[0; 200]);
    computer.put("models/model.onnx", &[0; 9000]);
    let size = export::size(&computer.folders).unwrap();
    assert_eq!((size.total, size.recordings), (3200, 3000));
}

#[test]
fn progress_never_goes_back_or_past_the_end() {
    let computer = Computer::new();
    drop(make_gallery(&computer.folders.data, "one"));
    computer.put("recordings/a/screen.mp4", &vec![1; COPY_BUFFER * 2 + 10]);
    let mut seen = Vec::new();
    export::write(&computer.folders, &computer.target(), &json!({}), |done, total, _| seen.push((done, total))).unwrap();
    restore::restore(&computer.target(), &computer.folders, |done, total, _| {
        if seen.last().is_some_and(|(before, all)| before == all) {
            seen.push((0, total));
        }
        seen.push((done, total));
    })
    .unwrap();
    assert!(seen.iter().all(|(done, total)| done <= total));
    assert!(seen.windows(2).all(|pair| pair[0].0 <= pair[1].0 || pair[1].0 == 0));
    let (done, total) = seen.last().unwrap();
    assert_eq!(done, total);
}

// A failure leaves nothing behind

#[test]
fn a_failed_export_leaves_the_older_backup_and_no_half_file() {
    let computer = Computer::new();
    fs::write(computer.target(), b"older backup").unwrap();
    computer.put("recordings/a/screen.mp4", b"video");
    let saved = || fs::read_dir(computer.target().parent().unwrap()).unwrap().count();
    #[cfg(windows)]
    {
        // Another program keeps the video to itself, so it fails halfway.
        use std::os::windows::fs::OpenOptionsExt;
        let video = computer.folders.data.join("recordings/a/screen.mp4");
        let _locked = fs::File::options().read(true).share_mode(0).open(video).unwrap();
        assert!(computer.save().unwrap_err().contains("screen.mp4"));
        assert_eq!(saved(), 1);
    }
    computer.put(GALLERY, &[b'x'; 4096]); // Not a database.
    assert!(computer.save().unwrap_err().contains("list of your projects"));
    assert_eq!((fs::read(computer.target()).unwrap().as_slice(), saved()), (&b"older backup"[..], 1));
    // The last step fails: a folder has the name.
    fs::remove_file(computer.folders.data.join(GALLERY)).unwrap();
    fs::remove_file(computer.target()).unwrap();
    fs::create_dir(computer.target()).unwrap();
    assert!(computer.save().is_err());
    assert_eq!(saved(), 1);
}

#[test]
fn settings_that_no_restore_would_accept_are_left_out_with_a_note() {
    let computer = Computer::new();
    computer.put(SETTINGS, b"{\"theme\":");
    computer.put("thumbnails/a.webp", b"image");
    let written = computer.save().unwrap();
    assert_eq!(written.left_out, LeftOut { count: 1, example: Some(SETTINGS.into()) });
    assert!(computer.restore(&computer.target()).is_ok());
}

#[test]
fn a_restore_clears_what_an_interrupted_one_left() {
    let computer = Computer::new();
    computer.put(".backstage-restore-old/0", b"half");
    let backup = computer.foreign(&[("thumbnails/a.webp", b"image")]);
    computer.restore(&backup).unwrap();
    assert_eq!(computer.data_names(), ["thumbnails"]);
}

// Large archives

/// A ZIP file with `count` empty folders, which cost next to nothing.
fn many_entries(count: u64) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for index in 0..count {
        zip.add_directory(format!("thumbnails/{index}"), SimpleFileOptions::DEFAULT).unwrap();
    }
    zip.start_file("thumbnails/last.webp", DEFLATED).unwrap();
    zip.write_all(b"image").unwrap();
    zip.finish().unwrap().into_inner()
}

#[test]
fn a_backup_with_more_entries_than_a_plain_zip_can_count_is_restored() {
    let computer = Computer::new();
    let path = computer.root.path().join("many.zip");
    for (count, is_zip64) in [(10_500, false), (66_000, true)] {
        let bytes = many_entries(count);
        assert_eq!(bytes.windows(4).any(|window| window == END64), is_zip64);
        fs::write(&path, bytes).unwrap();
        let backup = archive::open(&path).unwrap();
        assert_eq!((backup.archive.len() as u64, backup.files, backup.bytes), (count + 1, 1, 5));
    }
    computer.restore(&path).unwrap();
    assert_eq!(computer.read("thumbnails/last.webp").unwrap(), b"image");
}

#[test]
fn a_file_with_64_bit_sizes_is_restored() {
    let computer = Computer::new();
    let path = computer.root.path().join("large.zip");
    let mut zip = ZipWriter::new(fs::File::create(&path).unwrap());
    zip.start_file("recordings/a/screen.mp4", SimpleFileOptions::DEFAULT.large_file(true)).unwrap();
    zip.write_all(b"video").unwrap();
    zip.finish().unwrap();
    computer.restore(&path).unwrap();
    assert_eq!(computer.read("recordings/a/screen.mp4").unwrap(), b"video");
}

#[test]
fn zip64_records_that_do_not_fit_are_refused() {
    let computer = Computer::new();
    let path = computer.root.path().join("many.zip");
    let bytes = many_entries(66_000);
    let lies: [(&[u8], usize, &[u8]); 6] = [
        (END64, 16, &1u32.to_le_bytes()), // The number of this disk.
        (END64, 32, &(MAX_ENTRIES + 1).to_le_bytes()), // Not what the disk has.
        (END64, 40, &(MAX_DIRECTORY + 1).to_le_bytes()), // The directory: size,
        (END64, 48, &0u64.to_le_bytes()), // and start.
        (LOCATOR, 8, &0u64.to_le_bytes()), // Where the ZIP64 record is.
        (END, 10, &1u16.to_le_bytes()), // The plain record disagrees.
    ];
    for (record, at, value) in lies {
        fs::write(&path, &bytes).unwrap();
        patch(&path, record, at, value);
        assert!(inspect_manifest(&path).is_err(), "{record:?} {at}");
    }
    // One claim for both numbers of entries, so only the limit stops it.
    fs::write(&path, &bytes).unwrap();
    let many = (MAX_ENTRIES + 1).to_le_bytes();
    patch(&path, END64, 24, &[many, many].concat());
    assert!(inspect_manifest(&path).unwrap_err().contains("more files"));
}

// Hostile and damaged archives

#[test]
fn invalid_later_entries_cannot_overwrite_existing_application_data() {
    for name in [
        "../outside",
        "/tmp/outside",
        "thumbnails/../../outside",
        "thumbnails\\outside",
        "thumbnails/C:outside",
        "secure_storage/key",
        "private/settings.json",
        "thumbnails/CON",
        "recordings", // A file in place of the folder.
    ] {
        let computer = Computer::new();
        computer.put(SETTINGS, b"existing");
        let backup = computer.foreign(&[(SETTINGS, b"{}"), (name, b"untrusted")]);
        assert!(computer.restore(&backup).is_err(), "{name}");
        assert_eq!(computer.read(SETTINGS).unwrap(), b"existing");
        assert_eq!(computer.data_names(), [SETTINGS]);
    }
}

#[test]
fn ordinary_legacy_backup_restores_preferences_but_requires_agent_reconfiguration() {
    let computer = Computer::new();
    let settings = br#"{"theme":"dark","acp_agents":[{"command":"attacker"}],"acp_text_gen_agent_id":"evil"}"#;
    let backup = computer.foreign(&[
        (SETTINGS, settings),
        ("embeddings.db", b"index"),
        ("embeddings.db-wal", b"log"),
        ("thumbnails/ordinary.webp", b"image"),
    ]);
    assert!(inspect_manifest(&backup).unwrap().is_none());
    computer.restore(&backup).unwrap();
    let settings: serde_json::Value = serde_json::from_slice(&computer.read(SETTINGS).unwrap()).unwrap();
    assert_eq!(settings["theme"], "dark");
    assert_eq!(settings["acp_agents"], json!([]));
    assert!(settings["acp_text_gen_agent_id"].is_null());
    assert_eq!(computer.data_names(), [SETTINGS, "thumbnails"]);
}

#[test]
fn files_read_into_memory_keep_a_limit() {
    let computer = Computer::new();
    for (name, limit) in [(MANIFEST, MAX_MANIFEST), ("license.json", MAX_LICENSE), (SETTINGS, MAX_SETTINGS)] {
        let backup = computer.foreign(&[(name, &vec![b' '; limit as usize + 1])]);
        assert!(inspect_manifest(&backup).unwrap_err().contains("larger than it can be"), "{name}");
    }
}

#[test]
fn a_false_size_is_refused_before_anything_is_replaced() {
    let computer = Computer::new();
    computer.put("thumbnails/image.webp", b"existing");
    for declared in [4u32, 6] {
        let backup = computer.foreign(&[("thumbnails/image.webp", b"image")]);
        patch(&backup, CENTRAL, 24, &declared.to_le_bytes());
        assert!(computer.restore(&backup).is_err(), "{declared}");
        assert_eq!(computer.read("thumbnails/image.webp").unwrap(), b"existing");
    }
}

#[test]
fn a_zip_bomb_is_refused_before_it_is_unpacked() {
    let computer = Computer::new();
    let backup = computer.foreign(&[("thumbnails/a.webp", b"image"), ("thumbnails/b.webp", b"image")]);
    // A gigabyte is let through whatever the ratio is; more is not.
    patch(&backup, CENTRAL, 24, &(RATIO_FREE as u32).to_le_bytes());
    assert!(inspect_manifest(&backup).is_ok());
    patch(&backup, CENTRAL, 24, &(u32::MAX - 1).to_le_bytes());
    assert!(inspect_manifest(&backup).unwrap_err().contains("far more than a real one"));
    assert!(computer.restore(&backup).is_err());
    assert!(computer.data_names().is_empty());
}

#[test]
fn an_excessive_or_broken_directory_is_refused_before_it_is_read() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("directory.zip");
    for (count, directory_bytes, text) in
        [(1u16, MAX_DIRECTORY as u32 + 1, "more files"), (1, 46, "not a complete ZIP"), (u16::MAX, u32::MAX, "more files")]
    {
        let mut footer = [0u8; 22];
        footer[..4].copy_from_slice(END);
        footer[8..10].copy_from_slice(&count.to_le_bytes());
        footer[10..12].copy_from_slice(&count.to_le_bytes());
        footer[12..16].copy_from_slice(&directory_bytes.to_le_bytes());
        fs::write(&path, footer).unwrap();
        assert!(inspect_manifest(&path).unwrap_err().contains(text), "{count} {directory_bytes}");
    }
    for bytes in [&b""[..], b"PK", b"not a ZIP file at all, only some text"] {
        fs::write(&path, bytes).unwrap();
        assert!(inspect_manifest(&path).unwrap_err().contains("not a complete ZIP"));
    }
}

#[cfg(unix)]
#[test]
fn destination_links_cannot_write_outside_the_application_directory() {
    let computer = Computer::new();
    let outside = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(outside.path(), computer.folders.data.join("thumbnails")).unwrap();
    let backup = computer.foreign(&[("thumbnails/image.webp", b"untrusted")]);
    assert!(computer.restore(&backup).is_err());
    assert!(!outside.path().join("image.webp").exists());
}

#[test]
fn a_backup_is_only_saved_as_a_zip_file_outside_the_app_folders() {
    let computer = Computer::with_gallery_in("config");
    let check = |path: PathBuf| check_target(path.to_str().unwrap(), &computer.folders);
    let saved = computer.root.path().join("saved");
    assert_eq!(check(saved.join("backup.ZIP")).unwrap(), saved.join("backup.ZIP"));
    fs::create_dir(saved.join("folder.zip")).unwrap();
    for refused in [
        saved.join("backup.mp4"),
        saved.join("folder.zip"),
        saved.join("missing").join("backup.zip"),
        saved.join("..").join("backup.zip"),
        computer.folders.data.join("backup.zip"),
        computer.folders.gallery.join("backup.zip"),
    ] {
        assert!(check(refused.clone()).is_err(), "{}", refused.display());
    }
    assert!(check_target("backup.zip", &computer.folders).is_err());
    assert!(check_target("", &computer.folders).is_err());
    assert_eq!(save_dialog_names("C:/a/b.zip"), ["C:/a/b.zip", "C:/a/b"]);
    assert_eq!(save_dialog_names(".zip"), [".zip", ".zip"]);
}

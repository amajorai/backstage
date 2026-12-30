//! Unit tests of the chunk file table: closing the files of one project
//! folder or one path, and closing a file twice. The commands need a Tauri
//! app and are covered by the contract test on the TypeScript side.

use super::*;

fn open_entry(path: &Path) -> Arc<ChunkFile> {
    let file = open_for_chunks(path).expect("open a chunk file");
    Arc::new(ChunkFile {
        path: path.to_path_buf(),
        file: Mutex::new(Some(file)),
    })
}

fn open_ids(state: &ChunkState) -> Vec<String> {
    let mut ids: Vec<String> = lock(&state.files).keys().cloned().collect();
    ids.sort();
    ids
}

#[test]
fn close_in_dir_closes_only_the_files_of_that_folder() {
    let root = tempfile::tempdir().unwrap();
    let first = root.path().join("p1");
    let second = root.path().join("p2");
    std::fs::create_dir_all(&first).unwrap();
    std::fs::create_dir_all(&second).unwrap();
    let state = ChunkState::new();
    let camera = open_entry(&first.join("camera.webm"));
    let mic = open_entry(&first.join("mic.webm"));
    let other = open_entry(&second.join("camera.webm"));
    {
        let mut files = lock(&state.files);
        files.insert("a".to_string(), camera.clone());
        files.insert("b".to_string(), mic.clone());
        files.insert("c".to_string(), other.clone());
    }
    state.close_in_dir(&first);
    assert_eq!(open_ids(&state), vec!["c".to_string()]);
    assert!(lock(&camera.file).is_none());
    assert!(lock(&mic.file).is_none());
    assert!(lock(&other.file).is_some());
    // The folder can be removed now that nothing in it is open.
    std::fs::remove_dir_all(&first).unwrap();
}

#[test]
fn close_in_dir_does_not_touch_files_of_a_subfolder() {
    let root = tempfile::tempdir().unwrap();
    let nested = root.path().join("p1").join("inner");
    std::fs::create_dir_all(&nested).unwrap();
    let state = ChunkState::new();
    lock(&state.files).insert("deep".to_string(), open_entry(&nested.join("a.webm")));
    state.close_in_dir(&root.path().join("p1"));
    assert_eq!(open_ids(&state), vec!["deep".to_string()]);
}

#[test]
fn close_path_closes_exactly_that_file() {
    let root = tempfile::tempdir().unwrap();
    let state = ChunkState::new();
    let camera_path = root.path().join("camera.webm");
    let mic_path = root.path().join("mic.webm");
    lock(&state.files).insert("cam".to_string(), open_entry(&camera_path));
    lock(&state.files).insert("mic".to_string(), open_entry(&mic_path));
    state.close_path(&camera_path);
    assert_eq!(open_ids(&state), vec!["mic".to_string()]);
    // A path that is not open is not an error.
    state.close_path(&root.path().join("nothing.webm"));
    assert_eq!(open_ids(&state), vec!["mic".to_string()]);
}

#[test]
fn close_file_flushes_what_was_written_and_can_run_twice() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("mic.webm");
    let entry = open_entry(&path);
    lock(&entry.file).as_mut().unwrap().write_all(b"chunk-1chunk-2").unwrap();
    close_file(&entry).expect("first close");
    assert!(lock(&entry.file).is_none());
    assert_eq!(std::fs::read(&path).unwrap(), b"chunk-1chunk-2");
    close_file(&entry).expect("second close is a no-op");
}

#[test]
fn a_chunk_that_was_written_in_part_can_be_sent_again() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("mic.webm");
    std::fs::write(&path, b"zero-").unwrap();
    let mut file = open_for_chunks(&path).unwrap();
    write_chunk(&mut file, b"one-").unwrap();
    // What a full disk leaves of the next chunk.
    let before = file.stream_position().unwrap();
    file.write_all(b"tw").unwrap();
    cut_back(&mut file, before);
    write_chunk(&mut file, b"two").unwrap();
    drop(file);
    assert_eq!(std::fs::read(&path).unwrap(), b"zero-one-two");
}

#[test]
fn only_media_extensions_are_allowed_and_the_screen_track_is_reserved() {
    for extension in ["webm", "mp4", "m4a", "wav", "opus"] {
        assert!(ALLOWED_EXTENSIONS.contains(&extension), "{extension}");
    }
    for extension in ["exe", "json", "ts", "ffconcat", "part", ""] {
        assert!(!ALLOWED_EXTENSIONS.contains(&extension), "{extension}");
    }
    assert!(RESERVED_NAMES.contains(&"display.mp4"));
}

//! Unit tests of the lost take search and of what is read from a take's
//! folder. Joining the segments needs ffmpeg and is not tested here.

use super::*;

fn note(run: &str, started_at_epoch_ms: f64) -> RecordingNote {
    RecordingNote {
        run: run.to_string(),
        project_name: "Demo".to_string(),
        width: 1920,
        height: 1080,
        fps: 60,
        started_at_epoch_ms,
        capture: serde_json::json!({ "mode": "screen" }),
    }
}

/// A take folder with a note and these files.
fn take(root: &Path, name: &str, note: &RecordingNote, files: &[&str]) -> PathBuf {
    let dir = root.join(name);
    std::fs::create_dir(&dir).unwrap();
    save_note(&dir, note).unwrap();
    for file in files {
        std::fs::write(dir.join(file), b"data").unwrap();
    }
    dir
}

fn names(lost: &[(PathBuf, RecordingNote)]) -> Vec<String> {
    lost.iter()
        .map(|(dir, _)| dir.file_name().unwrap().to_string_lossy().into_owned())
        .collect()
}

#[test]
fn a_take_of_an_earlier_run_without_a_project_is_lost() {
    let root = tempfile::tempdir().unwrap();
    take(root.path(), "second", &note("old", 2000.0), &["display-001.ts", "display-002.ts"]);
    take(root.path(), "first", &note("old", 1000.0), &["display.mp4"]);
    let lost = lost_takes(root.path());
    assert_eq!(names(&lost), vec!["first", "second"]);
    assert_eq!(lost[0].1.project_name, "Demo");
    assert_eq!(lost[0].1.capture, serde_json::json!({ "mode": "screen" }));
}

#[test]
fn a_take_of_this_run_is_left_alone() {
    let root = tempfile::tempdir().unwrap();
    let dir = take(root.path(), "running", &note(run_id(), 1.0), &["display-001.ts"]);
    assert!(lost_takes(root.path()).is_empty());
    assert!(dir.join(NOTE_FILE).exists());
}

#[test]
fn saved_cancelled_and_empty_takes_are_not_lost() {
    let root = tempfile::tempdir().unwrap();
    let saved = take(root.path(), "saved", &note("old", 1.0), &["display.mp4", "project.json"]);
    let empty = take(root.path(), "empty", &note("old", 1.0), &["cursor.json"]);
    let cancelled = take(root.path(), "cancelled", &note("old", 1.0), &["display-001.ts"]);
    remove_note(&cancelled);
    std::fs::create_dir(root.path().join("import")).unwrap();
    std::fs::write(root.path().join("import").join("display.mp4"), b"data").unwrap();

    assert!(lost_takes(root.path()).is_empty());
    assert!(!saved.join(NOTE_FILE).exists());
    assert!(!empty.join(NOTE_FILE).exists());
    assert!(cancelled.join("display-001.ts").exists());
}

#[test]
fn segments_come_in_recording_order_without_empty_ones() {
    let root = tempfile::tempdir().unwrap();
    for name in ["display-1000.ts", "display-999.ts", "display-002.ts", "display-x.ts", "display.mp4"] {
        std::fs::write(root.path().join(name), b"data").unwrap();
    }
    std::fs::write(root.path().join("display-1001.ts"), b"").unwrap();
    assert_eq!(
        segment_names(root.path()),
        vec!["display-002.ts", "display-999.ts", "display-1000.ts"]
    );
}

#[test]
fn camera_and_microphone_come_with_their_offsets() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path();
    std::fs::write(dir.join("camera-raw.webm"), b"data").unwrap();
    write_track_offset(dir, "camera-raw.webm", 120.0);
    // Converted already when the take was lost.
    std::fs::write(dir.join("mic.m4a"), b"data").unwrap();
    write_track_offset(dir, "microphone-raw.webm", -35.0);
    assert_eq!(
        webview_tracks(dir),
        vec![
            RecoveredTrack { kind: "camera", input_name: "camera-raw.webm".to_string(), offset_ms: 120.0 },
            RecoveredTrack { kind: "microphone", input_name: "mic.m4a".to_string(), offset_ms: -35.0 },
        ]
    );
}

#[test]
fn system_audio_gets_its_real_length_after_a_crash() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join(system_audio::SYSTEM_AUDIO_FILE);
    // One second of samples and a header that knows none of them, plus two
    // bytes of a frame that was cut off.
    let mut bytes = system_audio::wav_header(48_000, system_audio::OUT_CHANNELS, 16, 0).to_vec();
    bytes.resize(bytes.len() + 48_000 * system_audio::BLOCK_ALIGN as usize + 2, 1);
    std::fs::write(&path, &bytes).unwrap();

    let track = system_audio_track(root.path()).expect("a track");
    assert_eq!(track.duration_ms, 1000.0);
    let written = std::fs::read(&path).unwrap();
    let expected = system_audio::wav_header(48_000, system_audio::OUT_CHANNELS, 16, 48_000 * 4);
    assert_eq!(written[..44], expected[..]);

    std::fs::write(&path, vec![0u8; 100]).unwrap();
    assert!(system_audio_track(root.path()).is_none());
}

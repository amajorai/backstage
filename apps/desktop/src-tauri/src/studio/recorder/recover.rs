//! Finds recordings that ended without a project: Backstage was quit or
//! crashed during the take, the computer went down, or the files could not be
//! put together at stop (a full disk). Their segments are still in the
//! project folder, but the library lists only folders with a `project.json`.
//!
//! A take writes `recording.json` when it starts. A folder of an earlier run
//! that has this note and no `project.json` is a lost take: its segments are
//! joined into `display.mp4` as at stop, and the webview writes the project
//! (`studio/recorder/recover-recordings.ts`). A cancelled take loses its note
//! first, so it never comes back, also when its folder could not be deleted.

use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::sync::OnceLock;

use super::*;
use crate::studio::media::AudioTrackSource;

const NOTE_FILE: &str = "recording.json";
const PROJECT_FILE: &str = "project.json";
/// Next to a camera or microphone file: its offset in milliseconds.
const OFFSET_SUFFIX: &str = ".offset";
/// (kind, start of the raw file's name, name of the converted file)
const WEBVIEW_TRACKS: [(&str, &str, &str); 2] = [
    ("camera", "camera-raw.", "camera.mp4"),
    ("microphone", "microphone-raw.", "mic.m4a"),
];

/// What a lost take cannot tell by its files.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct RecordingNote {
    /// The run of Backstage that recorded it.
    run: String,
    project_name: String,
    width: u32,
    height: u32,
    fps: u32,
    started_at_epoch_ms: f64,
    /// `CaptureInfo`, passed on as it is.
    capture: serde_json::Value,
}

/// `RecordingResult` of a lost take.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredResult {
    pub project_id: String,
    pub project_dir: String,
    pub display: VideoTrackSource,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor_path: Option<String>,
    pub capture: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_audio: Option<AudioTrackSource>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredTrack {
    pub kind: &'static str,
    pub input_name: String,
    pub offset_ms: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredRecording {
    pub project_name: String,
    pub started_at_epoch_ms: f64,
    pub result: RecoveredResult,
    pub tracks: Vec<RecoveredTrack>,
}

/// Names this run of Backstage. A take of this run may still be recording or
/// being saved, so it is never recovered before the next start.
fn run_id() -> &'static str {
    static RUN: OnceLock<String> = OnceLock::new();
    RUN.get_or_init(uuid_v4)
}

/// Writes the note of a take that has started. Without it only the recovery
/// is missing, so a failure does not stop the recording.
pub(super) fn write_note(session: &Session, project_name: &str) {
    let note = RecordingNote {
        run: run_id().to_string(),
        project_name: project_name.to_string(),
        width: session.width,
        height: session.height,
        fps: session.plan.fps,
        started_at_epoch_ms: session.info.started_at_epoch_ms,
        capture: serde_json::to_value(&session.info.capture).unwrap_or_default(),
    };
    if let Err(error) = save_note(&session.project_dir, &note) {
        eprintln!("[recorder] no recovery note: {error}");
    }
}

fn save_note(dir: &Path, note: &RecordingNote) -> std::io::Result<()> {
    let text = serde_json::to_vec(note)?;
    let mut file = File::create(dir.join(NOTE_FILE))?;
    file.write_all(&text)?;
    file.sync_all()
}

pub(super) fn remove_note(dir: &Path) {
    let _ = std::fs::remove_file(dir.join(NOTE_FILE));
}

/// Keeps when a camera or microphone file began, for a take that is lost
/// before the webview hands the offset over.
pub(crate) fn write_track_offset(dir: &Path, file_name: &str, offset_ms: f64) {
    if offset_ms.is_finite() {
        let _ = std::fs::write(dir.join(format!("{file_name}{OFFSET_SUFFIX}")), offset_ms.to_string());
    }
}

fn has_data(path: &Path) -> bool {
    std::fs::symlink_metadata(path)
        .map(|meta| meta.file_type().is_file() && meta.len() > 0)
        .unwrap_or(false)
}

fn file_names(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .collect();
    names.sort();
    names
}

/// The segments with data, in recording order. Sorted by number: from 1000 on
/// the names have one more digit.
fn segment_names(dir: &Path) -> Vec<String> {
    let mut segments: Vec<(usize, String)> = file_names(dir)
        .into_iter()
        .filter(|name| has_data(&dir.join(name)))
        .filter_map(|name| {
            let number = name.strip_prefix("display-")?.strip_suffix(".ts")?.parse().ok()?;
            Some((number, name))
        })
        .collect();
    segments.sort();
    segments.into_iter().map(|(_, name)| name).collect()
}

/// The lost takes under the recordings folder, oldest first. Also removes the
/// notes nobody needs any more.
pub(super) fn lost_takes(root: &Path) -> Vec<(PathBuf, RecordingNote)> {
    let Ok(entries) = std::fs::read_dir(root) else {
        return Vec::new();
    };
    let mut lost: Vec<(PathBuf, RecordingNote)> = Vec::new();
    for entry in entries.flatten() {
        // A link is not a directory here.
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        let dir = entry.path();
        let Ok(text) = std::fs::read(dir.join(NOTE_FILE)) else {
            continue;
        };
        let Ok(note) = serde_json::from_slice::<RecordingNote>(&text) else {
            continue;
        };
        if note.run == run_id() {
            continue;
        }
        let recorded = has_data(&dir.join(DISPLAY_FILE)) || !segment_names(&dir).is_empty();
        if dir.join(PROJECT_FILE).exists() || !recorded {
            remove_note(&dir);
            continue;
        }
        lost.push((dir, note));
    }
    lost.sort_by(|a, b| a.1.started_at_epoch_ms.total_cmp(&b.1.started_at_epoch_ms));
    lost
}

/// The camera and microphone files. One that was already converted when the
/// take was lost is converted again: its raw file is gone.
pub(super) fn webview_tracks(dir: &Path) -> Vec<RecoveredTrack> {
    let names = file_names(dir);
    let mut tracks = Vec::new();
    for (kind, raw_start, converted) in WEBVIEW_TRACKS {
        let found = names
            .iter()
            .filter(|name| name.starts_with(raw_start))
            .find_map(|name| Some((name.strip_suffix(OFFSET_SUFFIX)?, dir.join(name))));
        let Some((raw, offset_file)) = found else {
            continue;
        };
        let offset_ms = std::fs::read_to_string(offset_file)
            .ok()
            .and_then(|text| text.trim().parse::<f64>().ok())
            .filter(|value| value.is_finite());
        let input = [raw, converted].into_iter().find(|name| has_data(&dir.join(name)));
        if let (Some(offset_ms), Some(input)) = (offset_ms, input) {
            tracks.push(RecoveredTrack {
                kind,
                input_name: input.to_string(),
                offset_ms,
            });
        }
    }
    tracks
}

/// The system audio track. After a crash its header is up to two seconds
/// behind the samples, so the length is taken from the file.
fn system_audio_track(dir: &Path) -> Option<AudioTrackSource> {
    let path = dir.join(system_audio::SYSTEM_AUDIO_FILE);
    if !has_data(&path) {
        return None;
    }
    let mut file = OpenOptions::new().read(true).write(true).open(&path).ok()?;
    let mut header = [0u8; system_audio::WAV_HEADER_LEN as usize];
    file.read_exact(&mut header).ok()?;
    let rate = u32::from_le_bytes([header[24], header[25], header[26], header[27]]);
    let layout = |data_bytes| system_audio::wav_header(rate, system_audio::OUT_CHANNELS, 16, data_bytes);
    // Everything but the two lengths must be what the recorder writes.
    let empty = layout(0);
    if header[..4] != empty[..4] || header[8..40] != empty[8..40] {
        return None;
    }
    let bytes = file.metadata().ok()?.len().saturating_sub(system_audio::WAV_HEADER_LEN);
    let frames = (bytes / system_audio::BLOCK_ALIGN).min(system_audio::max_frames());
    file.seek(SeekFrom::Start(0)).ok()?;
    file.write_all(&layout(system_audio::data_bytes_for(frames))).ok()?;
    system_audio::track_source(frames, rate)
}

/// Makes `display.mp4` when stop did not get that far, and describes the take.
pub(super) async fn recover(binary: &ReadyBinary, dir: &Path, note: RecordingNote) -> StudioResult<RecoveredRecording> {
    let output = dir.join(DISPLAY_FILE);
    if !has_data(&output) {
        let mut usable: Vec<(String, Option<f64>)> = Vec::new();
        for name in segment_names(dir) {
            // The last segment of a crash can end before its first picture;
            // it would make the whole join fail.
            let probe = media::probe_file(binary, &dir.join(&name)).await;
            if probe.is_ok_and(|probe| probe.has_video && probe.width.is_some_and(|width| width > 0)) {
                usable.push((name, None));
            }
        }
        if usable.is_empty() {
            return Err(StudioError::new("Nothing in it can be played."));
        }
        join_segments(binary, dir, &usable).await?;
    }
    let probe = media::probe_file(binary, &output).await?;
    if probe.duration_ms <= 0.0 {
        return Err(StudioError::new("The joined recording has no length."));
    }
    for name in segment_names(dir) {
        let _ = std::fs::remove_file(dir.join(name));
    }

    let project_id = dir.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(RecoveredRecording {
        project_name: note.project_name,
        started_at_epoch_ms: note.started_at_epoch_ms,
        result: RecoveredResult {
            project_id,
            project_dir: dir.to_string_lossy().into_owned(),
            display: VideoTrackSource {
                path: DISPLAY_FILE.to_string(),
                width: probe.width.unwrap_or(note.width),
                height: probe.height.unwrap_or(note.height),
                fps: probe.fps.filter(|value| *value > 0.0).unwrap_or(f64::from(note.fps)),
                duration_ms: probe.duration_ms.round(),
                offset_ms: 0.0,
                has_audio: None,
            },
            cursor_path: has_data(&dir.join(CURSOR_FILE)).then(|| CURSOR_FILE.to_string()),
            capture: note.capture,
            system_audio: system_audio_track(dir),
        },
        tracks: webview_tracks(dir),
    })
}

#[cfg(test)]
#[path = "recover_tests.rs"]
mod tests;

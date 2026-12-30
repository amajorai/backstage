//! Writing webview recordings (camera, microphone) to disk in chunks.
//!
//! The webview records with MediaRecorder and hands every chunk to
//! `studio_chunk_append`, so a long recording never sits in memory. The
//! bytes travel as a raw IPC body, the handle id in the `x-handle-id` header.
//!
//! Where a chunk file can be: only directly inside a project folder, which is
//! a direct child of `<app_data>/recordings/`. The folder is validated by
//! `project_dir_from_webview`, the file name is a plain name with a media
//! extension, an existing target must be a regular file (never a link), and
//! after opening the resolved path is checked once more against the
//! recordings folder.

use std::collections::HashMap;
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Deserialize;
use tauri::{AppHandle, State};

use super::recorder::write_track_offset;
use super::{
    body_bytes, header_value, lock, project_dir_from_webview, recordings_root, uuid_v4,
    validate_file_name, StudioError, StudioResult, StudioState,
};

/// Camera and microphone need two. The limit only stops a runaway caller.
const MAX_OPEN_FILES: usize = 16;
/// Largest single append. MediaRecorder chunks are far smaller.
const MAX_APPEND_BYTES: usize = 256 * 1024 * 1024;
/// What MediaRecorder can produce. Nothing else is created through this module.
const ALLOWED_EXTENSIONS: &[&str] = &[
    "webm", "weba", "mkv", "mka", "mp4", "m4a", "m4v", "mov", "ogg", "oga", "opus", "wav", "aac",
];
/// The screen track belongs to the recorder.
const RESERVED_NAMES: &[&str] = &["display.mp4"];

struct ChunkFile {
    path: PathBuf,
    /// None once the file has been closed.
    file: Mutex<Option<std::fs::File>>,
}

pub struct ChunkState {
    files: Mutex<HashMap<String, Arc<ChunkFile>>>,
}

impl ChunkState {
    pub fn new() -> Self {
        Self {
            files: Mutex::new(HashMap::new()),
        }
    }

    fn close_matching<F: Fn(&Path) -> bool>(&self, matches: F) {
        let removed: Vec<Arc<ChunkFile>> = {
            let mut files = lock(&self.files);
            let ids: Vec<String> = files
                .iter()
                .filter(|(_, entry)| matches(&entry.path))
                .map(|(id, _)| id.clone())
                .collect();
            let mut taken: Vec<Arc<ChunkFile>> = Vec::with_capacity(ids.len());
            for id in &ids {
                if let Some(entry) = files.remove(id) {
                    taken.push(entry);
                }
            }
            taken
        };
        for entry in removed {
            let _ = close_file(&entry);
        }
    }

    /// Closes every chunk file of one project folder, so the folder can be
    /// deleted (an open file cannot be deleted on Windows).
    pub(crate) fn close_in_dir(&self, dir: &Path) {
        self.close_matching(|path| path.parent() == Some(dir));
    }

    /// Closes the chunk file at `path` when it is still open.
    pub(crate) fn close_path(&self, path: &Path) {
        self.close_matching(|candidate| candidate == path);
    }
}

impl Default for ChunkState {
    fn default() -> Self {
        Self::new()
    }
}

fn close_file(entry: &ChunkFile) -> StudioResult<()> {
    let file = lock(&entry.file).take();
    if let Some(mut file) = file {
        file.flush()
            .map_err(|e| StudioError::new(format!("Cannot finish writing the recording: {e}")))?;
        file.sync_all()
            .map_err(|e| StudioError::new(format!("Cannot finish writing the recording: {e}")))?;
    }
    Ok(())
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ChunkOpenArgs {
    pub project_dir: String,
    pub file_name: String,
    /// When the track began on the clock of the screen recording. Kept next to
    /// the file, for a take that is lost before it is saved.
    #[serde(default)]
    pub offset_ms: Option<f64>,
}

/// Opens a chunk file for writing at its end. Not in append mode: Windows
/// does not let such a file be cut back.
fn open_for_chunks(path: &Path) -> std::io::Result<std::fs::File> {
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(path)?;
    file.seek(SeekFrom::End(0))?;
    Ok(file)
}

/// Writes one chunk completely or not at all. A full disk can take a part of
/// it; the webview sends the whole chunk again, so that part must not stay.
fn write_chunk(file: &mut std::fs::File, bytes: &[u8]) -> std::io::Result<()> {
    let before = file.stream_position()?;
    let written = file.write_all(bytes);
    if written.is_err() {
        cut_back(file, before);
    }
    written
}

fn cut_back(file: &mut std::fs::File, length: u64) {
    let _ = file.set_len(length);
    let _ = file.seek(SeekFrom::Start(length));
}

#[tauri::command]
pub async fn studio_chunk_open(
    app: AppHandle,
    state: State<'_, StudioState>,
    args: ChunkOpenArgs,
) -> StudioResult<String> {
    let dir = project_dir_from_webview(&app, &args.project_dir)?;
    let name = validate_file_name(&args.file_name)?;
    let extension = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    let reserved = RESERVED_NAMES
        .iter()
        .any(|reserved| name.eq_ignore_ascii_case(reserved));
    if reserved || !ALLOWED_EXTENSIONS.contains(&extension.as_str()) {
        return Err(StudioError::new(format!(
            "\"{name}\" cannot be used for a camera or microphone recording."
        )));
    }
    let path = dir.join(name);
    // An existing target must be a regular file. A link could point anywhere.
    if let Ok(meta) = std::fs::symlink_metadata(&path) {
        if !meta.file_type().is_file() {
            return Err(StudioError::new(format!(
                "\"{name}\" exists and is not a regular file."
            )));
        }
    }
    {
        let files = lock(&state.chunks.files);
        if files.len() >= MAX_OPEN_FILES {
            return Err(StudioError::new(
                "Too many recording files are open. Close one first.",
            ));
        }
        if files.values().any(|entry| entry.path == path) {
            return Err(StudioError::new(format!("\"{name}\" is already open.")));
        }
    }
    let file = open_for_chunks(&path)
        .map_err(|e| StudioError::new(format!("Cannot open \"{name}\" for writing: {e}")))?;

    // The resolved path must stay inside `<app_data>/recordings/`.
    let inside = match (
        std::fs::canonicalize(recordings_root(&app)?),
        std::fs::canonicalize(&path),
    ) {
        (Ok(root), Ok(resolved)) => resolved.starts_with(&root),
        _ => false,
    };
    if !inside {
        drop(file);
        return Err(StudioError::new(
            "That file is not inside the recordings folder.",
        ));
    }

    if let Some(offset_ms) = args.offset_ms {
        write_track_offset(&dir, name, offset_ms);
    }

    let id = uuid_v4();
    {
        // Checked once more under the same lock as the insert, so two calls
        // that arrive together cannot both open the same file.
        let mut files = lock(&state.chunks.files);
        if files.len() >= MAX_OPEN_FILES || files.values().any(|entry| entry.path == path) {
            return Err(StudioError::new(format!("\"{name}\" is already open.")));
        }
        files.insert(
            id.clone(),
            Arc::new(ChunkFile {
                path,
                file: Mutex::new(Some(file)),
            }),
        );
    }
    Ok(id)
}

#[tauri::command]
pub async fn studio_chunk_append(
    request: tauri::ipc::Request<'_>,
    state: State<'_, StudioState>,
) -> StudioResult<()> {
    let handle_id = header_value(&request, "x-handle-id")?;
    let bytes = body_bytes(&request)?;
    // The request is not needed any more; only owned data crosses the await.
    drop(request);
    if bytes.len() > MAX_APPEND_BYTES {
        return Err(StudioError::new("That piece of the recording is too large."));
    }
    let entry = lock(&state.chunks.files).get(&handle_id).cloned();
    let Some(entry) = entry else {
        return Err(StudioError::new("That recording file is not open."));
    };
    if bytes.is_empty() {
        return Ok(());
    }
    // Disk writes happen off the async threads. The mutex keeps the chunks
    // of one file in the order they arrive.
    let written = tauri::async_runtime::spawn_blocking(move || -> StudioResult<()> {
        let mut guard = lock(&entry.file);
        let Some(file) = guard.as_mut() else {
            return Err(StudioError::new("That recording file is already closed."));
        };
        write_chunk(file, &bytes)
            .map_err(|e| StudioError::new(format!("Cannot write the recording: {e}")))
    })
    .await;
    match written {
        Ok(result) => result,
        Err(error) => Err(StudioError::new(format!(
            "Cannot write the recording: {error}"
        ))),
    }
}

#[tauri::command]
pub async fn studio_chunk_close(
    state: State<'_, StudioState>,
    handle_id: String,
) -> StudioResult<()> {
    let entry = lock(&state.chunks.files).remove(&handle_id);
    // Closing a handle twice is not an error.
    let Some(entry) = entry else {
        return Ok(());
    };
    let closed = tauri::async_runtime::spawn_blocking(move || close_file(&entry)).await;
    match closed {
        Ok(result) => result,
        Err(error) => Err(StudioError::new(format!(
            "Cannot finish writing the recording: {error}"
        ))),
    }
}
#[cfg(test)] #[path = "chunks_tests.rs"] mod tests;

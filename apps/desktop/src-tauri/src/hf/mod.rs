//! Hugging Face downloads. The window has no Hugging Face host in its CSP:
//! a script injected into the page cannot reach Hugging Face with its own
//! token. Model files come through these commands instead
//! (`src/lib/hf-download.ts`).
//!
//! What this module guarantees, whatever the window sends:
//! - Requests start only at `huggingface.co` or `hf.co` and follow redirects
//!   only within those two domains (`hosts.rs`), all https on the default
//!   port with TLS 1.2 or newer. Only GET is sent.
//! - A download is kept in the app's model cache (`<app data>/models/hf`),
//!   only for a file pinned to a commit (`cache.rs`), and only once its size
//!   and SHA-256 match what the caller expects (`download.rs`): the window
//!   must name both, or nothing is downloaded. The cache never grows past
//!   `quota::MAX_CACHE_BYTES` (6 GiB). The window reads cached files back
//!   with `hf_read`; it cannot name any other file.
//! - A stream (`stream.rs`) hands a file to the window without keeping it,
//!   only from the model API or a repository file (`hosts::may_stream`).
//! - The user's token stays in Rust (`token.rs`) and goes only to the start
//!   host of Rust's own requests (Bria's gated model). Downloads the window
//!   asks for are sent without it.
//! - Every download and stream can be cancelled by its id, and each wait is
//!   bounded in time (`net.rs`). Errors are fixed codes (`error.rs`).
//! - Only the app's own page in the main window may call these commands
//!   (`security::app_page_only`).

pub(crate) mod cache;
mod download;
mod error;
pub(crate) mod hosts;
mod jobs;
mod net;
mod quota;
mod stream;
pub mod token;

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};

pub use download::{ExpectedFile, Progress};
pub(crate) use error::HfError;
use jobs::Jobs;
use quota::Quota;
pub use stream::StreamHead;
use stream::Streams;

/// Largest piece `hf_read` hands out at once.
const MAX_READ_BYTES: u32 = 32 * 1024 * 1024;

/// Downloads and streams in flight, and the room downloads have reserved.
#[derive(Default)]
pub struct HfState {
    jobs: Jobs,
    streams: Streams,
    quota: Quota,
}

fn cache_root(app: &AppHandle) -> Result<PathBuf, HfError> {
    let app_data = app.path().app_data_dir().map_err(|_| HfError::Storage)?;
    Ok(cache::cache_root(&app_data))
}

/// Where the file a URL names is kept, when it can be kept.
fn cached_location(app: &AppHandle, url: &str) -> Result<PathBuf, HfError> {
    let url = hosts::start_url(url).ok_or(HfError::Refused)?;
    let file = cache::model_file(&url).ok_or(HfError::NotCacheable)?;
    Ok(file.location(&cache_root(app)?))
}

/// Size of a finished file in the cache.
fn file_size(path: &Path) -> Option<u64> {
    std::fs::metadata(path)
        .ok()
        .filter(|meta| meta.is_file())
        .map(|meta| meta.len())
}

/// Up to `length` bytes of `path` from `offset`.
fn read_range(path: &Path, offset: u64, length: u32) -> Result<Vec<u8>, HfError> {
    let mut file = std::fs::File::open(path).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => HfError::Missing,
        _ => HfError::Storage,
    })?;
    let size = file.metadata().map_err(|_| HfError::Storage)?.len();
    if offset > size {
        return Err(HfError::BadRequest);
    }
    file.seek(SeekFrom::Start(offset))
        .map_err(|_| HfError::Storage)?;
    let want = u64::from(length).min(size - offset);
    let mut out = Vec::with_capacity(usize::try_from(want).map_err(|_| HfError::TooLarge)?);
    file.take(want)
        .read_to_end(&mut out)
        .map_err(|_| HfError::Storage)?;
    Ok(out)
}

/// Bytes the cache under `root` holds now, without `location` (the file a
/// download replaces) and its `.part` file.
async fn cache_bytes_besides(root: &Path, location: &Path) -> Result<u64, HfError> {
    let root = root.to_path_buf();
    let location = location.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let part = cache::part_location(&location);
        quota::bytes_on_disk(&root, &[location.as_path(), part.as_path()])
    })
    .await
    .map_err(|_| HfError::Storage)
}

/// Downloads a pinned file into the model cache, reporting progress on
/// `on_progress`, and returns its size. `expected` (size and SHA-256) is
/// required: without it nothing is downloaded (`hf:bad_request`). A file
/// already in the cache with the expected size is not downloaded again, and
/// a download that would grow the cache past `quota::MAX_CACHE_BYTES` fails
/// with `hf:cache_full`.
#[tauri::command]
pub async fn hf_download(
    app: AppHandle,
    state: State<'_, HfState>,
    id: String,
    url: String,
    expected: Option<ExpectedFile>,
    on_progress: Channel<Progress>,
) -> Result<u64, String> {
    let expected = ExpectedFile::required(expected)?;
    let start = hosts::start_url(&url).ok_or(HfError::Refused)?;
    let file = cache::model_file(&start).ok_or(HfError::NotCacheable)?;
    let root = cache_root(&app)?;
    let location = file.location(&root);
    if file_size(&location) == Some(expected.bytes) {
        let _ = on_progress.send(Progress {
            received: expected.bytes,
            total: Some(expected.bytes),
        });
        return Ok(expected.bytes);
    }
    let job = state.jobs.start(&id, Some(location.clone()))?;
    let on_disk = cache_bytes_besides(&root, &location).await?;
    let _room = state
        .quota
        .reserve(on_disk, expected.bytes, quota::MAX_CACHE_BYTES)?;
    let size = download::download(
        net::get(start, None)?,
        &location,
        Some(&expected),
        &job,
        |progress| {
            let _ = on_progress.send(progress);
        },
    )
    .await?;
    Ok(size)
}

/// Stops the download or stream `id`. Not an error when it is over.
#[tauri::command]
pub async fn hf_cancel(state: State<'_, HfState>, id: String) -> Result<(), String> {
    state.jobs.cancel(&id);
    state.streams.remove(&id);
    Ok(())
}

/// Whether the file a URL names is in the cache (with this size, if given).
#[tauri::command]
pub async fn hf_cached(app: AppHandle, url: String, bytes: Option<u64>) -> Result<bool, String> {
    let location = cached_location(&app, &url)?;
    Ok(file_size(&location).is_some_and(|size| bytes.is_none_or(|wanted| wanted == size)))
}

/// Up to `length` bytes (at most 32 MiB) of a cached file from `offset`, as
/// raw bytes (an `ArrayBuffer` in the window).
#[tauri::command]
pub async fn hf_read(
    app: AppHandle,
    url: String,
    offset: u64,
    length: u32,
) -> Result<Response, String> {
    if length == 0 || length > MAX_READ_BYTES {
        return Err(HfError::BadRequest.into());
    }
    let location = cached_location(&app, &url)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || read_range(&location, offset, length))
        .await
        .map_err(|_| HfError::Storage)??;
    Ok(Response::new(bytes))
}

/// Deletes every cached revision of `repo` (`owner/name`).
#[tauri::command]
pub async fn hf_cache_delete(app: AppHandle, repo: String) -> Result<(), String> {
    let folder = cache::repo_folder(&cache_root(&app)?, &repo).ok_or(HfError::BadRequest)?;
    match std::fs::remove_dir_all(&folder) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(HfError::Storage.into()),
    }
}

/// Sends a GET for `url` and returns the status and size of the answer. Its
/// body is read with `hf_stream_read` and is never stored. Only the model
/// API and repository files can be streamed (`hosts::may_stream`).
#[tauri::command]
pub async fn hf_stream_open(
    state: State<'_, HfState>,
    id: String,
    url: String,
) -> Result<StreamHead, String> {
    let start = hosts::start_url(&url)
        .filter(hosts::may_stream)
        .ok_or(HfError::Refused)?;
    Ok(state.streams.open(&state.jobs, &id, start).await?)
}

/// The next piece of a stream. The last byte is 0 when more follows and 1
/// at the end; the bytes before it are data.
#[tauri::command]
pub async fn hf_stream_read(state: State<'_, HfState>, id: String) -> Result<Response, String> {
    Ok(Response::new(state.streams.read(&id).await?))
}

/// Whether a Rust download sends the user's saved token.
#[cfg(feature = "bria")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Auth {
    None,
    SavedToken,
}

/// Downloads a Hugging Face file for Rust's own use (the Bria models) to
/// `location`. `Auth::SavedToken` sends the user's token, for gated models.
#[cfg(feature = "bria")]
pub(crate) async fn download_for_rust(
    state: &HfState,
    id: &str,
    url: &str,
    location: &Path,
    auth: Auth,
    on_progress: impl FnMut(Progress) + Send,
) -> Result<u64, HfError> {
    let start = hosts::start_url(url).ok_or(HfError::Refused)?;
    let job = state.jobs.start(id, Some(location.to_path_buf()))?;
    let token = match auth {
        Auth::SavedToken => token::saved_token(),
        Auth::None => None,
    };
    let request = net::get(start, token.as_deref())?;
    download::download(request, location, None, &job, on_progress).await
}

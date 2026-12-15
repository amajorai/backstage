//! Download, verify, unpack: the pinned ffmpeg and ffprobe are fetched over
//! HTTPS, checked against the pinned size and SHA-256, and only then
//! unpacked and put in place.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use super::pins::{FfmpegPin, PinnedAsset, PIN_BASE_URL};
use super::{to_hex, FFMPEG_NAME, FFMPEG_PROGRESS_EVENT, FFPROBE_NAME, MAX_DOWNLOAD_BYTES};
use crate::studio::{uuid_v4, StudioError, StudioResult};

/// Largest unpacked executable that is accepted.
const MAX_BINARY_BYTES: u64 = 400 * 1024 * 1024;
const TEMP_PREFIX: &str = "download-";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FfmpegProgress {
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    stage: &'static str,
}

fn emit_progress(app: &AppHandle, downloaded_bytes: u64, total_bytes: Option<u64>, stage: &'static str) {
    let _ = app.emit(
        FFMPEG_PROGRESS_EVENT,
        FfmpegProgress {
            downloaded_bytes,
            total_bytes,
            stage,
        },
    );
}

/// Deletes the listed files when dropped, so no failed step leaves a
/// half-downloaded or unverified file behind.
struct TempFiles(Vec<PathBuf>);

impl Drop for TempFiles {
    fn drop(&mut self) {
        for path in &self.0 {
            if path.exists() {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

fn remove_stale_temp_files(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with(TEMP_PREFIX) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Downloads, verifies and unpacks the pinned ffmpeg and ffprobe. A program
/// that is already in place is skipped: it got there only after its download
/// matched the pinned hash.
pub(super) async fn install_assets(app: &AppHandle, pin: &'static FfmpegPin, dir: &Path) -> StudioResult<()> {
    std::fs::create_dir_all(dir)
        .map_err(|e| StudioError::new(format!("Cannot create the ffmpeg folder: {e}")))?;
    remove_stale_temp_files(dir);

    let wanted: Vec<(&'static PinnedAsset, PathBuf)> = [
        (&pin.ffmpeg, dir.join(FFMPEG_NAME)),
        (&pin.ffprobe, dir.join(FFPROBE_NAME)),
    ]
    .into_iter()
    .filter(|(_, path)| !path.is_file())
    .collect();
    if wanted.is_empty() {
        return Ok(());
    }
    let total: u64 = wanted.iter().map(|(asset, _)| asset.bytes).sum();

    // HTTPS only (rustls). A redirect may change the host (release hosts do
    // that) but never the scheme.
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.url().scheme() != "https" {
                attempt.error("redirect to a URL that is not https")
            } else if attempt.previous().len() >= 5 {
                attempt.error("too many redirects")
            } else {
                attempt.follow()
            }
        }))
        .connect_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| StudioError::new(format!("Cannot start the download: {e}")))?;

    let mut done_before: u64 = 0;
    for (asset, final_path) in &wanted {
        let asset: &'static PinnedAsset = *asset;
        download_asset(app, &client, asset, dir, final_path, done_before, total).await?;
        done_before += asset.bytes;
    }
    Ok(())
}

async fn download_asset(
    app: &AppHandle,
    client: &reqwest::Client,
    asset: &'static PinnedAsset,
    dir: &Path,
    final_path: &Path,
    done_before: u64,
    total: u64,
) -> StudioResult<()> {
    let token_full = uuid_v4();
    let token = &token_full[..8];
    // Both temp files sit in the target folder, so the last rename is atomic.
    let archive_path = dir.join(format!("{TEMP_PREFIX}{token}.part"));
    let binary_tmp = dir.join(format!("{TEMP_PREFIX}{token}.bin"));
    let _cleanup = TempFiles(vec![archive_path.clone(), binary_tmp.clone()]);

    let url = format!("{PIN_BASE_URL}{}", asset.asset);
    let mut response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| StudioError::new(format!("The ffmpeg download failed: {e}")))?;
    if !response.status().is_success() {
        return Err(StudioError::new(format!(
            "The ffmpeg download failed: HTTP {}",
            response.status()
        )));
    }
    if response.url().scheme() != "https" {
        return Err(StudioError::new("The ffmpeg download left https and was stopped."));
    }
    if response
        .content_length()
        .map(|length| length != asset.bytes)
        .unwrap_or(false)
    {
        return Err(StudioError::new(
            "The ffmpeg download does not have the pinned size and was refused.",
        ));
    }

    let mut file = std::fs::File::create(&archive_path)
        .map_err(|e| StudioError::new(format!("Cannot write the download: {e}")))?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    emit_progress(app, done_before, Some(total), "download");
    let mut last_emit = Instant::now();
    loop {
        let next = tokio::time::timeout(Duration::from_secs(60), response.chunk())
            .await
            .map_err(|_| StudioError::new("The ffmpeg download stalled for 60 seconds and was stopped."))?
            .map_err(|e| StudioError::new(format!("The ffmpeg download failed: {e}")))?;
        let Some(chunk) = next else {
            break;
        };
        downloaded += chunk.len() as u64;
        // The size limit: never more than the pinned size (itself at most 300 MB).
        if downloaded > asset.bytes || downloaded > MAX_DOWNLOAD_BYTES {
            return Err(StudioError::new(
                "The ffmpeg download is larger than its pinned size and was stopped.",
            ));
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .map_err(|e| StudioError::new(format!("Cannot write the download: {e}")))?;
        if last_emit.elapsed() >= Duration::from_millis(200) {
            emit_progress(app, done_before + downloaded, Some(total), "download");
            last_emit = Instant::now();
        }
    }
    file.sync_all()
        .map_err(|e| StudioError::new(format!("Cannot write the download: {e}")))?;
    drop(file);
    emit_progress(app, done_before + downloaded, Some(total), "download");

    // Verify BEFORE anything is unpacked or made executable.
    emit_progress(app, done_before + downloaded, Some(total), "verify");
    let actual = to_hex(hasher.finalize().as_slice());
    if downloaded != asset.bytes || !actual.eq_ignore_ascii_case(asset.sha256) {
        // `_cleanup` deletes the file.
        return Err(StudioError::new(format!(
            "The downloaded {} did not match the pinned SHA-256 and was deleted. Expected {}, got {actual}.",
            asset.asset, asset.sha256
        )));
    }

    emit_progress(app, done_before + downloaded, Some(total), "extract");
    let archive_for_task = archive_path.clone();
    let binary_for_task = binary_tmp.clone();
    let final_for_task = final_path.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        unpack_and_place(&archive_for_task, &binary_for_task, &final_for_task)
    })
    .await
    .map_err(|e| StudioError::new(format!("Unpacking ffmpeg failed: {e}")))??;
    Ok(())
}

/// Runs on a blocking thread, after the SHA-256 of the download matched.
/// The download is one gzip-compressed executable: its bytes are inflated
/// into `binary_tmp`, a path built by this module (a gzip stream carries no
/// path that is used), made executable on unix, and renamed into place.
fn unpack_and_place(archive_path: &Path, binary_tmp: &Path, final_path: &Path) -> StudioResult<()> {
    {
        let input = std::io::BufReader::new(std::fs::File::open(archive_path)?);
        let decoder = flate2::read::GzDecoder::new(input);
        let mut out = std::fs::File::create(binary_tmp)?;
        let mut limited = decoder.take(MAX_BINARY_BYTES + 1);
        let copied = std::io::copy(&mut limited, &mut out)
            .map_err(|e| StudioError::new(format!("The ffmpeg download cannot be unpacked: {e}")))?;
        if copied == 0 || copied > MAX_BINARY_BYTES {
            return Err(StudioError::new(
                "The unpacked ffmpeg is empty or larger than 400 MB and was refused.",
            ));
        }
        out.sync_all()?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(binary_tmp, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(binary_tmp, final_path).map_err(|e| {
        StudioError::new(format!(
            "Cannot put ffmpeg in place (is an older one still running?): {e}"
        ))
    })?;
    Ok(())
}

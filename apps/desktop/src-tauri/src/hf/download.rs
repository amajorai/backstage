//! Streams a Hugging Face file to disk. It is written to a `.part` file next
//! to its place, checked against the expected size and SHA-256 while it
//! arrives, and renamed into place only when it matches, so a file in the
//! cache is always complete. A cancel, a stalled connection or a mismatch
//! deletes the `.part` file. There is no resume: a new download starts over.
//!
//! A download the window asks for always has an expected file
//! (`hf_download` refuses one without). Only Rust's own Bria downloads
//! (`download_for_rust`) have none; they are bounded by `MAX_FILE_BYTES`.

use std::io::Write;
use std::path::Path;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::cache::{is_lower_hex, part_location};
use super::error::HfError;
use super::jobs::Job;
use super::net;

/// Largest file a download may write (the biggest model file is 1.2 GB).
pub(crate) const MAX_FILE_BYTES: u64 = 4 * 1024 * 1024 * 1024;

const PROGRESS_EVERY: Duration = Duration::from_millis(100);
const SHA256_HEX_LENGTH: usize = 64;

/// The size and SHA-256 (lowercase hex) a downloaded file must have.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExpectedFile {
    pub bytes: u64,
    pub sha256: String,
}

impl ExpectedFile {
    pub(crate) fn is_valid(&self) -> bool {
        self.bytes <= MAX_FILE_BYTES && is_lower_hex(&self.sha256, SHA256_HEX_LENGTH)
    }

    /// The expected file a download from the window must name: present and
    /// valid, or `BadRequest`.
    pub(crate) fn required(expected: Option<Self>) -> Result<Self, HfError> {
        expected.filter(Self::is_valid).ok_or(HfError::BadRequest)
    }
}

/// Bytes written so far, and the size of the whole file when known.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub received: u64,
    pub total: Option<u64>,
}

/// Whether a finished file is the expected one.
pub(crate) fn matches(expected: Option<&ExpectedFile>, size: u64, sha256_hex: &str) -> bool {
    expected.is_none_or(|file| file.bytes == size && file.sha256 == sha256_hex)
}

/// The size the answer announces, when it fits what is expected.
fn checked_total(
    expected: Option<&ExpectedFile>,
    announced: Option<u64>,
) -> Result<Option<u64>, HfError> {
    if let (Some(file), Some(length)) = (expected, announced) {
        if file.bytes != length {
            return Err(HfError::Mismatch);
        }
    }
    let total = expected.map(|file| file.bytes).or(announced);
    if total.is_some_and(|bytes| bytes > MAX_FILE_BYTES) {
        return Err(HfError::TooLarge);
    }
    Ok(total)
}

/// Writes the body to `part`. Returns its size and SHA-256 (lowercase hex).
async fn write_part(
    mut response: reqwest::Response,
    part: &Path,
    limit: u64,
    total: Option<u64>,
    job: &Job,
    on_progress: &mut (impl FnMut(Progress) + Send),
) -> Result<(u64, String), HfError> {
    let mut file = std::fs::File::create(part).map_err(|_| HfError::Storage)?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut reported = Instant::now();
    on_progress(Progress { received, total });
    loop {
        let more = net::next_piece(&mut response, job, |piece| {
            received = received.saturating_add(piece.len() as u64);
            if received > limit {
                return Err(HfError::TooLarge);
            }
            hasher.update(piece);
            file.write_all(piece).map_err(|_| HfError::Storage)
        })
        .await?;
        if !more || reported.elapsed() >= PROGRESS_EVERY {
            on_progress(Progress { received, total });
            reported = Instant::now();
        }
        if !more {
            break;
        }
    }
    file.sync_all().map_err(|_| HfError::Storage)?;
    Ok((received, format!("{:x}", hasher.finalize())))
}

/// Downloads with `request` into `location`. Returns the size of the file.
pub(crate) async fn download(
    request: reqwest::RequestBuilder,
    location: &Path,
    expected: Option<&ExpectedFile>,
    job: &Job,
    mut on_progress: impl FnMut(Progress) + Send,
) -> Result<u64, HfError> {
    if expected.is_some_and(|file| !file.is_valid()) {
        return Err(HfError::BadRequest);
    }
    let response = net::send(request, job).await?;
    let total = checked_total(expected, response.content_length())?;
    let limit = expected.map_or(MAX_FILE_BYTES, |file| file.bytes);
    if let Some(folder) = location.parent() {
        std::fs::create_dir_all(folder).map_err(|_| HfError::Storage)?;
    }
    let part = part_location(location);
    let written = write_part(response, &part, limit, total, job, &mut on_progress).await;
    let outcome = written.and_then(|(size, sha256_hex)| {
        if job.is_cancelled() {
            return Err(HfError::Cancelled);
        }
        if !matches(expected, size, &sha256_hex) {
            return Err(HfError::Mismatch);
        }
        std::fs::rename(&part, location).map_err(|_| HfError::Storage)?;
        Ok(size)
    });
    if outcome.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    const SHA: &str = "ba8e4007c65f4bb4358ffe2ecc13d9ccc7a10351151065242b5c3a943e685742";

    fn expected(bytes: u64, sha256: &str) -> ExpectedFile {
        ExpectedFile {
            bytes,
            sha256: sha256.to_string(),
        }
    }

    #[test]
    fn an_expected_file_needs_a_lowercase_sha256() {
        assert!(expected(102_132, SHA).is_valid());
        assert!(!expected(102_132, &SHA.to_uppercase()).is_valid());
        assert!(!expected(102_132, &SHA[..63]).is_valid());
        assert!(!expected(102_132, "").is_valid());
        assert!(!expected(MAX_FILE_BYTES + 1, SHA).is_valid());
    }

    #[test]
    fn a_download_from_the_window_needs_a_valid_expected_file() {
        assert_eq!(ExpectedFile::required(None).err(), Some(HfError::BadRequest));
        let upper = expected(102_132, &SHA.to_uppercase());
        assert_eq!(ExpectedFile::required(Some(upper)).err(), Some(HfError::BadRequest));
        let huge = expected(MAX_FILE_BYTES + 1, SHA);
        assert_eq!(ExpectedFile::required(Some(huge)).err(), Some(HfError::BadRequest));
        let file = ExpectedFile::required(Some(expected(102_132, SHA))).expect("valid");
        assert_eq!((file.bytes, file.sha256.as_str()), (102_132, SHA));
    }

    #[test]
    fn a_file_matches_only_with_its_size_and_hash() {
        let file = expected(102_132, SHA);
        assert!(matches(Some(&file), 102_132, SHA));
        assert!(!matches(Some(&file), 102_131, SHA));
        assert!(!matches(Some(&file), 102_132, &"0".repeat(64)));
        assert!(matches(None, 7, "anything"));
    }

    #[test]
    fn an_announced_size_must_fit_the_expected_one() {
        let file = expected(10, SHA);
        assert_eq!(checked_total(Some(&file), Some(10)), Ok(Some(10)));
        assert_eq!(checked_total(Some(&file), None), Ok(Some(10)));
        assert_eq!(checked_total(Some(&file), Some(11)), Err(HfError::Mismatch));
        assert_eq!(checked_total(None, Some(5)), Ok(Some(5)));
        assert_eq!(checked_total(None, None), Ok(None));
        assert_eq!(
            checked_total(None, Some(MAX_FILE_BYTES + 1)),
            Err(HfError::TooLarge)
        );
    }
}

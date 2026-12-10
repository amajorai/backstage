//! A bound on the model cache, so the window cannot fill the disk through
//! `hf_download`, whatever it asks for.
//!
//! A download may start only when the files already in the cache, the
//! downloads still running and the new file fit in `MAX_CACHE_BYTES`
//! together. Each running download reserves its expected size until it
//! ends, so downloads started at the same time cannot pass the check
//! together. The file a download replaces, and its own `.part` file, are not
//! counted. Rust's own downloads (Bria, `download_for_rust`) write outside
//! this cache and are not bounded here.

use std::path::Path;
use std::sync::{Arc, Mutex};

use super::error::HfError;

/// Largest the cache may grow: 6 GiB. Parakeet is the only model kept there:
/// both of its encoders with the shared files take 1.78 GiB at one
/// revision, so a later revision fits next to an old one with room to spare.
pub(crate) const MAX_CACHE_BYTES: u64 = 6 * 1024 * 1024 * 1024;

/// Folders below the cache root: owner, repo, revision and up to four file
/// parts (`cache.rs`). Anything deeper is not the app's and is not walked.
const MAX_WALK_DEPTH: usize = 8;

/// Bytes reserved by the downloads running now.
#[derive(Default, Clone)]
pub(crate) struct Quota(Arc<Mutex<u64>>);

/// One download's share of the cache, given back when it is dropped.
pub(crate) struct Reservation {
    quota: Quota,
    bytes: u64,
}

/// Whether `wanted` more bytes fit next to `on_disk` and `reserved`.
pub(crate) fn fits(on_disk: u64, reserved: u64, wanted: u64, limit: u64) -> bool {
    on_disk
        .checked_add(reserved)
        .and_then(|used| used.checked_add(wanted))
        .is_some_and(|total| total <= limit)
}

impl Quota {
    /// Reserves `bytes` for a download when it fits under `limit` with the
    /// `on_disk` bytes already kept and every other reservation.
    pub(crate) fn reserve(
        &self,
        on_disk: u64,
        bytes: u64,
        limit: u64,
    ) -> Result<Reservation, HfError> {
        let mut reserved = self.0.lock().map_err(|_| HfError::Busy)?;
        if !fits(on_disk, *reserved, bytes, limit) {
            return Err(HfError::CacheFull);
        }
        *reserved += bytes;
        Ok(Reservation {
            quota: self.clone(),
            bytes,
        })
    }

    #[cfg(test)]
    pub(crate) fn reserved(&self) -> u64 {
        self.0.lock().map(|reserved| *reserved).unwrap_or(0)
    }
}

impl Drop for Reservation {
    fn drop(&mut self) {
        if let Ok(mut reserved) = self.quota.0.lock() {
            *reserved = reserved.saturating_sub(self.bytes);
        }
    }
}

/// Bytes of every file under `root`, except the paths in `skip`. Links are
/// not followed. A folder that cannot be read counts as empty.
pub(crate) fn bytes_on_disk(root: &Path, skip: &[&Path]) -> u64 {
    walk(root, skip, 0)
}

fn walk(folder: &Path, skip: &[&Path], depth: usize) -> u64 {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return 0;
    };
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        // Not followed through links, on Windows and Unix alike.
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let path = entry.path();
        if meta.is_dir() && depth < MAX_WALK_DEPTH {
            total = total.saturating_add(walk(&path, skip, depth + 1));
        } else if meta.is_file() && !skip.contains(&path.as_path()) {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

#[cfg(test)]
#[path = "quota_tests.rs"]
mod tests;

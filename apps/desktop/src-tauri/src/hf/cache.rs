//! Where downloaded model files live: `<app data>/models/hf/<owner>/<repo>/
//! <revision>/<file>`. Pure path logic, no file is touched here.
//!
//! Only files pinned to a commit can be kept: their URL is
//! `https://huggingface.co/<owner>/<repo>/resolve/<40 hex commit>/<file>`,
//! so what is on disk never goes stale. Every part of the path comes from a
//! fixed alphabet, so no URL can name a file outside the cache folder.

use std::path::{Path, PathBuf};

use reqwest::Url;

/// Folder of the cache under the app data folder.
pub(crate) const CACHE_FOLDERS: [&str; 2] = ["models", "hf"];

/// Suffix of a file still being downloaded.
pub(crate) const PART_SUFFIX: &str = ".part";

const MAX_SEGMENT_BYTES: usize = 96;
const MAX_FILE_DEPTH: usize = 4;
const COMMIT_HEX_LENGTH: usize = 40;

/// A model file of a Hugging Face repository at one commit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ModelFile {
    pub owner: String,
    pub repo: String,
    pub revision: String,
    pub file: Vec<String>,
}

/// Names Windows keeps for devices, whatever the case and extension.
const WINDOWS_DEVICE_NAMES: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// A name Windows would not keep as written: a device name (`NUL`,
/// `com1.onnx`) or a name ending in a dot or a space, which Windows drops.
fn is_windows_alias(segment: &str) -> bool {
    let stem = segment.split('.').next().unwrap_or(segment);
    segment.ends_with('.')
        || segment.ends_with(' ')
        || WINDOWS_DEVICE_NAMES
            .iter()
            .any(|name| stem.eq_ignore_ascii_case(name))
}

/// A name Hugging Face allows for a user, repository or file part: letters,
/// digits, `-`, `_` and `.`, not starting with a dot, so never `.` or `..`.
/// Names Windows aliases (`is_windows_alias`) are refused on every system,
/// so a cache path means the same file everywhere.
pub(crate) fn is_safe_segment(segment: &str) -> bool {
    !segment.is_empty()
        && segment.len() <= MAX_SEGMENT_BYTES
        && !segment.starts_with('.')
        && segment
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
        && !is_windows_alias(segment)
}

/// `text` is exactly `length` lowercase hex digits (a commit or a SHA-256).
pub(crate) fn is_lower_hex(text: &str, length: usize) -> bool {
    text.len() == length
        && text
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_commit(revision: &str) -> bool {
    is_lower_hex(revision, COMMIT_HEX_LENGTH)
}

/// The model file a URL names, when it can be kept in the cache. The URL
/// must already have passed `hosts::start_url`.
pub(crate) fn model_file(url: &Url) -> Option<ModelFile> {
    if url.query().is_some() {
        return None;
    }
    let segments: Vec<&str> = url.path_segments()?.collect();
    let [owner, repo, "resolve", revision, file @ ..] = segments.as_slice() else {
        return None;
    };
    let file_ok = !file.is_empty()
        && file.len() <= MAX_FILE_DEPTH
        && file.iter().all(|part| is_safe_segment(part));
    if !(is_safe_segment(owner) && is_safe_segment(repo) && is_commit(revision) && file_ok) {
        return None;
    }
    Some(ModelFile {
        owner: owner.to_string(),
        repo: repo.to_string(),
        revision: revision.to_string(),
        file: file.iter().map(|part| part.to_string()).collect(),
    })
}

impl ModelFile {
    /// Where the finished file is kept under the cache folder `root`.
    pub(crate) fn location(&self, root: &Path) -> PathBuf {
        let mut path = root.join(&self.owner).join(&self.repo).join(&self.revision);
        for part in &self.file {
            path.push(part);
        }
        path
    }
}

/// Where a file is written while it downloads: next to the finished one.
pub(crate) fn part_location(location: &Path) -> PathBuf {
    let mut name = location.as_os_str().to_owned();
    name.push(PART_SUFFIX);
    PathBuf::from(name)
}

/// The folder of every kept revision of `repo_id` (`owner/repo`).
pub(crate) fn repo_folder(root: &Path, repo_id: &str) -> Option<PathBuf> {
    let (owner, repo) = repo_id.split_once('/')?;
    (is_safe_segment(owner) && is_safe_segment(repo)).then(|| root.join(owner).join(repo))
}

/// The cache folder under the app data folder.
pub(crate) fn cache_root(app_data: &Path) -> PathBuf {
    CACHE_FOLDERS
        .iter()
        .fold(app_data.to_path_buf(), |path, folder| path.join(folder))
}

#[cfg(test)]
#[path = "cache_tests.rs"]
mod tests;

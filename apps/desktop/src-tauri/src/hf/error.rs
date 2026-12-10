//! The answers a Hugging Face command fails with. Fixed codes: no URL,
//! header, token or path ever reaches one. `src/lib/hf-download.ts` turns
//! them into messages.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HfError {
    /// The URL is not on Hugging Face, or a redirect left it.
    Refused,
    /// An argument is malformed (id, range, checksum).
    BadRequest,
    /// The URL does not name a file pinned to a commit.
    NotCacheable,
    /// The id is in use, the file is being written, or too much is open.
    Busy,
    Cancelled,
    Network,
    Timeout,
    /// Hugging Face answered 401 or 403 (a gated model).
    Unauthorized,
    /// Any other answer that is not a success.
    Http(u16),
    /// The file's size or SHA-256 is not the expected one.
    Mismatch,
    TooLarge,
    /// The model cache has no room for the file (`quota.rs`).
    CacheFull,
    /// The cache folder could not be written or read.
    Storage,
    /// The file is not in the cache.
    Missing,
    /// The stream is over or was never opened.
    Gone,
}

impl HfError {
    pub(crate) fn code(self) -> String {
        let fixed = match self {
            Self::Http(status) => return format!("hf:http:{status}"),
            Self::Refused => "refused",
            Self::BadRequest => "bad_request",
            Self::NotCacheable => "not_cacheable",
            Self::Busy => "busy",
            Self::Cancelled => "cancelled",
            Self::Network => "network",
            Self::Timeout => "timeout",
            Self::Unauthorized => "unauthorized",
            Self::Mismatch => "mismatch",
            Self::TooLarge => "too_large",
            Self::CacheFull => "cache_full",
            Self::Storage => "storage",
            Self::Missing => "missing",
            Self::Gone => "gone",
        };
        format!("hf:{fixed}")
    }
}

impl From<HfError> for String {
    fn from(error: HfError) -> Self {
        error.code()
    }
}

/// The error for an answer that is not a success.
pub(crate) fn status_error(status: reqwest::StatusCode) -> HfError {
    match status.as_u16() {
        401 | 403 => HfError::Unauthorized,
        other => HfError::Http(other),
    }
}

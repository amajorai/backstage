//! Downloads and streams in flight: one cancel switch per id, and at most
//! one writer per cache file. A `Job` frees both when it is dropped, however
//! its command ends.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use tokio::sync::watch;

use super::error::HfError;

/// Downloads and streams that may be open at once.
pub(crate) const MAX_JOBS: usize = 8;

const MAX_ID_BYTES: usize = 64;

#[derive(Default)]
struct Inner {
    cancels: HashMap<String, watch::Sender<bool>>,
    files: HashSet<PathBuf>,
}

#[derive(Default, Clone)]
pub(crate) struct Jobs(Arc<Mutex<Inner>>);

/// One download or stream. Dropping it ends its registration.
pub(crate) struct Job {
    jobs: Jobs,
    id: String,
    file: Option<PathBuf>,
    cancel: watch::Receiver<bool>,
}

/// An id the window picks: 1 to 64 ASCII letters, digits, `-` or `_`.
pub(crate) fn is_valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_BYTES
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

impl Jobs {
    /// Registers a job under `id`, writing `file` when it has one.
    pub(crate) fn start(&self, id: &str, file: Option<PathBuf>) -> Result<Job, HfError> {
        if !is_valid_id(id) {
            return Err(HfError::BadRequest);
        }
        let mut inner = self.0.lock().map_err(|_| HfError::Busy)?;
        if inner.cancels.contains_key(id) || inner.cancels.len() >= MAX_JOBS {
            return Err(HfError::Busy);
        }
        if let Some(path) = &file {
            if !inner.files.insert(path.clone()) {
                return Err(HfError::Busy);
            }
        }
        let (sender, cancel) = watch::channel(false);
        inner.cancels.insert(id.to_string(), sender);
        Ok(Job {
            jobs: self.clone(),
            id: id.to_string(),
            file,
            cancel,
        })
    }

    /// Asks the job `id` to stop. Not an error when it is already over.
    pub(crate) fn cancel(&self, id: &str) {
        if let Ok(inner) = self.0.lock() {
            if let Some(sender) = inner.cancels.get(id) {
                sender.send_replace(true);
            }
        }
    }

    #[cfg(test)]
    pub(crate) fn open_count(&self) -> usize {
        self.0.lock().map(|inner| inner.cancels.len()).unwrap_or(0)
    }
}

impl Job {
    /// Resolves once the job is cancelled; never before.
    pub(crate) async fn cancelled(&self) {
        let mut cancel = self.cancel.clone();
        let closed = cancel.wait_for(|stop| *stop).await.is_err();
        if closed {
            std::future::pending::<()>().await;
        }
    }

    pub(crate) fn is_cancelled(&self) -> bool {
        *self.cancel.borrow()
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        if let Ok(mut inner) = self.jobs.0.lock() {
            inner.cancels.remove(&self.id);
            if let Some(path) = &self.file {
                inner.files.remove(path);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_is_short_and_plain() {
        assert!(is_valid_id("parakeet-vocab_1"));
        let long = "a".repeat(MAX_ID_BYTES + 1);
        for id in ["", "a b", "a/b", "../x", "x\n", long.as_str()] {
            assert!(!is_valid_id(id), "{id:?}");
        }
    }

    #[test]
    fn an_id_and_a_file_are_used_by_one_job_at_a_time() {
        let jobs = Jobs::default();
        let file = PathBuf::from("cache").join("model.onnx");
        let first = jobs.start("a", Some(file.clone())).expect("first job");
        assert_eq!(jobs.start("a", None).err(), Some(HfError::Busy));
        assert_eq!(jobs.start("b", Some(file.clone())).err(), Some(HfError::Busy));
        drop(first);
        assert_eq!(jobs.open_count(), 0);
        assert!(jobs.start("b", Some(file)).is_ok());
    }

    #[test]
    fn a_cancel_reaches_only_its_job() {
        let jobs = Jobs::default();
        let a = jobs.start("a", None).expect("job a");
        let b = jobs.start("b", None).expect("job b");
        jobs.cancel("a");
        jobs.cancel("not-open");
        assert!(a.is_cancelled());
        assert!(!b.is_cancelled());
    }

    #[test]
    fn the_number_of_open_jobs_is_bounded() {
        let jobs = Jobs::default();
        let open: Vec<Job> = (0..MAX_JOBS)
            .map(|n| jobs.start(&format!("job{n}"), None).expect("job"))
            .collect();
        assert_eq!(jobs.start("one-more", None).err(), Some(HfError::Busy));
        drop(open);
        assert!(jobs.start("one-more", None).is_ok());
    }
}

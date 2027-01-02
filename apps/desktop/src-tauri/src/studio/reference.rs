//! Measures a video of the reference library with ffmpeg: how much the
//! picture changes in every frame, small stills, pauses and loudness. The
//! webview makes the findings out of these numbers.
//!
//! The contract with the webview is
//! `apps/desktop/src/studio/lib/native-reference.ts`.
//!
//! The stills are in `<app_data>/references/<reference id>/frames/`. They are
//! made in `frames.part` next to it, which is renamed when all is done, so
//! `frames` is never half written. What a run that was cut short left in a
//! `frames.part` is deleted by the next run.
//!
//! What reaches the ffmpeg command line from the webview is the path of the
//! video: absolute, checked and one argument of its own. Reference ids and
//! file names of stills are checked before they become part of a path.
//!
//! Where things are: `reference/plan.rs` which stills are taken and the
//! command, `reference/report.rs` what ffmpeg prints, `reference/run.rs` one
//! run. The commands and the folders are here.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Notify;

use super::{app_data_dir, ffmpeg, lock, require_readable_file, StudioError, StudioResult, StudioState};

mod plan;
mod report;
mod run;

use run::{cancelled, measure_file};

pub const REFERENCE_PROGRESS_EVENT: &str = "studio-reference-progress";

/// Folder under the app data folder with one folder per reference.
const REFERENCES_FOLDER: &str = "references";
const FRAMES_FOLDER: &str = "frames";
const WORK_FOLDER: &str = "frames.part";
/// How long a job may take to end after it was told to.
const STOP_TIMEOUT: Duration = Duration::from_secs(5);
/// The smallest step of the progress that is passed on.
const PROGRESS_STEP: f64 = 0.005;
/// Windows can hold on to a file for a moment after it was closed.
const TRIES: u32 = 10;
const WAIT: Duration = Duration::from_millis(100);

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SceneScore {
    pub at_ms: u64,
    pub score: f64,
    /// Mean score of the other frames within half a second.
    pub around: f64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FrameSample {
    pub at_ms: u64,
    pub name: String,
    /// 0 for a still of the whole video, else the number of its burst.
    pub burst: u32,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Silence {
    pub start_ms: f64,
    pub end_ms: f64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Loudness {
    /// LUFS.
    pub integrated: f64,
    /// LU.
    pub range: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RawReference {
    pub duration_ms: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub has_audio: bool,
    pub scenes: Vec<SceneScore>,
    pub frames: Vec<FrameSample>,
    pub silences: Vec<Silence>,
    pub loudness: Option<Loudness>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceProgress {
    pub job_id: String,
    pub fraction: f64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MeasureReferenceArgs {
    pub job_id: String,
    pub reference_id: String,
    pub path: String,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeepReferenceFramesArgs {
    pub reference_id: String,
    pub keep: Vec<String>,
}

// ---------------------------------------------------------------------------
// Running jobs
// ---------------------------------------------------------------------------

struct Job {
    reference_id: String,
    /// Wakes the task that owns the running ffmpeg, which then kills it.
    cancel: Notify,
}

#[derive(Default)]
pub(crate) struct RunningJobs(Mutex<HashMap<String, Arc<Job>>>);

impl RunningJobs {
    /// Registers a job. It is taken off again when the guard is dropped.
    fn begin(self: &Arc<Self>, job_id: &str, reference_id: &str) -> StudioResult<JobGuard> {
        let mut jobs = lock(&self.0);
        if jobs.contains_key(job_id) || jobs.values().any(|job| job.reference_id == reference_id) {
            return Err(StudioError::new("This video is already being read."));
        }
        let job = Arc::new(Job { reference_id: reference_id.to_string(), cancel: Notify::new() });
        jobs.insert(job_id.to_string(), job.clone());
        Ok(JobGuard { running: self.clone(), job_id: job_id.to_string(), job })
    }

    fn reference_ids(&self) -> HashSet<String> {
        lock(&self.0).values().map(|job| job.reference_id.clone()).collect()
    }

    /// Stops the jobs `chosen` picks (job id, reference id) and waits until
    /// they are gone. False when one is still there after `STOP_TIMEOUT`.
    async fn stop(&self, chosen: impl Fn(&str, &str) -> bool) -> bool {
        let deadline = Instant::now() + STOP_TIMEOUT;
        loop {
            let mut left = false;
            for (id, job) in lock(&self.0).iter() {
                if chosen(id, &job.reference_id) {
                    job.cancel.notify_one();
                    left = true;
                }
            }
            if !left || Instant::now() >= deadline {
                return !left;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
}

struct JobGuard {
    running: Arc<RunningJobs>,
    job_id: String,
    job: Arc<Job>,
}

impl Drop for JobGuard {
    fn drop(&mut self) {
        lock(&self.running.0).remove(&self.job_id);
    }
}

#[derive(Default)]
pub struct ReferenceState {
    running: Arc<RunningJobs>,
}

impl ReferenceState {
    pub fn new() -> Self {
        Self::default()
    }

    pub(crate) fn shared(&self) -> Arc<RunningJobs> {
        self.running.clone()
    }
}

/// Called at app exit (see `studio::shutdown_blocking`): ends every job.
pub(crate) async fn shutdown(running: Arc<RunningJobs>) {
    running.stop(|_, _| true).await;
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

/// A reference id, which names a folder: letters, digits, `-` and `_` only.
fn checked_id(id: &str) -> StudioResult<&str> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(id)
    } else {
        Err(StudioError::new("That is not a reference."))
    }
}

/// True for a name `plan::still_name` gives: `f_`, digits and `.jpg`.
fn is_still_name(name: &str) -> bool {
    name.strip_prefix("f_")
        .and_then(|rest| rest.strip_suffix(".jpg"))
        .is_some_and(|digits| (8..=16).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit()))
}

fn references_root(app: &AppHandle) -> StudioResult<PathBuf> {
    Ok(app_data_dir(app)?.join(REFERENCES_FOLDER))
}

async fn retry(work: impl Fn() -> std::io::Result<()>) -> std::io::Result<()> {
    let mut result = work();
    for _ in 1..TRIES {
        if result.is_ok() {
            break;
        }
        tokio::time::sleep(WAIT).await;
        result = work();
    }
    result
}

/// Deletes a folder with all in it. One that is not there is no error.
async fn remove_folder(dir: &Path) -> std::io::Result<()> {
    retry(|| match std::fs::remove_dir_all(dir) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    })
    .await
}

/// Deletes what runs that were cut short left behind, but for the folders of
/// the references in `busy`.
fn clear_half_written(root: &Path, busy: &HashSet<String>) {
    let Ok(references) = std::fs::read_dir(root) else {
        return;
    };
    for reference in references.flatten() {
        if reference.file_name().to_str().is_some_and(|id| busy.contains(id)) {
            continue;
        }
        let work = reference.path().join(WORK_FOLDER);
        if std::fs::symlink_metadata(&work).is_ok() {
            let _ = std::fs::remove_dir_all(&work);
            // Goes only when it is empty: that reference has no stills.
            let _ = std::fs::remove_dir(reference.path());
        }
    }
}

/// An empty `frames.part` in the folder of a reference.
async fn make_work_folder(reference: &Path) -> StudioResult<PathBuf> {
    let work = reference.join(WORK_FOLDER);
    let failed = |e: std::io::Error| StudioError::new(format!("Cannot prepare the folder for the stills: {e}"));
    remove_folder(&work).await.map_err(failed)?;
    std::fs::create_dir_all(&work).map_err(failed)?;
    Ok(work)
}

/// Puts the finished stills in the place of the ones from an earlier run.
async fn place_frames(reference: &Path) -> StudioResult<()> {
    let (work, frames) = (reference.join(WORK_FOLDER), reference.join(FRAMES_FOLDER));
    let failed = |e: std::io::Error| StudioError::new(format!("Cannot put the stills in place: {e}"));
    remove_folder(&frames).await.map_err(failed)?;
    retry(|| std::fs::rename(&work, &frames)).await.map_err(failed)
}

/// Deletes every file in `frames` but the ones in `keep`.
fn keep_only(frames: &Path, keep: &HashSet<&str>) -> std::io::Result<()> {
    let entries = match std::fs::read_dir(frames) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        entries => entries?,
    };
    for entry in entries {
        let entry = entry?;
        let kept = entry.file_name().to_str().is_some_and(|name| keep.contains(name));
        if !kept && !entry.file_type()?.is_dir() {
            std::fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_reference_measure(
    app: AppHandle,
    state: State<'_, StudioState>,
    args: MeasureReferenceArgs,
) -> StudioResult<RawReference> {
    let reference_id = checked_id(&args.reference_id)?;
    if args.job_id.is_empty() || args.job_id.len() > 128 {
        return Err(StudioError::new("The job id is not valid."));
    }
    let file = require_readable_file(&app, &args.path)?;
    let running = state.references.shared();
    // A page that was reloaded knows nothing of the job it had started.
    if !running.stop(|_, reference| reference == reference_id).await {
        return Err(StudioError::new("This video is still being read. Try again in a moment."));
    }
    // Dropped last, after the files of this run have been dealt with.
    let guard = running.begin(&args.job_id, reference_id)?;
    let cancel = &guard.job.cancel;

    let binary = tokio::select! {
        ready = ffmpeg::require_ready(&app, &state.ffmpeg) => ready?,
        _ = cancel.notified() => return Err(cancelled()),
    };
    let root = references_root(&app)?;
    clear_half_written(&root, &running.reference_ids());
    let reference = root.join(reference_id);
    let work = make_work_folder(&reference).await?;

    let mut reported = 0.0_f64;
    let on_progress = |fraction: f64| {
        if fraction - reported >= PROGRESS_STEP {
            reported = fraction;
            let progress = ReferenceProgress { job_id: args.job_id.clone(), fraction };
            let _ = app.emit(REFERENCE_PROGRESS_EVENT, progress);
        }
    };
    let mut result = measure_file(&binary, &file, &work, cancel, on_progress).await;
    if result.is_ok() {
        if let Err(error) = place_frames(&reference).await {
            result = Err(error);
        }
    }
    if result.is_err() {
        let _ = remove_folder(&work).await;
        // Goes only when it is empty: an earlier run left no stills.
        let _ = std::fs::remove_dir(&reference);
    } else {
        let progress = ReferenceProgress { job_id: args.job_id.clone(), fraction: 1.0 };
        let _ = app.emit(REFERENCE_PROGRESS_EVENT, progress);
    }
    result
}

/// Returns when the job has ended and its files are gone.
#[tauri::command]
pub async fn studio_reference_cancel(state: State<'_, StudioState>, job_id: String) -> StudioResult<()> {
    state.references.shared().stop(|id, _| id == job_id).await;
    Ok(())
}

#[tauri::command]
pub async fn studio_reference_keep_frames(app: AppHandle, args: KeepReferenceFramesArgs) -> StudioResult<()> {
    let frames = references_root(&app)?.join(checked_id(&args.reference_id)?).join(FRAMES_FOLDER);
    if let Some(name) = args.keep.iter().find(|name| !is_still_name(name)) {
        return Err(StudioError::new(format!("\"{name}\" is not a still of a reference.")));
    }
    let keep: HashSet<&str> = args.keep.iter().map(String::as_str).collect();
    retry(|| keep_only(&frames, &keep))
        .await
        .map_err(|e| StudioError::new(format!("The stills could not be deleted: {e}")))
}

#[tauri::command]
pub async fn studio_reference_remove(
    app: AppHandle,
    state: State<'_, StudioState>,
    reference_id: String,
) -> StudioResult<()> {
    let reference = references_root(&app)?.join(checked_id(&reference_id)?);
    state.references.shared().stop(|_, id| id == reference_id).await;
    remove_folder(&reference)
        .await
        .map_err(|e| StudioError::new(format!("The stills of the video could not be deleted: {e}")))
}

#[cfg(test)]
#[path = "reference_tests.rs"]
mod tests;

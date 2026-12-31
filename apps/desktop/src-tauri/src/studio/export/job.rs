//! One running export: its state, its progress and the end of it.

use super::*;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct ExportProgress {
    pub(super) job_id: String,
    pub(super) frames: u64,
    pub(super) stage: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) message: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Stage {
    /// Frames are coming in.
    Encoding,
    /// The last frame is in; ffmpeg is completing the file.
    Finishing,
    Done,
    Failed,
    Cancelled,
}

impl Stage {
    pub(super) fn as_str(self) -> &'static str {
        match self {
            Stage::Encoding => "encoding",
            Stage::Finishing => "finishing",
            Stage::Done => "done",
            Stage::Failed => "failed",
            Stage::Cancelled => "cancelled",
        }
    }

    pub(super) fn is_terminal(self) -> bool {
        matches!(self, Stage::Done | Stage::Failed | Stage::Cancelled)
    }
}

pub(super) struct JobState {
    pub(super) stage: Stage,
    /// Why the job failed or was cancelled.
    pub(super) message: Option<String>,
    /// When the job was started or last got a frame.
    pub(super) last_activity: Instant,
}

/// Where the bytes of `studio_export_write` go.
pub(super) enum Sink {
    /// ffmpeg's stdin (MP4, WebM).
    Pipe(ChildStdin),
    /// The work file that keeps the frames for the two GIF passes.
    File(Arc<Mutex<std::fs::File>>),
    Closed,
}

pub(super) struct GifPlan {
    pub(super) binary: ReadyBinary,
    pub(super) video_input: ExportVideoInput,
    pub(super) fps: u32,
    pub(super) width: u32,
    pub(super) height: u32,
    /// The work file with the frames as the webview sent them.
    pub(super) source: PathBuf,
    pub(super) palette: PathBuf,
}

pub(super) enum Mode {
    /// ffmpeg runs for the whole job. `exit` turns to `Some(success)` when it has ended.
    Pipe { exit: watch::Receiver<Option<bool>> },
    /// ffmpeg runs twice, in `studio_export_finish`.
    Gif(GifPlan),
}

pub(super) struct Job {
    pub(super) id: String,
    pub(super) output: PathBuf,
    pub(super) part: PathBuf,
    /// Files of this job in the work folder.
    pub(super) work_files: Vec<PathBuf>,
    pub(super) state: Mutex<JobState>,
    /// Held by the write that is under way, and while the sound of a long
    /// export is made (`start_long_sound`).
    pub(super) sink: Arc<tokio::sync::Mutex<Sink>>,
    /// Frames written so far, for the progress event.
    pub(super) frames: AtomicU64,
    pub(super) writes: AtomicU64,
    pub(super) bytes: AtomicU64,
    /// True once the partial file and the work files have been dealt with.
    pub(super) released: AtomicBool,
    /// Wakes the task that owns the running ffmpeg, which then kills it.
    pub(super) kill: Notify,
    pub(super) stderr: StderrTail,
    pub(super) mode: Mode,
}

impl Job {
    pub(super) fn new(id: &str, plan: &Plan, work_files: Vec<PathBuf>, sink: Sink, stderr: StderrTail, mode: Mode) -> Self {
        Self {
            id: id.to_string(),
            output: plan.output.clone(),
            part: plan.part.clone(),
            work_files,
            state: Mutex::new(JobState {
                stage: Stage::Encoding,
                message: None,
                last_activity: Instant::now(),
            }),
            sink: Arc::new(tokio::sync::Mutex::new(sink)),
            frames: AtomicU64::new(0),
            writes: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            released: AtomicBool::new(false),
            kill: Notify::new(),
            stderr,
            mode,
        }
    }

    pub(super) fn stage(&self) -> Stage {
        lock(&self.state).stage
    }

    pub(super) fn is_gif(&self) -> bool {
        matches!(self.mode, Mode::Gif(_))
    }

    /// Moves the job to `to` and returns the stage it was in. Returns None,
    /// and changes nothing, when the job has already ended or is in `to`.
    pub(super) fn advance(&self, to: Stage, message: Option<String>) -> Option<Stage> {
        let mut state = lock(&self.state);
        let previous = state.stage;
        if previous.is_terminal() || previous == to {
            return None;
        }
        state.stage = to;
        if message.is_some() {
            state.message = message;
        }
        Some(previous)
    }

    pub(super) fn touch(&self) {
        lock(&self.state).last_activity = Instant::now();
    }

    /// The sentence for a command that cannot go on with this job.
    pub(super) fn failure_text(&self) -> String {
        let state = lock(&self.state);
        if let Some(message) = state.message.as_ref() {
            return message.clone();
        }
        let text = match state.stage {
            Stage::Cancelled => "The export was cancelled.",
            Stage::Done => "The export is already finished.",
            Stage::Finishing => "The export is already being finished.",
            _ => "The export is not running.",
        };
        text.to_string()
    }

    /// Deletes the partial file and the work files and frees the output path
    /// for the next export. Runs once per job, and only at a point where no
    /// ffmpeg of this job is alive (an open file cannot be deleted on
    /// Windows). After a successful rename the partial file no longer exists
    /// and only the work files are left to delete.
    pub(super) fn release(&self, shared: &ExportShared) {
        if self.released.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = std::fs::remove_file(&self.part);
        for file in &self.work_files {
            let _ = std::fs::remove_file(file);
        }
        lock(&shared.parts).remove(&self.part);
    }
}

pub(crate) struct ExportShared {
    pub(super) jobs: Mutex<HashMap<String, Arc<Job>>>,
    /// The partial files of jobs that are not released yet. Two jobs never
    /// write the same partial file, and a job never deletes another job's.
    pub(super) parts: Mutex<HashSet<PathBuf>>,
}

pub(crate) type SharedExports = Arc<ExportShared>;

pub struct ExportState {
    pub(super) shared: SharedExports,
}

impl ExportState {
    pub fn new() -> Self {
        Self {
            shared: Arc::new(ExportShared {
                jobs: Mutex::new(HashMap::new()),
                parts: Mutex::new(HashSet::new()),
            }),
        }
    }

    pub(crate) fn shared(&self) -> SharedExports {
        self.shared.clone()
    }
}

impl Default for ExportState {
    fn default() -> Self {
        Self::new()
    }
}

pub(super) fn emit_progress(app: &AppHandle, job: &Job) {
    let (stage, message) = {
        let state = lock(&job.state);
        (state.stage, state.message.clone())
    };
    let message = if matches!(stage, Stage::Failed | Stage::Cancelled) {
        message
    } else {
        None
    };
    let _ = app.emit(
        EXPORT_PROGRESS_EVENT,
        ExportProgress {
            job_id: job.id.clone(),
            frames: job.frames.load(Ordering::SeqCst),
            stage: stage.as_str(),
            message,
        },
    );
}

/// Ends a job as failed or cancelled and tells the webview. A running ffmpeg
/// is killed by the task that owns it, and that task deletes the files once
/// the process is gone. Returns false when the job had already ended.
pub(super) async fn end_job(app: &AppHandle, shared: &ExportShared, job: &Job, to: Stage, message: String) -> bool {
    let Some(previous) = job.advance(to, Some(message)) else {
        return false;
    };
    job.kill.notify_one();
    if job.is_gif() && previous == Stage::Encoding {
        // No ffmpeg has run yet: the frames are only in the work file. The
        // lock is free as soon as a write that is under way has ended.
        *job.sink.lock().await = Sink::Closed;
        job.release(shared);
    }
    emit_progress(app, job);
    true
}

/// Waits until the ffmpeg of a pipe job has ended. True when it ended well.
pub(super) async fn wait_exit(mut exit: watch::Receiver<Option<bool>>) -> bool {
    loop {
        let current = *exit.borrow();
        if let Some(success) = current {
            return success;
        }
        if exit.changed().await.is_err() {
            // The watcher is gone without an answer.
            let last = *exit.borrow();
            return last.unwrap_or(false);
        }
    }
}

/// Reads ffmpeg's `-progress` output and passes the frame count on.
pub(super) async fn read_progress(app: AppHandle, job: Arc<Job>, stdout: ChildStdout) {
    let mut parser = ProgressParser::default();
    ffmpeg::read_lines_lossy(stdout, move |line| {
        let Some(block) = parser.feed(line) else {
            return;
        };
        job.frames.store(block.frame, Ordering::SeqCst);
        if !job.stage().is_terminal() {
            emit_progress(&app, &job);
        }
    })
    .await;
}

/// Owns the ffmpeg of a pipe job: waits for its end, or kills it when asked.
pub(super) async fn watch_child(
    app: AppHandle,
    shared: SharedExports,
    job: Arc<Job>,
    mut child: Child,
    exit_tx: watch::Sender<Option<bool>>,
) {
    let waited = tokio::select! {
        status = child.wait() => Some(status),
        _ = job.kill.notified() => None,
    };
    let success = match waited {
        Some(Ok(status)) => status.success(),
        Some(Err(_)) => false,
        None => {
            let _ = child.kill().await;
            false
        }
    };
    if job.stage() == Stage::Encoding {
        // ffmpeg ended while the webview was still sending frames. A moment
        // for the stderr reader, so the message says why.
        tokio::time::sleep(Duration::from_millis(100)).await;
        let detail = job.stderr.last(6);
        if job
            .advance(
                Stage::Failed,
                Some(format!("ffmpeg stopped before the export was finished.\n{detail}")),
            )
            .is_some()
        {
            emit_progress(&app, &job);
        }
    }
    // The process is gone. A job that is being finished is left to
    // `finish_pipe`, which renames the file and releases the job itself.
    if matches!(job.stage(), Stage::Failed | Stage::Cancelled) {
        job.release(&shared);
    }
    let _ = exit_tx.send(Some(success));
}

/// Ends a job that gets no more frames (the webview was reloaded or closed
/// in the middle of an export) and, for a GIF job, reports the frames that
/// have arrived, since no ffmpeg runs yet that could report them.
pub(super) fn spawn_watchdog(app: AppHandle, shared: SharedExports, job: Arc<Job>) {
    tauri::async_runtime::spawn(async move {
        let mut reported: u64 = 0;
        loop {
            let tick = Instant::now();
            tokio::time::sleep(Duration::from_millis(500)).await;
            if slept(tick.elapsed()) {
                // No frame could arrive while the PC slept.
                job.touch();
            }
            let (stage, idle) = {
                let state = lock(&job.state);
                (state.stage, state.last_activity.elapsed())
            };
            if stage.is_terminal() {
                break;
            }
            if stage != Stage::Encoding {
                continue;
            }
            // A sink that is taken is at work: ffmpeg is being fed, or the
            // sound of a long export is being made.
            if idle >= IDLE_TIMEOUT && job.sink.try_lock().is_ok() {
                end_job(
                    &app,
                    &shared,
                    &job,
                    Stage::Failed,
                    format!(
                        "The export was stopped: no frame arrived for {} minutes.",
                        IDLE_TIMEOUT.as_secs() / 60
                    ),
                )
                .await;
                break;
            }
            if job.is_gif() {
                let frames = job.frames.load(Ordering::SeqCst);
                if frames != reported {
                    reported = frames;
                    emit_progress(&app, &job);
                }
            }
        }
    });
}

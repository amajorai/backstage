//! Export: ffmpeg turns the frames the webview composed into the final file.
//!
//! The webview draws every output frame with the compositor, encodes it
//! (H.264 Annex B from WebCodecs, or one JPEG per frame) and hands the bytes
//! to `studio_export_write` as a raw IPC body, the job id in the `x-job-id`
//! header. A write resolves when the bytes have been taken, which is the
//! back-pressure for the render loop.
//!
//! MP4 and WebM: ffmpeg runs from `studio_export_start` on and reads the
//! video from its stdin. The sound is cut, sped up, placed and mixed by an
//! ffmpeg filter graph built here from the audio edit list.
//!
//! GIF: a good palette needs every frame twice (one pass to compute the
//! palette, one to apply it). A single pass with `split` would keep every
//! frame in memory, so the incoming frames are kept in a work file under
//! `<app_data>/studio-export/` and ffmpeg runs twice at finish.
//!
//! The result is written to `<output>.part` and renamed on success. Cancel
//! and failure delete the partial file once no ffmpeg holds it any more.
//!
//! What reaches the ffmpeg command line from the webview: numbers (checked
//! and formatted here), two enums, the output path (absolute, checked, see
//! `check_output_path`) and audio file paths (absolute, existing, inside
//! `<app_data>/recordings/`). Every argument is passed on its own; nothing
//! goes through a shell. The filter graph holds numbers and fixed words only.

use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::{watch, Notify};

use super::ffmpeg::{self, ffmpeg_command, ProgressParser, ReadyBinary, StderrTail, StdinMode};
use super::{
    app_data_dir, body_bytes, header_value, lock, recordings_root, require_absolute_file, uuid_v4,
    StudioError, StudioResult, StudioState,
};

pub const EXPORT_PROGRESS_EVENT: &str = "studio-export-progress";

/// Folder under the app data folder for the work files of running exports.
const WORK_FOLDER: &str = "studio-export";

/// One job is the normal case. The second slot keeps a job that a reloaded
/// webview left behind from blocking the next export until it times out.
const MAX_JOBS: usize = 2;
/// Largest single write: one H.264 chunk or one JPEG.
const MAX_WRITE_BYTES: usize = 64 * 1024 * 1024;
/// Largest GIF work file.
const MAX_WORK_FILE_BYTES: u64 = 8 * 1024 * 1024 * 1024;
/// How long ffmpeg may take to accept one write.
const WRITE_TIMEOUT: Duration = Duration::from_secs(60);
/// A job that gets no frame for this long was abandoned by the webview.
const IDLE_TIMEOUT: Duration = Duration::from_secs(300);
/// How long ffmpeg may take to finish the file after the last frame.
const FINISH_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const GIF_PASS_TIMEOUT: Duration = Duration::from_secs(60 * 60);

const MAX_SIDE: u32 = 8192;
const MIN_BITRATE: f64 = 100_000.0;
const MAX_BITRATE: f64 = 200_000_000.0;
/// 10 hours, the upper limit of every time value. A delay of that length is
/// 1,728,000,000 samples at 48 kHz, which still fits the 32-bit number that
/// older ffmpeg versions read the `adelay` sample count into.
const MAX_MEDIA_MS: f64 = 10.0 * 60.0 * 60.0 * 1000.0;
const MAX_AUDIO_SEGMENTS: usize = 512;
const MAX_AUDIO_FILES: usize = 16;
const MIN_SPEED: f64 = 0.1;
const MAX_SPEED: f64 = 16.0;
const MAX_GAIN: f64 = 8.0;
/// Every piece of sound is brought to this rate before it is delayed and mixed.
const MIX_SAMPLE_RATE: u32 = 48_000;
/// A longer filter graph is handed to ffmpeg in a file: a Windows command
/// line holds at most 32,767 characters.
const INLINE_GRAPH_LIMIT: usize = 6000;

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Mp4,
    Webm,
    Gif,
}

impl ExportFormat {
    fn extension(self) -> &'static str {
        match self {
            ExportFormat::Mp4 => "mp4",
            ExportFormat::Webm => "webm",
            ExportFormat::Gif => "gif",
        }
    }
}

#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportVideoInput {
    H264,
    Mjpeg,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AudioEditSegment {
    pub path: String,
    pub media_start_ms: f64,
    pub media_end_ms: f64,
    pub output_start_ms: f64,
    pub speed: f64,
    pub gain: f64,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub output_path: String,
    pub format: ExportFormat,
    pub width: f64,
    pub height: f64,
    pub fps: f64,
    pub duration_ms: f64,
    pub video_input: ExportVideoInput,
    pub video_bitrate: f64,
    #[serde(default)]
    pub audio: Vec<AudioEditSegment>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct ExportProgress {
    job_id: String,
    frames: u64,
    stage: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Stage {
    /// Frames are coming in.
    Encoding,
    /// The last frame is in; ffmpeg is completing the file.
    Finishing,
    Done,
    Failed,
    Cancelled,
}

impl Stage {
    fn as_str(self) -> &'static str {
        match self {
            Stage::Encoding => "encoding",
            Stage::Finishing => "finishing",
            Stage::Done => "done",
            Stage::Failed => "failed",
            Stage::Cancelled => "cancelled",
        }
    }

    fn is_terminal(self) -> bool {
        matches!(self, Stage::Done | Stage::Failed | Stage::Cancelled)
    }
}

struct JobState {
    stage: Stage,
    /// Why the job failed or was cancelled.
    message: Option<String>,
    /// When the job was started or last got a frame.
    last_activity: Instant,
}

/// Where the bytes of `studio_export_write` go.
enum Sink {
    /// ffmpeg's stdin (MP4, WebM).
    Pipe(ChildStdin),
    /// The work file that keeps the frames for the two GIF passes.
    File(Arc<Mutex<std::fs::File>>),
    Closed,
}

struct GifPlan {
    binary: ReadyBinary,
    video_input: ExportVideoInput,
    fps: u32,
    width: u32,
    height: u32,
    /// The work file with the frames as the webview sent them.
    source: PathBuf,
    palette: PathBuf,
}

enum Mode {
    /// ffmpeg runs for the whole job. `exit` turns to `Some(success)` when it has ended.
    Pipe { exit: watch::Receiver<Option<bool>> },
    /// ffmpeg runs twice, in `studio_export_finish`.
    Gif(GifPlan),
}

struct Job {
    id: String,
    output: PathBuf,
    part: PathBuf,
    /// Files of this job in the work folder.
    work_files: Vec<PathBuf>,
    state: Mutex<JobState>,
    sink: tokio::sync::Mutex<Sink>,
    /// Frames written so far, for the progress event.
    frames: AtomicU64,
    writes: AtomicU64,
    bytes: AtomicU64,
    /// True once the partial file and the work files have been dealt with.
    released: AtomicBool,
    /// Wakes the task that owns the running ffmpeg, which then kills it.
    kill: Notify,
    stderr: StderrTail,
    mode: Mode,
}

impl Job {
    fn new(id: &str, plan: &Plan, work_files: Vec<PathBuf>, sink: Sink, stderr: StderrTail, mode: Mode) -> Self {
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
            sink: tokio::sync::Mutex::new(sink),
            frames: AtomicU64::new(0),
            writes: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            released: AtomicBool::new(false),
            kill: Notify::new(),
            stderr,
            mode,
        }
    }

    fn stage(&self) -> Stage {
        lock(&self.state).stage
    }

    fn is_gif(&self) -> bool {
        matches!(self.mode, Mode::Gif(_))
    }

    /// Moves the job to `to` and returns the stage it was in. Returns None,
    /// and changes nothing, when the job has already ended or is in `to`.
    fn advance(&self, to: Stage, message: Option<String>) -> Option<Stage> {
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

    fn touch(&self) {
        lock(&self.state).last_activity = Instant::now();
    }

    /// The sentence for a command that cannot go on with this job.
    fn failure_text(&self) -> String {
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
    fn release(&self, shared: &ExportShared) {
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
    jobs: Mutex<HashMap<String, Arc<Job>>>,
    /// The partial files of jobs that are not released yet. Two jobs never
    /// write the same partial file, and a job never deletes another job's.
    parts: Mutex<HashSet<PathBuf>>,
}

pub(crate) type SharedExports = Arc<ExportShared>;

pub struct ExportState {
    shared: SharedExports,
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

// ---------------------------------------------------------------------------
// Progress and the end of a job
// ---------------------------------------------------------------------------

fn emit_progress(app: &AppHandle, job: &Job) {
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
async fn end_job(app: &AppHandle, shared: &ExportShared, job: &Job, to: Stage, message: String) -> bool {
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
async fn wait_exit(mut exit: watch::Receiver<Option<bool>>) -> bool {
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
async fn read_progress(app: AppHandle, job: Arc<Job>, stdout: ChildStdout) {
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
async fn watch_child(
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
fn spawn_watchdog(app: AppHandle, shared: SharedExports, job: Arc<Job>) {
    tauri::async_runtime::spawn(async move {
        let mut reported: u64 = 0;
        loop {
            tokio::time::sleep(Duration::from_millis(500)).await;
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
            if idle >= IDLE_TIMEOUT {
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

// ---------------------------------------------------------------------------
// Checking what the webview asked for
// ---------------------------------------------------------------------------

/// The checked request. Every value in it is safe to format into arguments.
struct Plan {
    format: ExportFormat,
    video_input: ExportVideoInput,
    width: u32,
    height: u32,
    fps: u32,
    video_bitrate: u64,
    output: PathBuf,
    part: PathBuf,
    /// The distinct audio files; file `i` is ffmpeg input `i + 1`.
    audio_inputs: Vec<PathBuf>,
    /// The audio filter graph, ending in the pad `[aout]`. None: no sound.
    audio_graph: Option<String>,
}

fn whole_number(value: f64, min: u32, max: u32, what: &str) -> StudioResult<u32> {
    let rounded = value.round();
    let valid = value.is_finite()
        && (value - rounded).abs() < 1e-6
        && rounded >= min as f64
        && rounded <= max as f64;
    if !valid {
        return Err(StudioError::new(format!("The export {what} is not valid.")));
    }
    Ok(rounded as u32)
}

/// Folders an export may not write into, in resolved form: the folder the
/// app is installed in and the app's own data folder (recordings, the
/// managed ffmpeg, databases, settings).
fn forbidden_output_dirs(app: &AppHandle) -> Vec<(PathBuf, &'static str)> {
    const INSTALL: &str = "the folder Backstage is installed in";
    const DATA: &str = "Backstage's own data folder";
    let mut dirs: Vec<(PathBuf, &'static str)> = Vec::new();
    let mut add = |dir: &Path, what: &'static str| {
        if let Ok(resolved) = std::fs::canonicalize(dir) {
            // A drive or file system root is never taken as a rule.
            if resolved.parent().is_some() {
                dirs.push((resolved, what));
            }
        }
    };
    if let Ok(exe) = std::env::current_exe() {
        let exe = std::fs::canonicalize(&exe).unwrap_or(exe);
        if let Some(folder) = exe.parent() {
            add(folder, INSTALL);
        }
        // macOS: the program is in Backstage.app/Contents/MacOS. The whole
        // bundle is the install folder.
        for ancestor in exe.ancestors() {
            let is_bundle = ancestor
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("app"))
                .unwrap_or(false);
            if is_bundle {
                add(ancestor, INSTALL);
                break;
            }
        }
    }
    if let Ok(resources) = app.path().resource_dir() {
        add(resources.as_path(), INSTALL);
    }
    if let Ok(data) = app_data_dir(app) {
        add(data.as_path(), DATA);
    }
    dirs
}

/// Checks the output path the user picked in the save dialog and returns it
/// with the path of its partial file.
///
/// Rust cannot prove that a path came from a dialog, so the path is held to
/// rules that make it harmless whatever sent it: absolute, no `..`, an
/// existing parent folder, a file name whose extension is the one of the
/// export format (so no program, script or settings file can be replaced),
/// not a folder or a link target, and not inside the install folder or the
/// app's own data folder.
fn check_output_path(app: &AppHandle, text: &str, format: ExportFormat) -> StudioResult<(PathBuf, PathBuf)> {
    let invalid = || StudioError::new("The place to save the export is not a valid file path.");
    if text.is_empty() || text.len() > 4096 || text.contains('\0') {
        return Err(invalid());
    }
    let path = PathBuf::from(text);
    if !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir)) {
        return Err(invalid());
    }
    let name = path.file_name().and_then(|n| n.to_str()).ok_or_else(invalid)?;
    if name.chars().any(|c| c.is_control()) || name.ends_with('.') || name.ends_with(' ') {
        return Err(invalid());
    }
    let extension = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if extension != format.extension() {
        return Err(StudioError::new(format!(
            "The file name of the export must end in .{}",
            format.extension()
        )));
    }
    let parent = path.parent().ok_or_else(invalid)?;
    let resolved_parent = std::fs::canonicalize(parent)
        .map_err(|_| StudioError::new("The folder to save the export in does not exist."))?;
    if !resolved_parent.is_dir() {
        return Err(StudioError::new("The folder to save the export in does not exist."));
    }
    for (forbidden, what) in forbidden_output_dirs(app) {
        if resolved_parent.starts_with(&forbidden) {
            return Err(StudioError::new(format!(
                "An export cannot be saved inside {what}. Pick another folder."
            )));
        }
    }
    let part = parent.join(format!("{name}.part"));
    // What is replaced must be a plain file: never a folder, never a link.
    for existing in [&path, &part] {
        if let Ok(meta) = std::fs::symlink_metadata(existing) {
            if !meta.file_type().is_file() {
                return Err(StudioError::new(format!(
                    "\"{}\" exists and is not a plain file, so the export cannot replace it.",
                    existing.display()
                )));
            }
        }
    }
    Ok((path, part))
}

/// One kept piece of sound, checked.
struct AudioPiece {
    /// Index into the list of distinct audio files.
    input: usize,
    start_s: f64,
    end_s: f64,
    /// Where the piece starts in the export, in samples at `MIX_SAMPLE_RATE`.
    delay_samples: u64,
    speed: f64,
    gain: f64,
}

/// `atempo` factors that multiply to `speed`, each inside 0.5 to 2.
fn atempo_chain(speed: f64) -> Vec<f64> {
    let mut factors: Vec<f64> = Vec::new();
    let mut rest = speed;
    while rest > 2.0 + 1e-9 && factors.len() < 8 {
        factors.push(2.0);
        rest /= 2.0;
    }
    while rest < 0.5 - 1e-9 && factors.len() < 8 {
        factors.push(0.5);
        rest /= 0.5;
    }
    if (rest - 1.0).abs() > 1e-6 {
        factors.push(rest.clamp(0.5, 2.0));
    }
    factors
}

/// The filter graph that cuts, speeds up, places and mixes the pieces.
/// Input 0 of ffmpeg is the video, so audio file `i` is input `i + 1`. The
/// graph is built from numbers and fixed words only. Its output pad is
/// `[aout]`, exactly as long as the export.
fn build_audio_graph(pieces: &[AudioPiece], input_count: usize, duration_s: f64) -> String {
    let mut graph = String::with_capacity(pieces.len() * 200 + 128);
    let mut uses = vec![0usize; input_count];
    for piece in pieces {
        uses[piece.input] += 1;
    }
    // A stream can feed one filter only, so a file that several pieces are
    // cut from is split first. The file is still decoded once.
    for (input, count) in uses.iter().enumerate() {
        if *count > 1 {
            let _ = write!(graph, "[{}:a:0]asplit={}", input + 1, count);
            for branch in 0..*count {
                let _ = write!(graph, "[s{input}_{branch}]");
            }
            graph.push(';');
        }
    }
    let mut next_branch = vec![0usize; input_count];
    for (index, piece) in pieces.iter().enumerate() {
        if uses[piece.input] > 1 {
            let _ = write!(graph, "[s{}_{}]", piece.input, next_branch[piece.input]);
            next_branch[piece.input] += 1;
        } else {
            let _ = write!(graph, "[{}:a:0]", piece.input + 1);
        }
        let _ = write!(
            graph,
            "atrim=start={:.6}:end={:.6},asetpts=PTS-STARTPTS,\
             aformat=sample_fmts=fltp:sample_rates={}:channel_layouts=stereo",
            piece.start_s, piece.end_s, MIX_SAMPLE_RATE
        );
        // atempo changes the speed and keeps the pitch.
        for factor in atempo_chain(piece.speed) {
            let _ = write!(graph, ",atempo={factor:.6}");
        }
        if (piece.gain - 1.0).abs() > 1e-6 {
            let _ = write!(graph, ",volume={:.4}", piece.gain);
        }
        if piece.delay_samples > 0 {
            // `S` is a count of samples; `all=1` delays every channel alike,
            // which ffmpeg does by emitting silence first, without a buffer.
            let _ = write!(graph, ",adelay={}S:all=1", piece.delay_samples);
        }
        let _ = write!(graph, "[a{index}];");
    }
    if pieces.len() == 1 {
        graph.push_str("[a0]");
    } else {
        for index in 0..pieces.len() {
            let _ = write!(graph, "[a{index}]");
        }
        // normalize=0: the pieces are summed as they are, not turned down
        // by the number of inputs.
        let _ = write!(
            graph,
            "amix=inputs={}:duration=longest:dropout_transition=0:normalize=0,",
            pieces.len()
        );
    }
    let _ = write!(graph, "apad=whole_dur={duration_s:.6},atrim=end={duration_s:.6}[aout]");
    graph
}

/// Checks the audio edit list and returns the distinct files and the graph.
fn plan_audio(
    app: &AppHandle,
    segments: &[AudioEditSegment],
    duration_ms: f64,
) -> StudioResult<(Vec<PathBuf>, Option<String>)> {
    if segments.len() > MAX_AUDIO_SEGMENTS {
        return Err(StudioError::new(format!(
            "The export has more than {MAX_AUDIO_SEGMENTS} pieces of sound, which is more than it can mix."
        )));
    }
    if segments.is_empty() {
        return Ok((Vec::new(), None));
    }
    let root = std::fs::canonicalize(recordings_root(app)?)
        .map_err(|e| StudioError::new(format!("Cannot find the recordings folder: {e}")))?;
    let mut inputs: Vec<PathBuf> = Vec::new();
    let mut resolved_inputs: Vec<PathBuf> = Vec::new();
    let mut pieces: Vec<AudioPiece> = Vec::new();
    for segment in segments {
        let numbers = [
            segment.media_start_ms,
            segment.media_end_ms,
            segment.output_start_ms,
            segment.speed,
            segment.gain,
        ];
        let in_range = numbers.iter().all(|value| value.is_finite())
            && segment.speed >= MIN_SPEED
            && segment.speed <= MAX_SPEED
            && segment.gain >= 0.0
            && segment.gain <= MAX_GAIN
            && segment.media_start_ms >= -1.0
            && segment.media_end_ms <= MAX_MEDIA_MS
            && segment.output_start_ms >= -1.0
            && segment.output_start_ms <= MAX_MEDIA_MS;
        if !in_range {
            return Err(StudioError::new(
                "A piece of sound in the export has a time, speed or volume that is not valid.",
            ));
        }
        let start_ms = segment.media_start_ms.max(0.0);
        let end_ms = segment.media_end_ms;
        let output_ms = segment.output_start_ms.max(0.0);
        // Silent, empty, or past the end of the export: nothing to mix.
        if segment.gain <= 0.0 || end_ms - start_ms < 1.0 || output_ms >= duration_ms {
            continue;
        }
        // Sound comes only from project files: an absolute path to an
        // existing file whose resolved location is inside the recordings folder.
        let file = require_absolute_file(&segment.path)?;
        let resolved = std::fs::canonicalize(&file)
            .map_err(|_| StudioError::new(format!("The file \"{}\" does not exist.", segment.path)))?;
        if !resolved.starts_with(&root) {
            return Err(StudioError::new(format!(
                "The sound file \"{}\" is not inside the recordings folder.",
                segment.path
            )));
        }
        let input = match resolved_inputs.iter().position(|known| *known == resolved) {
            Some(index) => index,
            None => {
                if inputs.len() >= MAX_AUDIO_FILES {
                    return Err(StudioError::new(format!(
                        "The export uses more than {MAX_AUDIO_FILES} sound files."
                    )));
                }
                inputs.push(file);
                resolved_inputs.push(resolved);
                inputs.len() - 1
            }
        };
        pieces.push(AudioPiece {
            input,
            start_s: start_ms / 1000.0,
            end_s: end_ms / 1000.0,
            delay_samples: (output_ms * MIX_SAMPLE_RATE as f64 / 1000.0).round() as u64,
            speed: segment.speed,
            gain: segment.gain,
        });
    }
    if pieces.is_empty() {
        return Ok((Vec::new(), None));
    }
    let graph = build_audio_graph(&pieces, inputs.len(), duration_ms / 1000.0);
    Ok((inputs, Some(graph)))
}

fn plan_export(app: &AppHandle, options: &ExportOptions) -> StudioResult<Plan> {
    let width = whole_number(options.width, 16, MAX_SIDE, "width")?;
    let height = whole_number(options.height, 16, MAX_SIDE, "height")?;
    let fps = whole_number(options.fps, 1, 120, "frame rate")?;
    let duration_ok = options.duration_ms.is_finite()
        && options.duration_ms > 0.0
        && options.duration_ms <= MAX_MEDIA_MS;
    if !duration_ok {
        return Err(StudioError::new("The export length is not valid."));
    }
    if !options.video_bitrate.is_finite() {
        return Err(StudioError::new("The export bitrate is not valid."));
    }
    let video_bitrate = options.video_bitrate.round().clamp(MIN_BITRATE, MAX_BITRATE) as u64;
    let (output, part) = check_output_path(app, &options.output_path, options.format)?;
    // A GIF has no sound.
    let (audio_inputs, audio_graph) = if options.format == ExportFormat::Gif {
        (Vec::new(), None)
    } else {
        plan_audio(app, &options.audio, options.duration_ms)?
    };
    Ok(Plan {
        format: options.format,
        video_input: options.video_input,
        width,
        height,
        fps,
        video_bitrate,
        output,
        part,
        audio_inputs,
        audio_graph,
    })
}

// ---------------------------------------------------------------------------
// ffmpeg arguments
// ---------------------------------------------------------------------------

fn push_all(args: &mut Vec<String>, items: &[&str]) {
    args.extend(items.iter().map(|item| item.to_string()));
}

/// Options that tell ffmpeg what the incoming video is. They go right in
/// front of the `-i` of the video.
fn video_input_args(input: ExportVideoInput, fps: u32) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    match input {
        // A bare H.264 stream carries no times. The frame rate gives every
        // frame its time, and `genpts` fills in the presentation times.
        ExportVideoInput::H264 => push_all(&mut args, &["-fflags", "+genpts", "-f", "h264", "-framerate"]),
        ExportVideoInput::Mjpeg => push_all(&mut args, &["-f", "image2pipe", "-c:v", "mjpeg", "-framerate"]),
    }
    args.push(fps.to_string());
    args
}

/// JPEG frames are full-range BT.601. Video players expect limited-range
/// BT.709 for HD, so the frames are converted with the matrices named.
fn jpeg_to_video_filter(width: u32, height: u32) -> String {
    format!(
        "scale={}:{}:in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p",
        width & !1,
        height & !1
    )
}

/// The video codec options of an MP4 or WebM export.
fn video_output_args(plan: &Plan) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    let bitrate = plan.video_bitrate;
    let keyframe_every = (plan.fps * 2).to_string();
    if plan.video_input == ExportVideoInput::Mjpeg {
        args.push("-vf".to_string());
        args.push(jpeg_to_video_filter(plan.width, plan.height));
    }
    match (plan.format, plan.video_input) {
        // The webview's H.264 goes into the MP4 as it is.
        (ExportFormat::Mp4, ExportVideoInput::H264) => push_all(&mut args, &["-c:v", "copy"]),
        (ExportFormat::Mp4, ExportVideoInput::Mjpeg) => {
            push_all(&mut args, &["-c:v", "libx264", "-preset", "veryfast", "-b:v"]);
            args.push(bitrate.to_string());
            args.push("-maxrate".to_string());
            args.push((bitrate + bitrate / 2).to_string());
            args.push("-bufsize".to_string());
            args.push((bitrate * 2).to_string());
            args.push("-g".to_string());
            args.push(keyframe_every);
            push_all(
                &mut args,
                &[
                    "-pix_fmt",
                    "yuv420p",
                    "-colorspace",
                    "bt709",
                    "-color_primaries",
                    "bt709",
                    "-color_trc",
                    "bt709",
                    "-color_range",
                    "tv",
                ],
            );
        }
        (ExportFormat::Webm, _) => {
            push_all(&mut args, &["-c:v", "libvpx-vp9", "-b:v"]);
            args.push(bitrate.to_string());
            push_all(&mut args, &["-deadline", "good", "-cpu-used", "5", "-row-mt", "1", "-g"]);
            args.push(keyframe_every);
            push_all(&mut args, &["-pix_fmt", "yuv420p"]);
        }
        // A GIF is made by `palette_command` and `gif_command`.
        (ExportFormat::Gif, _) => {}
    }
    args
}

/// The option that makes ffmpeg read the filter graph from a file. ffmpeg 7
/// introduced `-/filter_complex <file>` and later dropped the older
/// `-filter_complex_script`. A build without a readable version number is a
/// development build, which is newer than 7.
fn graph_file_flag(version: &str) -> &'static str {
    match ffmpeg::parse_major_minor(version) {
        Some((major, _)) if major < 7 => "-filter_complex_script",
        _ => "-/filter_complex",
    }
}

/// The ffmpeg of an MP4 or WebM export: video on stdin, sound from the
/// files of the edit list, the result in the partial file. `script` is the
/// work file the filter graph is written to when it is too long for the
/// command line; it is returned so the job can delete it.
fn pipe_command(binary: &ReadyBinary, plan: &Plan, script: &Path) -> StudioResult<(Command, Option<PathBuf>)> {
    let mut script_used: Option<PathBuf> = None;
    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Data);
    cmd.args([
        "-loglevel",
        "error",
        "-nostats",
        "-progress",
        "pipe:1",
        "-stats_period",
        "0.5",
    ]);
    cmd.args(video_input_args(plan.video_input, plan.fps));
    cmd.args(["-i", "pipe:0"]);
    for input in &plan.audio_inputs {
        // An absolute path, so it can never be read as an option.
        cmd.arg("-i");
        cmd.arg(input);
    }
    if let Some(graph) = plan.audio_graph.as_ref() {
        if graph.len() <= INLINE_GRAPH_LIMIT {
            cmd.arg("-filter_complex");
            cmd.arg(graph);
        } else {
            std::fs::write(script, graph.as_bytes())
                .map_err(|e| StudioError::new(format!("Cannot prepare the export: {e}")))?;
            cmd.arg(graph_file_flag(&binary.version));
            cmd.arg(script);
            script_used = Some(script.to_path_buf());
        }
    }
    cmd.args(["-map", "0:v:0"]);
    if plan.audio_graph.is_some() {
        cmd.args(["-map", "[aout]"]);
    } else {
        cmd.arg("-an");
    }
    cmd.args(video_output_args(plan));
    match plan.format {
        ExportFormat::Webm => {
            if plan.audio_graph.is_some() {
                cmd.args(["-c:a", "libopus", "-b:a", "160k"]);
            }
            cmd.args(["-f", "webm"]);
        }
        _ => {
            if plan.audio_graph.is_some() {
                cmd.args(["-c:a", "aac", "-b:a", "192k"]);
            }
            cmd.args(["-movflags", "+faststart", "-f", "mp4"]);
        }
    }
    cmd.arg("-y");
    cmd.arg(&plan.part);
    Ok((cmd, script_used))
}

/// GIF pass 1: the best 256 colors for the whole video, as a small PNG.
fn palette_command(plan: &GifPlan) -> Command {
    let mut cmd = ffmpeg_command(&plan.binary.path, StdinMode::Closed);
    cmd.args(["-loglevel", "error", "-nostats"]);
    cmd.args(video_input_args(plan.video_input, plan.fps));
    cmd.arg("-i");
    cmd.arg(&plan.source);
    cmd.arg("-vf");
    cmd.arg(format!(
        "scale={}:{}:flags=lanczos,palettegen=stats_mode=diff",
        plan.width, plan.height
    ));
    // `-update 1` writes one image under exactly the name given.
    cmd.args(["-frames:v", "1", "-update", "1", "-f", "image2", "-y"]);
    cmd.arg(&plan.palette);
    cmd
}

/// GIF pass 2: the frames drawn with that palette.
fn gif_command(plan: &GifPlan, part: &Path) -> Command {
    let mut cmd = ffmpeg_command(&plan.binary.path, StdinMode::Closed);
    cmd.args([
        "-loglevel",
        "error",
        "-nostats",
        "-progress",
        "pipe:1",
        "-stats_period",
        "0.5",
    ]);
    cmd.args(video_input_args(plan.video_input, plan.fps));
    cmd.arg("-i");
    cmd.arg(&plan.source);
    // With `pattern_type none` the name is taken as it is, never as a pattern.
    cmd.args(["-f", "image2", "-pattern_type", "none", "-i"]);
    cmd.arg(&plan.palette);
    cmd.arg("-filter_complex");
    cmd.arg(format!(
        "[0:v]scale={}:{}:flags=lanczos[frames];[frames][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle",
        plan.width, plan.height
    ));
    cmd.args(["-loop", "0", "-f", "gif", "-y"]);
    cmd.arg(part);
    cmd
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

/// `<app_data>/studio-export/`, created when missing.
fn work_dir(app: &AppHandle) -> StudioResult<PathBuf> {
    let dir = app_data_dir(app)?.join(WORK_FOLDER);
    std::fs::create_dir_all(&dir)
        .map_err(|e| StudioError::new(format!("Cannot create the export work folder: {e}")))?;
    Ok(dir)
}

/// Deletes the plain files in the work folder (what an app crash left behind).
fn clear_work_dir(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let is_file = entry.file_type().map(|kind| kind.is_file()).unwrap_or(false);
        if is_file {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

fn start_pipe(
    app: &AppHandle,
    shared: &SharedExports,
    binary: &ReadyBinary,
    plan: &Plan,
    work: &Path,
    id: &str,
) -> StudioResult<Arc<Job>> {
    let script = work.join(format!("{id}.ffgraph"));
    let (mut cmd, script_used) = pipe_command(binary, plan, &script)?;
    let work_files: Vec<PathBuf> = script_used.into_iter().collect();
    let spawned = cmd.spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(error) => {
            for file in &work_files {
                let _ = std::fs::remove_file(file);
            }
            return Err(StudioError::new(format!("ffmpeg could not be started: {error}")));
        }
    };
    ffmpeg::adopt_child(&child);
    let stderr = StderrTail::default();
    if let Some(pipe) = child.stderr.take() {
        ffmpeg::drain_stderr(pipe, stderr.clone());
    }
    let stdout = child.stdout.take();
    let Some(stdin) = child.stdin.take() else {
        // Cannot happen with a piped stdin; the child is killed when dropped.
        for file in &work_files {
            let _ = std::fs::remove_file(file);
        }
        return Err(StudioError::new("ffmpeg was started without a video pipe."));
    };
    let (exit_tx, exit_rx) = watch::channel(None::<bool>);
    let job = Arc::new(Job::new(
        id,
        plan,
        work_files,
        Sink::Pipe(stdin),
        stderr,
        Mode::Pipe { exit: exit_rx },
    ));
    lock(&shared.jobs).insert(id.to_string(), job.clone());
    if let Some(stdout) = stdout {
        tauri::async_runtime::spawn(read_progress(app.clone(), job.clone(), stdout));
    }
    tauri::async_runtime::spawn(watch_child(
        app.clone(),
        shared.clone(),
        job.clone(),
        child,
        exit_tx,
    ));
    spawn_watchdog(app.clone(), shared.clone(), job.clone());
    Ok(job)
}

fn start_gif(
    app: &AppHandle,
    shared: &SharedExports,
    binary: &ReadyBinary,
    plan: &Plan,
    work: &Path,
    id: &str,
) -> StudioResult<Arc<Job>> {
    let extension = match plan.video_input {
        ExportVideoInput::H264 => "h264",
        ExportVideoInput::Mjpeg => "mjpeg",
    };
    let source = work.join(format!("{id}.{extension}"));
    let palette = work.join(format!("{id}-palette.png"));
    let file = std::fs::File::create(&source)
        .map_err(|e| StudioError::new(format!("Cannot prepare the export: {e}")))?;
    let job = Arc::new(Job::new(
        id,
        plan,
        vec![source.clone(), palette.clone()],
        Sink::File(Arc::new(Mutex::new(file))),
        StderrTail::default(),
        Mode::Gif(GifPlan {
            binary: binary.clone(),
            video_input: plan.video_input,
            fps: plan.fps,
            width: plan.width,
            height: plan.height,
            source,
            palette,
        }),
    ));
    lock(&shared.jobs).insert(id.to_string(), job.clone());
    spawn_watchdog(app.clone(), shared.clone(), job.clone());
    Ok(job)
}

#[tauri::command]
pub async fn studio_export_start(
    app: AppHandle,
    state: State<'_, StudioState>,
    options: ExportOptions,
) -> StudioResult<String> {
    let shared = state.exports.shared();
    let plan = plan_export(&app, &options)?;
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let work = work_dir(&app)?;
    {
        let mut jobs = lock(&shared.jobs);
        // Jobs that ended and that the webview never asked about again.
        jobs.retain(|_, job| !job.stage().is_terminal());
        if jobs.len() >= MAX_JOBS {
            return Err(StudioError::new(
                "Another export is still running. Cancel it or wait until it has finished.",
            ));
        }
        if jobs.is_empty() && lock(&shared.parts).is_empty() {
            clear_work_dir(&work);
        }
    }
    // One job per output file. The entry is freed when the job is released.
    if !lock(&shared.parts).insert(plan.part.clone()) {
        return Err(StudioError::new(
            "An export to this file is still running. Wait a moment and try again.",
        ));
    }
    let id = uuid_v4();
    let started = match plan.format {
        ExportFormat::Gif => start_gif(&app, &shared, &binary, &plan, &work, &id),
        _ => start_pipe(&app, &shared, &binary, &plan, &work, &id),
    };
    match started {
        Ok(job) => {
            emit_progress(&app, &job);
            Ok(id)
        }
        Err(error) => {
            lock(&shared.parts).remove(&plan.part);
            Err(error)
        }
    }
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_export_write(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
    state: State<'_, StudioState>,
) -> StudioResult<()> {
    let job_id = header_value(&request, "x-job-id")?;
    let bytes = body_bytes(&request)?;
    // The request is not needed any more; only owned data crosses an await.
    drop(request);
    let shared = state.exports.shared();
    let job = lock(&shared.jobs).get(&job_id).cloned();
    let Some(job) = job else {
        return Err(StudioError::new("That export is not running."));
    };
    if bytes.len() > MAX_WRITE_BYTES {
        return Err(StudioError::new("That piece of the video is too large."));
    }
    if job.stage() != Stage::Encoding {
        return Err(StudioError::new(job.failure_text()));
    }
    if bytes.is_empty() {
        return Ok(());
    }
    let length = bytes.len() as u64;
    let written: Result<(), String> = {
        // One write at a time, in the order the calls arrive.
        let mut sink = job.sink.lock().await;
        match &mut *sink {
            Sink::Pipe(stdin) => {
                match tokio::time::timeout(WRITE_TIMEOUT, stdin.write_all(&bytes)).await {
                    Ok(Ok(())) => Ok(()),
                    Ok(Err(error)) => Err(format!("ffmpeg stopped taking the video ({error}).")),
                    Err(_) => Err(format!(
                        "ffmpeg did not take the video for {} seconds.",
                        WRITE_TIMEOUT.as_secs()
                    )),
                }
            }
            Sink::File(file) => {
                if job.bytes.load(Ordering::SeqCst) + length > MAX_WORK_FILE_BYTES {
                    Err("The GIF is too long to export.".to_string())
                } else {
                    let file = file.clone();
                    let done = tauri::async_runtime::spawn_blocking(move || -> std::io::Result<()> {
                        let mut guard = lock(&file);
                        guard.write_all(&bytes)
                    })
                    .await;
                    match done {
                        Ok(Ok(())) => Ok(()),
                        Ok(Err(error)) => Err(format!("The frames could not be written ({error}).")),
                        Err(error) => Err(format!("The frames could not be written ({error}).")),
                    }
                }
            }
            Sink::Closed => Err("The export takes no more frames.".to_string()),
        }
    };
    match written {
        Ok(()) => {
            job.bytes.fetch_add(length, Ordering::SeqCst);
            let count = job.writes.fetch_add(1, Ordering::SeqCst) + 1;
            job.touch();
            if job.is_gif() {
                // One write is one frame. For MP4 and WebM ffmpeg reports the count.
                job.frames.store(count, Ordering::SeqCst);
            }
            Ok(())
        }
        Err(reason) => {
            // When ffmpeg has died, its watcher fails the job with the reason
            // ffmpeg printed. A moment for that; then this call fails the job.
            tokio::time::sleep(Duration::from_millis(200)).await;
            let detail = job.stderr.last(6);
            end_job(
                &app,
                &shared,
                &job,
                Stage::Failed,
                format!("The export failed. {reason}\n{detail}"),
            )
            .await;
            Err(StudioError::new(job.failure_text()))
        }
    }
}

// ---------------------------------------------------------------------------
// Finish
// ---------------------------------------------------------------------------

/// Moves the finished partial file into place. The stage is checked and
/// changed under one lock, so a cancel that arrives at the same moment
/// either comes first (nothing is renamed) or finds the job done.
/// Returns false when the job was no longer being finished.
fn conclude(job: &Job, produced: Result<(), String>) -> bool {
    let mut state = lock(&job.state);
    if state.stage != Stage::Finishing {
        return false;
    }
    match produced {
        Ok(()) => match std::fs::rename(&job.part, &job.output) {
            Ok(()) => {
                state.stage = Stage::Done;
                state.message = None;
            }
            Err(error) => {
                state.stage = Stage::Failed;
                state.message = Some(format!(
                    "The export was made but could not be put in place: {error}"
                ));
            }
        },
        Err(reason) => {
            state.stage = Stage::Failed;
            state.message = Some(reason);
        }
    }
    true
}

async fn finish_pipe(
    app: &AppHandle,
    shared: &ExportShared,
    job: &Job,
    exit: watch::Receiver<Option<bool>>,
) -> StudioResult<()> {
    {
        // Closing stdin tells ffmpeg that the video has ended.
        let mut sink = job.sink.lock().await;
        if let Sink::Pipe(mut stdin) = std::mem::replace(&mut *sink, Sink::Closed) {
            let _ = stdin.shutdown().await;
        }
    }
    let success = match tokio::time::timeout(FINISH_TIMEOUT, wait_exit(exit)).await {
        Ok(success) => success,
        Err(_) => {
            // The watcher kills ffmpeg and deletes the partial file.
            end_job(
                app,
                shared,
                job,
                Stage::Failed,
                "ffmpeg did not finish the file in time and was stopped.".to_string(),
            )
            .await;
            return Err(StudioError::new(job.failure_text()));
        }
    };
    // ffmpeg has ended, so nothing holds the partial file any more.
    let produced = if success {
        Ok(())
    } else {
        Err(format!("The export failed.\n{}", job.stderr.last(6)))
    };
    let concluded = conclude(job, produced);
    job.release(shared);
    if concluded {
        emit_progress(app, job);
    }
    if job.stage() == Stage::Done {
        Ok(())
    } else {
        Err(StudioError::new(job.failure_text()))
    }
}

enum StepEnd {
    Success,
    Failed(String),
    /// Stopped because the job was cancelled.
    Killed,
}

/// Runs one ffmpeg of a GIF job to its end. A cancel kills it. The child has
/// ended, and was waited for, when this returns.
async fn run_step(app: &AppHandle, job: &Arc<Job>, mut cmd: Command) -> StepEnd {
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(error) => return StepEnd::Failed(format!("ffmpeg could not be started: {error}")),
    };
    ffmpeg::adopt_child(&child);
    let tail = StderrTail::default();
    if let Some(pipe) = child.stderr.take() {
        ffmpeg::drain_stderr(pipe, tail.clone());
    }
    let reader = child
        .stdout
        .take()
        .map(|stdout| tauri::async_runtime::spawn(read_progress(app.clone(), job.clone(), stdout)));
    let waited = tokio::select! {
        result = tokio::time::timeout(GIF_PASS_TIMEOUT, child.wait()) => Some(result),
        _ = job.kill.notified() => None,
    };
    // 0 success, 1 failed, 2 took too long, 3 cancelled
    let kind: u8 = match waited {
        Some(Ok(Ok(status))) if status.success() => 0,
        Some(Ok(_)) => 1,
        Some(Err(_)) => 2,
        None => 3,
    };
    if kind >= 2 {
        let _ = child.kill().await;
    }
    if let Some(reader) = reader {
        let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    }
    match kind {
        0 => StepEnd::Success,
        1 => {
            // A moment for the stderr reader, so the message says why.
            tokio::time::sleep(Duration::from_millis(100)).await;
            StepEnd::Failed(tail.last(6))
        }
        2 => StepEnd::Failed("ffmpeg took too long and was stopped.".to_string()),
        _ => StepEnd::Killed,
    }
}

/// Closes the work file and makes the GIF in two passes.
async fn run_gif_passes(app: &AppHandle, job: &Arc<Job>, plan: &GifPlan) -> Result<(), String> {
    let stopped = || "The export was stopped.".to_string();
    let file = {
        let mut sink = job.sink.lock().await;
        match std::mem::replace(&mut *sink, Sink::Closed) {
            Sink::File(file) => Some(file),
            _ => None,
        }
    };
    if let Some(file) = file {
        let flushed = tauri::async_runtime::spawn_blocking(move || -> std::io::Result<()> {
            let mut guard = lock(&file);
            guard.flush()?;
            guard.sync_all()
        })
        .await;
        match flushed {
            Ok(Ok(())) => {}
            Ok(Err(error)) => return Err(format!("The frames could not be written ({error}).")),
            Err(error) => return Err(format!("The frames could not be written ({error}).")),
        }
    }
    if job.writes.load(Ordering::SeqCst) == 0 {
        return Err("No frame was sent to the export.".to_string());
    }
    if job.stage() != Stage::Finishing {
        return Err(stopped());
    }
    match run_step(app, job, palette_command(plan)).await {
        StepEnd::Success => {}
        StepEnd::Failed(detail) => {
            return Err(format!("The colors of the GIF could not be worked out.\n{detail}"))
        }
        StepEnd::Killed => return Err(stopped()),
    }
    if job.stage() != Stage::Finishing {
        return Err(stopped());
    }
    match run_step(app, job, gif_command(plan, &job.part)).await {
        StepEnd::Success => Ok(()),
        StepEnd::Failed(detail) => Err(format!("The GIF could not be written.\n{detail}")),
        StepEnd::Killed => Err(stopped()),
    }
}

async fn finish_gif(
    app: &AppHandle,
    shared: &ExportShared,
    job: &Arc<Job>,
    plan: &GifPlan,
) -> StudioResult<()> {
    let produced = run_gif_passes(app, job, plan).await;
    // Both passes have ended, or were killed and waited for.
    let concluded = conclude(job, produced);
    job.release(shared);
    if concluded {
        emit_progress(app, job);
    }
    if job.stage() == Stage::Done {
        Ok(())
    } else {
        Err(StudioError::new(job.failure_text()))
    }
}

#[tauri::command]
pub async fn studio_export_finish(
    app: AppHandle,
    state: State<'_, StudioState>,
    job_id: String,
) -> StudioResult<()> {
    let shared = state.exports.shared();
    let job = lock(&shared.jobs).get(&job_id).cloned();
    let Some(job) = job else {
        return Err(StudioError::new("That export is not running."));
    };
    if job.advance(Stage::Finishing, None).is_none() {
        // Already failed, cancelled, done, or being finished by another call.
        return Err(StudioError::new(job.failure_text()));
    }
    emit_progress(&app, &job);
    let result = match &job.mode {
        Mode::Pipe { exit } => finish_pipe(&app, &shared, &job, exit.clone()).await,
        Mode::Gif(plan) => finish_gif(&app, &shared, &job, plan).await,
    };
    // The job has ended one way or the other.
    lock(&shared.jobs).remove(&job_id);
    result
}

// ---------------------------------------------------------------------------
// Cancel and app exit
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_export_cancel(
    app: AppHandle,
    state: State<'_, StudioState>,
    job_id: String,
) -> StudioResult<()> {
    let shared = state.exports.shared();
    let job = lock(&shared.jobs).remove(&job_id);
    // The webview cancels after every failure, so a job that is already
    // gone is not an error.
    let Some(job) = job else {
        return Ok(());
    };
    end_job(
        &app,
        &shared,
        &job,
        Stage::Cancelled,
        "The export was cancelled.".to_string(),
    )
    .await;
    if let Mode::Pipe { exit } = &job.mode {
        // The watcher kills ffmpeg and deletes the partial file. A short
        // wait, so the file is gone when this call returns.
        let _ = tokio::time::timeout(Duration::from_secs(5), wait_exit(exit.clone())).await;
    }
    Ok(())
}

/// The file types `studio_reveal_export` shows: what an export writes.
const REVEALABLE_EXTENSIONS: [&str; 3] = ["mp4", "webm", "gif"];

/// True for a path the "Show in folder" button may hand to the file manager:
/// absolute, no `..`, no control characters, and an export file type.
fn is_revealable_path(path: &Path) -> bool {
    if !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir)) {
        return false;
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    if name.chars().any(|c| c.is_control()) {
        return false;
    }
    let extension = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    REVEALABLE_EXTENSIONS.contains(&extension.as_str())
}

/// "Show in folder" after an export: opens the system file manager with the
/// exported file selected. Only existing export files (mp4, webm, gif) are
/// accepted; the path is one argument, never a shell string.
#[tauri::command]
pub async fn studio_reveal_export(path: String) -> StudioResult<()> {
    let refused = || StudioError::new("Only an exported video can be shown in its folder.");
    if path.is_empty() || path.len() > 4096 || path.contains('\0') {
        return Err(refused());
    }
    let file = PathBuf::from(&path);
    if !is_revealable_path(&file) {
        return Err(refused());
    }
    let meta = std::fs::symlink_metadata(&file)
        .map_err(|_| StudioError::new("The exported file is no longer there."))?;
    if !meta.is_file() {
        return Err(refused());
    }
    spawn_file_manager(&file)
        .map_err(|e| StudioError::new(format!("The folder could not be opened: {e}")))
}

#[cfg(target_os = "windows")]
pub(crate) fn spawn_file_manager(file: &Path) -> std::io::Result<()> {
    let mut select = std::ffi::OsString::from("/select,");
    select.push(file.as_os_str());
    std::process::Command::new("explorer.exe").arg(select).spawn().map(|_| ())
}

#[cfg(target_os = "macos")]
pub(crate) fn spawn_file_manager(file: &Path) -> std::io::Result<()> {
    std::process::Command::new("open").arg("-R").arg(file).spawn().map(|_| ())
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(crate) fn spawn_file_manager(file: &Path) -> std::io::Result<()> {
    let folder = file.parent().unwrap_or(file);
    std::process::Command::new("xdg-open").arg(folder).spawn().map(|_| ())
}

/// Called at app exit (see `studio::shutdown_blocking`): every job is
/// cancelled, its ffmpeg killed and its partial file deleted.
pub(crate) async fn shutdown(shared: SharedExports) {
    let jobs: Vec<Arc<Job>> = lock(&shared.jobs).drain().map(|(_, job)| job).collect();
    for job in &jobs {
        let previous = job.advance(Stage::Cancelled, Some("Backstage was closed.".to_string()));
        job.kill.notify_one();
        if job.is_gif() && previous == Some(Stage::Encoding) {
            if let Ok(mut sink) = job.sink.try_lock() {
                *sink = Sink::Closed;
            }
            job.release(&shared);
        }
    }
    // The tasks that own the ffmpeg processes kill them and release the jobs.
    let deadline = Instant::now() + Duration::from_secs(3);
    for job in &jobs {
        while !job.released.load(Ordering::SeqCst) && Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
}

#[cfg(test)]
mod reveal_tests {
    use super::is_revealable_path;
    use std::path::PathBuf;

    #[cfg(windows)]
    const ROOT: &str = "C:\\Videos";
    #[cfg(not(windows))]
    const ROOT: &str = "/home/user/Videos";

    #[test]
    fn accepts_export_files_only() {
        let root = PathBuf::from(ROOT);
        assert!(is_revealable_path(&root.join("clip.mp4")));
        assert!(is_revealable_path(&root.join("clip.WEBM")));
        assert!(is_revealable_path(&root.join("clip.gif")));
        assert!(!is_revealable_path(&root.join("tool.exe")));
        assert!(!is_revealable_path(&root.join("notes")));
        assert!(!is_revealable_path(&root.join("..").join("clip.mp4")));
        assert!(!is_revealable_path(&PathBuf::from("clip.mp4")));
    }
}

#[cfg(test)] #[path = "export_tests.rs"] mod tests;

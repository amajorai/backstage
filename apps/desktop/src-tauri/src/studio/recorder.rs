//! The recording session: one at a time, started only by
//! `studio_start_recording`, visible through the `studio-recording-status`
//! event stream for as long as it exists.
//!
//! Files while recording: each stretch between start or resume and pause or
//! stop is one segment `display-00N.ts` (MPEG-TS, H.264, constant frame
//! rate). MPEG-TS needs no finalization, so a killed ffmpeg or a crashed app
//! still leaves playable segments, and its 90 kHz clock stores 30 and 60 fps
//! frame times exactly (Matroska rounds them to whole milliseconds). At stop
//! the segments are joined with stream copy into `display.mp4` with the index
//! at the front, which every webview seeks frame by frame.
//!
//! Clock: source time 0 is the first frame of the first segment. ffmpeg tells
//! when that was through `-progress pipe:1`. At the first block that reports a
//! frame, "now minus out_time" is the moment of frame 0. The cursor tracker
//! gets the same instant for each segment, so video and cursor share a clock.
//!
//! ffmpeg is stopped by writing `q` to its stdin (the file is closed
//! properly); it is killed only when it does not end within the grace time.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, ChildStdin, ChildStdout};

use super::capture::{self, CaptureInfo, CaptureTarget, Encoder, EncoderCache, InputPlan, ResolvedTarget};
use super::cursor_tracker::CursorTracker;
use super::ffmpeg::{self, ffmpeg_command, ProgressParser, ReadyBinary, StderrTail, StdinMode};
use super::global_hotkeys::{self, GlobalHotkeys};
use super::media::{self, RecordingResult, VideoTrackSource};
use super::system_audio::{self, SystemAudioCapture};
use super::{lock, now_epoch_ms, uuid_v4, StudioError, StudioResult, StudioState};

pub const RECORDING_STATUS_EVENT: &str = "studio-recording-status";

/// How long one way of capturing may take to deliver its first frame.
const FIRST_FRAME_TIMEOUT: Duration = Duration::from_secs(15);
/// How long ffmpeg gets to end after `q` before it is killed.
const STOP_GRACE: Duration = Duration::from_secs(10);
/// The same at app exit, where the user is waiting for the window to close.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);
const STATUS_PERIOD: Duration = Duration::from_millis(500);
const FINALIZE_TIMEOUT: Duration = Duration::from_secs(900);

const CURSOR_FILE: &str = "cursor.json";
const DISPLAY_FILE: &str = "display.mp4";
const DISPLAY_PART_FILE: &str = "display.mp4.part";
const CONCAT_LIST_FILE: &str = "segments.ffconcat";

// ---------------------------------------------------------------------------
// Contract types
// ---------------------------------------------------------------------------

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StartRecordingOptions {
    pub target: CaptureTarget,
    pub fps: u32,
    /// The webview keeps the name and writes it into `project.json`. Rust
    /// only checks it; it never becomes a path or an ffmpeg argument.
    pub project_name: String,
    #[serde(default)]
    pub bake_cursor: Option<bool>,
    /// Record the sound the computer plays (Windows only; see `system_audio.rs`).
    #[serde(default)]
    pub system_audio: Option<bool>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecordingSession {
    pub session_id: String,
    pub project_id: String,
    pub project_dir: String,
    pub started_at_epoch_ms: f64,
    pub capture: CaptureInfo,
    /// True while system audio is being recorded for this session.
    pub system_audio: bool,
    /// Why system audio is not recorded although it was asked for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_audio_error: Option<String>,
    /// The system-wide pause and stop keys and whether each could be registered.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hotkeys: Option<GlobalHotkeys>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    pub phase: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session: Option<RecordingSession>,
    pub elapsed_ms: f64,
    pub dropped_frames: u64,
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Idle,
    Starting,
    Recording,
    Paused,
    Stopping,
}

impl Phase {
    fn as_str(self) -> &'static str {
        match self {
            Phase::Idle => "idle",
            Phase::Starting => "starting",
            Phase::Recording => "recording",
            Phase::Paused => "paused",
            Phase::Stopping => "stopping",
        }
    }
}

/// The moment of a segment's frame 0, on both clocks.
#[derive(Clone, Copy, Debug)]
struct FirstFrame {
    instant: Instant,
    epoch_ms: f64,
}

#[derive(Default)]
struct LiveData {
    /// Frames ffmpeg has written to the segment.
    frame: u64,
    drop_frames: u64,
    first: Option<FirstFrame>,
    /// ffmpeg closed its progress pipe: it has ended or is ending.
    ended: bool,
}

/// What the progress reader of the running segment has seen so far.
struct SegmentLive {
    data: Mutex<LiveData>,
    fps: u32,
}

/// What `studio_recording_status` and the status event show. It is kept
/// apart from the session so that reading it never waits for a start, pause
/// or stop that is in progress.
struct StatusView {
    phase: Phase,
    session: Option<RecordingSession>,
    /// Length and dropped frames of the finished segments.
    finished_ms: f64,
    finished_dropped: u64,
    live: Option<Arc<SegmentLive>>,
}

struct FinishedSegment {
    file_name: String,
    frames: u64,
    dropped: u64,
    /// True when ffmpeg ended by itself after `q` with exit code 0.
    clean: bool,
}

struct RunningSegment {
    child: Child,
    stdin: Option<ChildStdin>,
    file_name: String,
    live: Arc<SegmentLive>,
    first: FirstFrame,
    reader: tauri::async_runtime::JoinHandle<()>,
}

struct Session {
    info: RecordingSession,
    project_dir: PathBuf,
    binary: ReadyBinary,
    plan: InputPlan,
    encoder: Encoder,
    width: u32,
    height: u32,
    segments: Vec<FinishedSegment>,
    current: Option<RunningSegment>,
    tracker: Option<CursorTracker>,
    system_audio: Option<SystemAudioCapture>,
}

impl Session {
    fn fps(&self) -> f64 {
        self.plan.fps.max(1) as f64
    }

    fn finished_ms(&self) -> f64 {
        let frames: u64 = self.segments.iter().map(|segment| segment.frames).sum();
        frames as f64 * 1000.0 / self.fps()
    }

    fn finished_dropped(&self) -> u64 {
        self.segments.iter().map(|segment| segment.dropped).sum()
    }

    /// Books a segment that has ended: the cursor span is closed at the real
    /// length of the segment and the tracker stores nothing until a resume.
    fn record_finished(&mut self, finished: FinishedSegment) {
        let duration_ms = finished.frames as f64 * 1000.0 / self.fps();
        if let Some(tracker) = self.tracker.as_ref() {
            tracker.close_span(duration_ms);
            tracker.set_active(false);
        }
        // The system audio span ends at the same length, so the next span
        // starts on the frame the next segment starts on.
        if let Some(audio) = self.system_audio.as_ref() {
            audio.close_span(duration_ms);
        }
        self.segments.push(finished);
    }
}

pub(crate) struct RecorderShared {
    /// The session. Start, pause, resume, stop and cancel hold this lock for
    /// their whole run, so they never overlap and there is never a second
    /// ffmpeg capturing.
    control: tokio::sync::Mutex<Option<Session>>,
    view: Mutex<StatusView>,
    /// Set by cancel so a start that is still waiting for its first frame gives up.
    abort_start: AtomicBool,
    /// Changes whenever a session begins or ends; a status ticker of an older
    /// session sees the change and stops.
    generation: AtomicU64,
}

pub(crate) type SharedRecorder = Arc<RecorderShared>;

pub struct RecorderState {
    shared: SharedRecorder,
}

impl RecorderState {
    pub fn new() -> Self {
        Self {
            shared: Arc::new(RecorderShared {
                control: tokio::sync::Mutex::new(None),
                view: Mutex::new(StatusView {
                    phase: Phase::Idle,
                    session: None,
                    finished_ms: 0.0,
                    finished_dropped: 0,
                    live: None,
                }),
                abort_start: AtomicBool::new(false),
                generation: AtomicU64::new(0),
            }),
        }
    }

    pub(crate) fn shared(&self) -> SharedRecorder {
        self.shared.clone()
    }
}

impl Default for RecorderState {
    fn default() -> Self {
        Self::new()
    }
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/// Writes the phase and the numbers of `session` into the status view.
fn publish(shared: &RecorderShared, phase: Phase, session: Option<&Session>) {
    let mut view = lock(&shared.view);
    view.phase = phase;
    match session {
        Some(session) => {
            view.session = Some(session.info.clone());
            view.finished_ms = session.finished_ms();
            view.finished_dropped = session.finished_dropped();
            view.live = session.current.as_ref().map(|segment| segment.live.clone());
        }
        None => {
            view.session = None;
            view.finished_ms = 0.0;
            view.finished_dropped = 0;
            view.live = None;
        }
    }
}

fn set_phase(shared: &RecorderShared, phase: Phase) {
    lock(&shared.view).phase = phase;
}

fn snapshot(shared: &RecorderShared) -> RecordingStatus {
    let view = lock(&shared.view);
    let mut elapsed_ms = view.finished_ms;
    let mut dropped_frames = view.finished_dropped;
    if let Some(live) = view.live.as_ref() {
        let data = lock(&live.data);
        elapsed_ms += data.frame as f64 * 1000.0 / live.fps.max(1) as f64;
        dropped_frames += data.drop_frames;
    }
    let phase = view.phase.as_str();
    let session = view.session.clone();
    RecordingStatus {
        phase,
        session,
        elapsed_ms: elapsed_ms.round(),
        dropped_frames,
    }
}

fn emit_status(app: &AppHandle, shared: &RecorderShared) -> RecordingStatus {
    let status = snapshot(shared);
    let _ = app.emit(RECORDING_STATUS_EVENT, status.clone());
    status
}

/// True when the view says "recording" but ffmpeg has closed its progress pipe.
fn recording_has_ended(shared: &RecorderShared) -> bool {
    let view = lock(&shared.view);
    if view.phase != Phase::Recording {
        return false;
    }
    let Some(live) = view.live.as_ref() else {
        return false;
    };
    let ended = lock(&live.data).ended;
    ended
}

/// Emits the status about twice a second for as long as the session of
/// `generation` exists. It also notices an ffmpeg that ended on its own
/// (the display was disconnected, the GPU driver was reset) and turns that
/// into a pause, so the status never claims "recording" while nothing records.
fn spawn_ticker(app: AppHandle, shared: SharedRecorder, generation: u64) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(STATUS_PERIOD).await;
            if shared.generation.load(Ordering::SeqCst) != generation {
                break;
            }
            if recording_has_ended(&shared) {
                // Skipped while a command holds the session; the next tick tries again.
                if let Ok(mut control) = shared.control.try_lock() {
                    if shared.generation.load(Ordering::SeqCst) != generation {
                        break;
                    }
                    if let Some(session) = control.as_mut() {
                        if let Some(segment) = session.current.take() {
                            let finished = end_segment(segment, Duration::from_secs(2)).await;
                            session.record_finished(finished);
                            publish(&shared, Phase::Paused, Some(&*session));
                        }
                    }
                }
            }
            let status = snapshot(&shared);
            if status.phase == Phase::Idle.as_str() {
                break;
            }
            let _ = app.emit(RECORDING_STATUS_EVENT, status);
        }
    });
}

// ---------------------------------------------------------------------------
// One segment
// ---------------------------------------------------------------------------

fn segment_file_name(index: usize) -> String {
    format!("display-{index:03}.ts")
}

async fn read_progress(stdout: ChildStdout, live: Arc<SegmentLive>) {
    let mut parser = ProgressParser::default();
    let for_lines = live.clone();
    ffmpeg::read_lines_lossy(stdout, move |line| {
        let Some(block) = parser.feed(line) else {
            return;
        };
        let mut data = lock(&for_lines.data);
        data.frame = block.frame;
        data.drop_frames = block.drop_frames;
        if block.frame > 0 && data.first.is_none() {
            // The first block with a frame. `out_time` is the timestamp of
            // the last written frame, so "now minus out_time" is the moment
            // of frame 0, however long the encoder took to start.
            let fps = for_lines.fps.max(1) as f64;
            let out_ms = match block.out_time_us {
                Some(us) if us >= 0 => us as f64 / 1000.0,
                _ => block.frame.saturating_sub(1) as f64 * 1000.0 / fps,
            };
            let out_ms = out_ms.clamp(0.0, 120_000.0);
            let now = Instant::now();
            data.first = Some(FirstFrame {
                instant: now
                    .checked_sub(Duration::from_secs_f64(out_ms / 1000.0))
                    .unwrap_or(now),
                epoch_ms: now_epoch_ms() - out_ms,
            });
        }
    })
    .await;
    lock(&live.data).ended = true;
}

struct Spawned {
    child: Child,
    stdin: Option<ChildStdin>,
    live: Arc<SegmentLive>,
    stderr: StderrTail,
    reader: tauri::async_runtime::JoinHandle<()>,
}

/// Starts ffmpeg for one segment. Every argument is built here and in
/// `capture.rs` from numbers and fixed words; `output` is an absolute path
/// inside the project folder that Rust created.
fn spawn_segment(
    binary: &ReadyBinary,
    plan: &InputPlan,
    encoder: Encoder,
    width: u32,
    height: u32,
    output: &Path,
) -> StudioResult<Spawned> {
    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Keys);
    cmd.args([
        "-loglevel",
        "warning",
        "-nostats",
        "-progress",
        "pipe:1",
        "-stats_period",
        "0.25",
    ]);
    cmd.args(&plan.input_args);
    cmd.arg("-an");
    cmd.arg("-vf");
    cmd.arg(capture::record_filter(plan, encoder));
    cmd.args(encoder.record_args(width, height, plan.fps));
    // Constant frame rate on EVERY recording output: without it ddagrab gives
    // a frame only when the screen changes and the editor's frame maths is off.
    cmd.args(["-fps_mode", "cfr", "-r"]);
    cmd.arg(plan.fps.to_string());
    cmd.args(["-f", "mpegts", "-y"]);
    cmd.arg(output);

    let mut child = cmd
        .spawn()
        .map_err(|e| StudioError::new(format!("ffmpeg could not be started: {e}")))?;
    ffmpeg::adopt_child(&child);
    let stdin = child.stdin.take();
    let stderr = StderrTail::default();
    if let Some(pipe) = child.stderr.take() {
        ffmpeg::drain_stderr(pipe, stderr.clone());
    }
    let live = Arc::new(SegmentLive {
        data: Mutex::new(LiveData::default()),
        fps: plan.fps,
    });
    let Some(stdout) = child.stdout.take() else {
        // Cannot happen with piped stdout; the child is killed when dropped.
        return Err(StudioError::new("ffmpeg was started without a progress pipe."));
    };
    let reader = tauri::async_runtime::spawn(read_progress(stdout, live.clone()));
    Ok(Spawned {
        child,
        stdin,
        live,
        stderr,
        reader,
    })
}

enum FirstFrameWait {
    Ready(FirstFrame),
    Ended,
    TimedOut,
    Aborted,
}

async fn wait_first_frame(live: &SegmentLive, abort: Option<&AtomicBool>) -> FirstFrameWait {
    let deadline = Instant::now() + FIRST_FRAME_TIMEOUT;
    loop {
        let (first, ended) = {
            let data = lock(&live.data);
            (data.first, data.ended)
        };
        if let Some(first) = first {
            return FirstFrameWait::Ready(first);
        }
        if ended {
            return FirstFrameWait::Ended;
        }
        if abort.map(|flag| flag.load(Ordering::SeqCst)).unwrap_or(false) {
            return FirstFrameWait::Aborted;
        }
        if Instant::now() >= deadline {
            return FirstFrameWait::TimedOut;
        }
        tokio::time::sleep(Duration::from_millis(15)).await;
    }
}

enum StartFailure {
    Aborted,
    Failed(String),
}

/// Starts one segment and waits for its first frame. When no frame comes,
/// ffmpeg is killed and the empty file removed.
#[allow(clippy::too_many_arguments)]
async fn try_segment(
    binary: &ReadyBinary,
    plan: &InputPlan,
    encoder: Encoder,
    width: u32,
    height: u32,
    project_dir: &Path,
    file_name: &str,
    abort: Option<&AtomicBool>,
) -> Result<RunningSegment, StartFailure> {
    let output = project_dir.join(file_name);
    let spawned = spawn_segment(binary, plan, encoder, width, height, &output)
        .map_err(|error| StartFailure::Failed(error.0))?;
    let Spawned {
        mut child,
        stdin,
        live,
        stderr,
        reader,
    } = spawned;
    let outcome = wait_first_frame(&live, abort).await;
    if let FirstFrameWait::Ready(first) = outcome {
        return Ok(RunningSegment {
            child,
            stdin,
            file_name: file_name.to_string(),
            live,
            first,
            reader,
        });
    }
    let _ = child.kill().await;
    drop(stdin);
    let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    let _ = std::fs::remove_file(&output);
    let how = format!("{} with {}", plan.label, encoder.name());
    let tail = stderr.last(6);
    match outcome {
        FirstFrameWait::Aborted => Err(StartFailure::Aborted),
        FirstFrameWait::TimedOut => Err(StartFailure::Failed(format!(
            "{how} delivered no frame within {} seconds.\n{tail}",
            FIRST_FRAME_TIMEOUT.as_secs()
        ))),
        _ => Err(StartFailure::Failed(format!(
            "{how} stopped before the first frame.\n{tail}"
        ))),
    }
}

/// Ends a segment: `q` on stdin, a wait of at most `grace`, then a kill.
async fn end_segment(segment: RunningSegment, grace: Duration) -> FinishedSegment {
    let RunningSegment {
        mut child,
        stdin,
        file_name,
        live,
        first: _,
        reader,
    } = segment;
    let mut stdin = stdin;
    if let Some(pipe) = stdin.as_mut() {
        // One byte into an empty pipe does not block. A failed write means
        // ffmpeg is already gone, which the wait below sees.
        let _ = pipe.write_all(b"q").await;
        let _ = pipe.flush().await;
    }
    let mut clean = false;
    match tokio::time::timeout(grace, child.wait()).await {
        Ok(Ok(status)) => {
            clean = status.success();
        }
        _ => {
            let _ = child.kill().await;
        }
    }
    // The pipe stays open until ffmpeg has ended, so it reads the `q`.
    drop(stdin);
    let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    let (frames, dropped) = {
        let data = lock(&live.data);
        (data.frame, data.drop_frames)
    };
    FinishedSegment {
        file_name,
        frames,
        dropped,
        clean,
    }
}

/// Deletes a project folder that this module created: a real directory (not
/// a link) that is a direct child of `<app_data>/recordings/`.
pub(crate) fn remove_project_dir(app: &AppHandle, dir: &Path) {
    let Ok(root) = super::recordings_root(app) else {
        return;
    };
    if dir.parent() != Some(root.as_path()) {
        return;
    }
    let is_real_dir = std::fs::symlink_metadata(dir)
        .map(|meta| meta.file_type().is_dir())
        .unwrap_or(false);
    if !is_real_dir {
        return;
    }
    let _ = std::fs::remove_dir_all(dir);
}

// ---------------------------------------------------------------------------
// System audio and global hotkeys (both blocking, so off the async threads)
// ---------------------------------------------------------------------------

/// Starts system audio capture into the project folder. A failure never
/// stops the recording; it comes back as a sentence for the user.
async fn start_system_audio(
    app: &AppHandle,
    project_dir: &Path,
) -> (Option<SystemAudioCapture>, Option<String>) {
    let path = project_dir.join(system_audio::SYSTEM_AUDIO_FILE);
    let emitter = app.clone();
    let on_lost: Box<dyn Fn(String) + Send> = Box::new(move |message: String| {
        let _ = emitter.emit(system_audio::SYSTEM_AUDIO_LOST_EVENT, message);
    });
    let started =
        tauri::async_runtime::spawn_blocking(move || SystemAudioCapture::start(path, on_lost)).await;
    match started {
        Ok(Ok(capture)) => (Some(capture), None),
        Ok(Err(message)) => (None, Some(message)),
        Err(error) => (None, Some(format!("System audio could not start: {error}"))),
    }
}

/// Stops system audio and deletes its file (cancel, failed start).
async fn discard_system_audio(capture: Option<SystemAudioCapture>) {
    if let Some(capture) = capture {
        let _ = tauri::async_runtime::spawn_blocking(move || capture.discard()).await;
    }
}

/// Stops system audio and returns its track and warning.
async fn finish_system_audio(
    capture: Option<SystemAudioCapture>,
    start_error: Option<String>,
) -> system_audio::SystemAudioOutcome {
    let Some(capture) = capture else {
        return system_audio::SystemAudioOutcome {
            track: None,
            warning: start_error,
        };
    };
    match tauri::async_runtime::spawn_blocking(move || capture.finish()).await {
        Ok(outcome) => outcome,
        Err(error) => system_audio::SystemAudioOutcome {
            track: None,
            warning: Some(format!("System audio could not be saved: {error}")),
        },
    }
}

/// Registers the system-wide keys. None when the registration itself could
/// not run; the bar then shows the in-app keys.
async fn register_hotkeys(app: &AppHandle) -> Option<GlobalHotkeys> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || global_hotkeys::register_for_recording(&handle))
        .await
        .ok()
}

async fn unregister_hotkeys(app: &AppHandle) {
    let handle = app.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        global_hotkeys::unregister_for_recording(&handle)
    })
    .await;
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async fn start_session(
    app: &AppHandle,
    encoders: &EncoderCache,
    shared: &RecorderShared,
    binary: ReadyBinary,
    target: ResolvedTarget,
    plans: Vec<InputPlan>,
    bake_cursor: bool,
    system_audio: bool,
) -> StudioResult<Session> {
    let chosen = capture::choose_encoder(encoders, &binary.path).await?;
    let (project_id, project_dir) = super::create_project_dir(app)?;

    // The tracker starts before ffmpeg so the pointer position at frame 0 is
    // known. Without it (no X11 display, for example) the recording goes on
    // and simply has no cursor telemetry.
    let tracker = if bake_cursor {
        None
    } else {
        CursorTracker::start(project_dir.join(CURSOR_FILE), target.pointer_rect).ok()
    };
    // System audio starts before ffmpeg too: it keeps a few seconds of
    // pre-roll, and its first span opens at frame 0 once that is known.
    let (audio, audio_error) = if system_audio {
        start_system_audio(app, &project_dir).await
    } else {
        (None, None)
    };

    let width = target.info.rect.width;
    let height = target.info.rect.height;
    let file_name = segment_file_name(1);

    // Each way of capturing, with the probed encoder first and libx264 as
    // the fallback (a hardware encoder can pass its small test encode and
    // still refuse the real size).
    let mut attempts: Vec<(InputPlan, Encoder)> = Vec::new();
    for plan in &plans {
        attempts.push((plan.clone(), chosen));
        if chosen.is_hardware() {
            attempts.push((plan.clone(), Encoder::SOFTWARE));
        }
    }

    let mut last_error = String::from("No way to capture this target was found.");
    let mut aborted = false;
    let mut started: Option<(RunningSegment, InputPlan, Encoder)> = None;
    for (plan, encoder) in attempts {
        if shared.abort_start.load(Ordering::SeqCst) {
            aborted = true;
            break;
        }
        let attempt = try_segment(
            &binary,
            &plan,
            encoder,
            width,
            height,
            &project_dir,
            &file_name,
            Some(&shared.abort_start),
        )
        .await;
        match attempt {
            Ok(segment) => {
                started = Some((segment, plan, encoder));
                break;
            }
            Err(StartFailure::Aborted) => {
                aborted = true;
                break;
            }
            Err(StartFailure::Failed(message)) => {
                last_error = message;
            }
        }
    }

    let Some((segment, plan, encoder)) = started else {
        if let Some(tracker) = tracker {
            let _ = tauri::async_runtime::spawn_blocking(move || tracker.finish(false)).await;
        }
        discard_system_audio(audio).await;
        remove_project_dir(app, &project_dir);
        if aborted {
            return Err(StudioError::new("The recording was cancelled before it started."));
        }
        return Err(StudioError::new(format!(
            "The screen recording could not start.\n{last_error}"
        )));
    };

    if let Some(tracker) = tracker.as_ref() {
        tracker.open_span(segment.first.instant, 0.0);
    }
    if let Some(audio) = audio.as_ref() {
        audio.open_span(segment.first.instant, 0.0);
    }
    let info = RecordingSession {
        session_id: uuid_v4(),
        project_id,
        project_dir: project_dir.to_string_lossy().into_owned(),
        started_at_epoch_ms: segment.first.epoch_ms.round(),
        capture: target.info.clone(),
        system_audio: audio.is_some(),
        system_audio_error: audio_error,
        hotkeys: None,
    };
    Ok(Session {
        info,
        project_dir,
        binary,
        plan,
        encoder,
        width,
        height,
        segments: Vec::new(),
        current: Some(segment),
        tracker,
        system_audio: audio,
    })
}

#[tauri::command]
pub async fn studio_start_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
    options: StartRecordingOptions,
) -> StudioResult<RecordingSession> {
    let shared = state.recorder.shared();
    // One session at a time: a second start is an error, never a second process.
    let mut control = shared.control.try_lock().map_err(|_| {
        StudioError::new("The recorder is busy with another request. Try again in a moment.")
    })?;
    if control.is_some() {
        return Err(StudioError::new(
            "A recording is already running. Stop it before you start another one.",
        ));
    }
    if options.fps != 30 && options.fps != 60 {
        return Err(StudioError::new("The frame rate must be 30 or 60."));
    }
    if options.project_name.len() > 512 || options.project_name.contains('\0') {
        return Err(StudioError::new("The project name is not valid."));
    }
    shared.abort_start.store(false, Ordering::SeqCst);

    capture::ensure_capture_allowed(&app)?;
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;
    let target = capture::resolve_target(&app, &options.target)?;
    let bake_cursor = options.bake_cursor.unwrap_or(false);
    let plans = capture::input_plans(&target, options.fps, bake_cursor)?;

    // "starting" lasts until ffmpeg reports its first frame.
    publish(&shared, Phase::Starting, None);
    emit_status(&app, &shared);

    let started = start_session(
        &app,
        &state.encoders,
        &shared,
        binary,
        target,
        plans,
        bake_cursor,
        options.system_audio.unwrap_or(false),
    )
    .await;
    match started {
        Ok(mut session) => {
            // The control lock is held, so a stop or cancel cannot run
            // between this and the session becoming visible.
            session.info.hotkeys = register_hotkeys(&app).await;
            let info = session.info.clone();
            publish(&shared, Phase::Recording, Some(&session));
            *control = Some(session);
            let generation = shared.generation.fetch_add(1, Ordering::SeqCst) + 1;
            emit_status(&app, &shared);
            spawn_ticker(app.clone(), shared.clone(), generation);
            Ok(info)
        }
        Err(error) => {
            publish(&shared, Phase::Idle, None);
            emit_status(&app, &shared);
            Err(error)
        }
    }
}

// ---------------------------------------------------------------------------
// Pause and resume
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_pause_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<RecordingStatus> {
    let shared = state.recorder.shared();
    let mut control = shared.control.lock().await;
    let Some(session) = control.as_mut() else {
        return Err(StudioError::new("No recording is running."));
    };
    // Pause ends the current segment the same way stop does.
    if let Some(segment) = session.current.take() {
        let finished = end_segment(segment, STOP_GRACE).await;
        session.record_finished(finished);
    }
    publish(&shared, Phase::Paused, Some(&*session));
    Ok(emit_status(&app, &shared))
}

#[tauri::command]
pub async fn studio_resume_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<RecordingStatus> {
    let shared = state.recorder.shared();
    let mut control = shared.control.lock().await;
    let Some(session) = control.as_mut() else {
        return Err(StudioError::new("No recording is running."));
    };
    if session.current.is_some() {
        return Ok(snapshot(&shared));
    }
    capture::ensure_capture_allowed(&app)?;

    set_phase(&shared, Phase::Starting);
    emit_status(&app, &shared);

    let file_name = segment_file_name(session.segments.len() + 1);
    if let Some(tracker) = session.tracker.as_ref() {
        tracker.set_active(true);
    }
    let attempt = try_segment(
        &session.binary,
        &session.plan,
        session.encoder,
        session.width,
        session.height,
        &session.project_dir,
        &file_name,
        None,
    )
    .await;
    match attempt {
        Ok(segment) => {
            let base_ms = session.finished_ms();
            if let Some(tracker) = session.tracker.as_ref() {
                tracker.open_span(segment.first.instant, base_ms);
            }
            if let Some(audio) = session.system_audio.as_ref() {
                audio.open_span(segment.first.instant, base_ms);
            }
            session.current = Some(segment);
            publish(&shared, Phase::Recording, Some(&*session));
            Ok(emit_status(&app, &shared))
        }
        Err(failure) => {
            if let Some(tracker) = session.tracker.as_ref() {
                tracker.set_active(false);
            }
            publish(&shared, Phase::Paused, Some(&*session));
            emit_status(&app, &shared);
            let detail = match failure {
                StartFailure::Failed(message) => message,
                StartFailure::Aborted => String::new(),
            };
            Err(StudioError::new(format!(
                "The recording could not resume. What was recorded so far is kept; you can stop to save it.\n{detail}"
            )))
        }
    }
}

// ---------------------------------------------------------------------------
// Stop
// ---------------------------------------------------------------------------

/// Joins the segments into `display.mp4`, writes `cursor.json`, and reads the
/// real size, frame rate and length back from the finished file.
async fn finalize(session: &mut Session) -> StudioResult<RecordingResult> {
    // Every span is closed (the last segment is booked), so the track is
    // complete. It is finished first: a failure below must not leave the
    // device open.
    let audio = finish_system_audio(
        session.system_audio.take(),
        session.info.system_audio_error.clone(),
    )
    .await;

    let cursor_written = match session.tracker.take() {
        // The write of a long track takes a moment: off the async threads.
        Some(tracker) => tauri::async_runtime::spawn_blocking(move || tracker.finish(true))
            .await
            .unwrap_or(false),
        None => false,
    };

    let fps = session.fps();
    let dir = session.project_dir.clone();
    // (file name, duration in seconds when it is known exactly)
    let mut usable: Vec<(String, Option<f64>)> = Vec::new();
    let mut total_frames: u64 = 0;
    for segment in &session.segments {
        let has_data = std::fs::metadata(dir.join(&segment.file_name))
            .map(|meta| meta.is_file() && meta.len() > 0)
            .unwrap_or(false);
        if segment.frames == 0 || !has_data {
            continue;
        }
        total_frames += segment.frames;
        let exact = if segment.clean {
            Some(segment.frames as f64 / fps)
        } else {
            None
        };
        usable.push((segment.file_name.clone(), exact));
    }
    if usable.is_empty() {
        return Err(StudioError::new("Nothing was recorded."));
    }

    let output = dir.join(DISPLAY_FILE);
    let part = dir.join(DISPLAY_PART_FILE);
    let list_path = dir.join(CONCAT_LIST_FILE);

    let mut cmd = ffmpeg_command(&session.binary.path, StdinMode::Closed);
    cmd.args(["-loglevel", "error"]);
    if usable.len() == 1 {
        cmd.arg("-i");
        cmd.arg(dir.join(&usable[0].0));
    } else {
        // The concat demuxer reads the segment names from a list file. The
        // names are our own (`display-00N.ts`), relative to the list, so the
        // demuxer's default safe mode accepts them. The exact length of each
        // segment (frames over frame rate) places the next one on the frame.
        let mut list = String::from("ffconcat version 1.0\n");
        for (name, exact) in &usable {
            list.push_str(&format!("file '{name}'\n"));
            if let Some(seconds) = exact {
                list.push_str(&format!("duration {seconds:.6}\n"));
            }
        }
        std::fs::write(&list_path, list.as_bytes())
            .map_err(|e| StudioError::new(format!("Cannot write the segment list: {e}")))?;
        cmd.args(["-f", "concat", "-i"]);
        cmd.arg(&list_path);
    }
    cmd.args(["-map", "0:v:0", "-c", "copy", "-movflags", "+faststart", "-f", "mp4", "-y"]);
    cmd.arg(&part);

    let kept = format!(
        "The raw recording is kept in {} (display-00N.ts).",
        dir.display()
    );
    let done = match ffmpeg::run_to_end(cmd, FINALIZE_TIMEOUT).await {
        Ok(done) => done,
        Err(error) => {
            let _ = std::fs::remove_file(&part);
            return Err(StudioError::new(format!(
                "The recording could not be finalized: {error} {kept}"
            )));
        }
    };
    if !done.success {
        let _ = std::fs::remove_file(&part);
        return Err(StudioError::new(format!(
            "The recording could not be finalized. {kept}\n{}",
            super::last_lines(&done.stderr, 6)
        )));
    }
    std::fs::rename(&part, &output).map_err(|e| {
        StudioError::new(format!("Cannot put the finished recording in place: {e} {kept}"))
    })?;

    // Only now, with display.mp4 in place, are the segments removed.
    for segment in &session.segments {
        let _ = std::fs::remove_file(dir.join(&segment.file_name));
    }
    let _ = std::fs::remove_file(&list_path);

    let probe = media::probe_file(&session.binary, &output).await.ok();
    let counted_ms = total_frames as f64 * 1000.0 / fps;
    let (width, height, real_fps, duration_ms) = match probe.as_ref() {
        Some(probe) => (
            probe.width.unwrap_or(session.width),
            probe.height.unwrap_or(session.height),
            probe.fps.filter(|value| *value > 0.0).unwrap_or(fps),
            if probe.duration_ms > 0.0 {
                probe.duration_ms
            } else {
                counted_ms
            },
        ),
        None => (session.width, session.height, fps, counted_ms),
    };

    Ok(RecordingResult {
        project_id: session.info.project_id.clone(),
        project_dir: session.info.project_dir.clone(),
        display: VideoTrackSource {
            path: DISPLAY_FILE.to_string(),
            width,
            height,
            fps: real_fps,
            duration_ms: duration_ms.round(),
            offset_ms: 0.0,
            has_audio: None,
        },
        cursor_path: if cursor_written {
            Some(CURSOR_FILE.to_string())
        } else {
            None
        },
        capture: session.info.capture.clone(),
        system_audio: audio.track,
        system_audio_warning: audio.warning,
    })
}

#[tauri::command]
pub async fn studio_stop_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<RecordingResult> {
    let shared = state.recorder.shared();
    let mut control = shared.control.lock().await;
    let Some(mut session) = control.take() else {
        return Err(StudioError::new("No recording is running."));
    };
    unregister_hotkeys(&app).await;
    publish(&shared, Phase::Stopping, Some(&session));
    emit_status(&app, &shared);

    if let Some(segment) = session.current.take() {
        let finished = end_segment(segment, STOP_GRACE).await;
        session.record_finished(finished);
    }
    publish(&shared, Phase::Stopping, Some(&session));

    let result = finalize(&mut session).await;

    // The session is over either way. After a failure the files stay in the
    // project folder (see the error text); nothing is recording any more.
    shared.generation.fetch_add(1, Ordering::SeqCst);
    publish(&shared, Phase::Idle, None);
    emit_status(&app, &shared);
    drop(control);
    result
}

// ---------------------------------------------------------------------------
// Cancel, status, app exit
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn studio_cancel_recording(
    app: AppHandle,
    state: State<'_, StudioState>,
) -> StudioResult<()> {
    let shared = state.recorder.shared();
    // A start that is still waiting for its first frame gives up at once.
    shared.abort_start.store(true, Ordering::SeqCst);
    let mut control = shared.control.lock().await;
    shared.abort_start.store(false, Ordering::SeqCst);
    let Some(mut session) = control.take() else {
        return Ok(());
    };
    unregister_hotkeys(&app).await;
    publish(&shared, Phase::Stopping, Some(&session));
    emit_status(&app, &shared);

    // Nothing is kept, so ffmpeg is killed right away.
    if let Some(segment) = session.current.take() {
        let RunningSegment {
            mut child,
            stdin,
            reader,
            ..
        } = segment;
        let _ = child.kill().await;
        drop(stdin);
        let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    }
    if let Some(tracker) = session.tracker.take() {
        let _ = tauri::async_runtime::spawn_blocking(move || tracker.finish(false)).await;
    }
    discard_system_audio(session.system_audio.take()).await;
    // Camera and microphone chunk files of this project may still be open;
    // an open file cannot be deleted on Windows.
    state.chunks.close_in_dir(&session.project_dir);
    remove_project_dir(&app, &session.project_dir);

    shared.generation.fetch_add(1, Ordering::SeqCst);
    publish(&shared, Phase::Idle, None);
    emit_status(&app, &shared);
    drop(control);
    Ok(())
}

#[tauri::command]
pub async fn studio_recording_status(state: State<'_, StudioState>) -> StudioResult<RecordingStatus> {
    Ok(snapshot(&state.recorder.shared))
}

/// Called at app exit (see `studio::shutdown_blocking`): ffmpeg gets `q` and
/// a short wait, then a kill, and the cursor track is written. The segments
/// stay in the project folder; they are playable as they are.
pub(crate) async fn shutdown(shared: SharedRecorder) {
    shared.abort_start.store(true, Ordering::SeqCst);
    let waited = tokio::time::timeout(Duration::from_secs(8), shared.control.lock()).await;
    let Ok(mut control) = waited else {
        // A command still holds the session. Its ffmpeg is killed when the
        // process ends (job object on Windows, `kill_on_drop` otherwise).
        return;
    };
    let Some(mut session) = control.take() else {
        return;
    };
    if let Some(segment) = session.current.take() {
        let finished = end_segment(segment, SHUTDOWN_GRACE).await;
        session.record_finished(finished);
    }
    if let Some(tracker) = session.tracker.take() {
        let _ = tauri::async_runtime::spawn_blocking(move || tracker.finish(true)).await;
    }
    // The track's header is written, so the file stays playable next to the
    // segments. The system-wide keys are freed with the process.
    let _ = finish_system_audio(session.system_audio.take(), None).await;
    shared.generation.fetch_add(1, Ordering::SeqCst);
    publish(&shared, Phase::Idle, None);
}
#[cfg(test)] #[path = "recorder_tests.rs"] mod tests;

//! The state of one recording and what the app is told about it.

use super::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Phase {
    Idle,
    Starting,
    Recording,
    Paused,
    Stopping,
}

impl Phase {
    pub(super) fn as_str(self) -> &'static str {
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
pub(super) struct FirstFrame {
    pub(super) instant: Instant,
    pub(super) epoch_ms: f64,
}

#[derive(Default)]
pub(super) struct LiveData {
    /// Frames ffmpeg has written to the segment.
    pub(super) frame: u64,
    pub(super) drop_frames: u64,
    pub(super) first: Option<FirstFrame>,
    /// ffmpeg closed its progress pipe: it has ended or is ending.
    pub(super) ended: bool,
}

/// What the progress reader of the running segment has seen so far.
pub(super) struct SegmentLive {
    pub(super) data: Mutex<LiveData>,
    pub(super) fps: u32,
}

/// What `studio_recording_status` and the status event show. It is kept
/// apart from the session so that reading it never waits for a start, pause
/// or stop that is in progress.
pub(super) struct StatusView {
    pub(super) phase: Phase,
    pub(super) session: Option<RecordingSession>,
    /// Length and dropped frames of the finished segments.
    pub(super) finished_ms: f64,
    pub(super) finished_dropped: u64,
    pub(super) live: Option<Arc<SegmentLive>>,
}

pub(super) struct FinishedSegment {
    pub(super) file_name: String,
    pub(super) frames: u64,
    pub(super) dropped: u64,
    /// True when ffmpeg ended by itself after `q` with exit code 0.
    pub(super) clean: bool,
}

pub(super) struct RunningSegment {
    pub(super) child: Child,
    pub(super) stdin: Option<ChildStdin>,
    pub(super) file_name: String,
    pub(super) live: Arc<SegmentLive>,
    pub(super) first: FirstFrame,
    pub(super) reader: tauri::async_runtime::JoinHandle<()>,
}

pub(super) struct Session {
    pub(super) info: RecordingSession,
    pub(super) project_dir: PathBuf,
    pub(super) binary: ReadyBinary,
    pub(super) plan: InputPlan,
    pub(super) encoder: Encoder,
    pub(super) width: u32,
    pub(super) height: u32,
    pub(super) segments: Vec<FinishedSegment>,
    pub(super) current: Option<RunningSegment>,
    pub(super) tracker: Option<CursorTracker>,
    pub(super) system_audio: Option<SystemAudioCapture>,
}

impl Session {
    pub(super) fn fps(&self) -> f64 {
        self.plan.fps.max(1) as f64
    }

    pub(super) fn finished_ms(&self) -> f64 {
        let frames: u64 = self.segments.iter().map(|segment| segment.frames).sum();
        frames as f64 * 1000.0 / self.fps()
    }

    pub(super) fn finished_dropped(&self) -> u64 {
        self.segments.iter().map(|segment| segment.dropped).sum()
    }

    /// Books a segment that has ended: the cursor span is closed at the real
    /// length of the segment and the tracker stores nothing until a resume.
    pub(super) fn record_finished(&mut self, finished: FinishedSegment) {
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
    pub(super) control: tokio::sync::Mutex<Option<Session>>,
    pub(super) view: Mutex<StatusView>,
    /// Set by cancel so a start that is still waiting for its first frame gives up.
    pub(super) abort_start: AtomicBool,
    /// Changes whenever a session begins or ends; a status ticker of an older
    /// session sees the change and stops.
    pub(super) generation: AtomicU64,
}

pub(crate) type SharedRecorder = Arc<RecorderShared>;

pub struct RecorderState {
    pub(super) shared: SharedRecorder,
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

/// Writes the phase and the numbers of `session` into the status view.
pub(super) fn publish(shared: &RecorderShared, phase: Phase, session: Option<&Session>) {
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

pub(super) fn set_phase(shared: &RecorderShared, phase: Phase) {
    lock(&shared.view).phase = phase;
}

pub(super) fn snapshot(shared: &RecorderShared) -> RecordingStatus {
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

pub(super) fn emit_status(app: &AppHandle, shared: &RecorderShared) -> RecordingStatus {
    let status = snapshot(shared);
    let _ = app.emit(RECORDING_STATUS_EVENT, status.clone());
    status
}

/// True when the view says "recording" but ffmpeg has closed its progress pipe.
pub(super) fn recording_has_ended(shared: &RecorderShared) -> bool {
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
pub(super) fn spawn_ticker(app: AppHandle, shared: SharedRecorder, generation: u64) {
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

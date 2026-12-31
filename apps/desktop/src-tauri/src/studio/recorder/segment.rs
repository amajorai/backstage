//! One segment: an ffmpeg process between two pauses.

use super::*;

pub(super) fn segment_file_name(index: usize) -> String {
    format!("display-{index:03}.ts")
}

pub(super) async fn read_progress(stdout: ChildStdout, live: Arc<SegmentLive>) {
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

pub(super) struct Spawned {
    pub(super) child: Child,
    pub(super) stop_by: StopBy,
    pub(super) live: Arc<SegmentLive>,
    pub(super) stderr: StderrTail,
    pub(super) reader: tauri::async_runtime::JoinHandle<()>,
}

/// Starts ffmpeg for one segment. Every argument is built here and in
/// `capture.rs` from numbers and fixed words; `output` is an absolute path
/// inside the project folder that Rust created.
pub(super) fn spawn_segment(
    binary: &ReadyBinary,
    plan: &InputPlan,
    encoder: Encoder,
    width: u32,
    height: u32,
    output: &Path,
) -> StudioResult<Spawned> {
    #[cfg(target_os = "macos")]
    let stdin_mode = if plan.screen.is_some() { StdinMode::Data } else { StdinMode::Keys };
    #[cfg(not(target_os = "macos"))]
    let stdin_mode = StdinMode::Keys;
    let mut cmd = ffmpeg_command(&binary.path, stdin_mode);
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
    // Without the toolbar in the picture a still screen gives a few KB a
    // second. ffmpeg would keep many seconds of it in memory, and a crash or
    // a power cut would lose them.
    #[cfg(target_os = "macos")]
    if plan.screen.is_some() {
        cmd.args(["-flush_packets", "1"]);
    }
    cmd.args(["-f", "mpegts", "-y"]);
    cmd.arg(output);

    let mut child = cmd
        .spawn()
        .map_err(|e| StudioError::new(format!("ffmpeg could not be started: {e}")))?;
    ffmpeg::adopt_child(&child);
    let stop_by = stop_by(plan, child.stdin.take())?;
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
        stop_by,
        live,
        stderr,
        reader,
    })
}

/// Takes stdin for the pictures of the screen, or keeps it for the `q`.
fn stop_by(plan: &InputPlan, stdin: Option<ChildStdin>) -> StudioResult<StopBy> {
    #[cfg(target_os = "macos")]
    if let Some(screen) = plan.screen.clone() {
        let stdin = stdin.ok_or_else(|| StudioError::new("ffmpeg was started without an input pipe."))?;
        return ScreenFeed::start(screen, stdin).map(StopBy::EndOfPictures).map_err(StudioError::new);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = plan;
    Ok(StopBy::Key(stdin))
}

pub(super) enum FirstFrameWait {
    Ready(FirstFrame),
    Ended,
    TimedOut,
    Aborted,
}

pub(super) async fn wait_first_frame(live: &SegmentLive, abort: Option<&AtomicBool>) -> FirstFrameWait {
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

pub(super) enum StartFailure {
    Aborted,
    Failed(String),
}

/// Starts one segment and waits for its first frame. When no frame comes,
/// ffmpeg is killed and the empty file removed.
#[allow(clippy::too_many_arguments)]
pub(super) async fn try_segment(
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
        stop_by,
        live,
        stderr,
        reader,
    } = spawned;
    let outcome = wait_first_frame(&live, abort).await;
    if let FirstFrameWait::Ready(first) = outcome {
        // The feed knows the moment of frame 0 itself.
        #[cfg(target_os = "macos")]
        let first = match &stop_by {
            StopBy::EndOfPictures(feed) => feed
                .first_frame()
                .map_or(first, |(instant, epoch_ms)| FirstFrame { instant, epoch_ms }),
            StopBy::Key(_) => first,
        };
        return Ok(RunningSegment {
            child,
            stop_by,
            file_name: file_name.to_string(),
            live,
            first,
            reader,
        });
    }
    let _ = child.kill().await;
    #[cfg(target_os = "macos")]
    let reason = match &stop_by {
        StopBy::EndOfPictures(feed) => feed.error(),
        StopBy::Key(_) => None,
    };
    drop(stop_by);
    let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    let _ = std::fs::remove_file(&output);
    let how = format!("{} with {}", plan.label, encoder.name());
    let tail = stderr.last(6);
    #[cfg(target_os = "macos")]
    let tail = reason.map_or(tail.clone(), |reason| format!("{reason}\n{tail}"));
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

/// Ends a segment: `q` on stdin or the end of the pictures, a wait of at
/// most `grace`, then a kill.
pub(super) async fn end_segment(segment: RunningSegment, grace: Duration) -> FinishedSegment {
    let RunningSegment {
        mut child,
        mut stop_by,
        file_name,
        live,
        first,
        reader,
    } = segment;
    match &mut stop_by {
        StopBy::Key(Some(pipe)) => {
            // One byte into an empty pipe does not block. A failed write means
            // ffmpeg is already gone, which the wait below sees.
            let _ = pipe.write_all(b"q").await;
            let _ = pipe.flush().await;
        }
        StopBy::Key(None) => {}
        #[cfg(target_os = "macos")]
        StopBy::EndOfPictures(feed) => feed.stop(),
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
    drop(stop_by);
    let _ = tokio::time::timeout(Duration::from_secs(2), reader).await;
    let (frames, dropped) = {
        let data = lock(&live.data);
        (data.frame, data.drop_frames)
    };
    FinishedSegment {
        file_name,
        started_at_epoch_ms: first.epoch_ms,
        frames,
        dropped,
        clean,
    }
}

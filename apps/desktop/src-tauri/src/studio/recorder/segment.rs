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
    pub(super) stdin: Option<ChildStdin>,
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
pub(super) async fn end_segment(segment: RunningSegment, grace: Duration) -> FinishedSegment {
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

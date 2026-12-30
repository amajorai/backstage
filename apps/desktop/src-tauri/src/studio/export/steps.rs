//! The steps of an export: start ffmpeg, make the GIF, put the file in place.

use super::*;

/// `<app_data>/studio-export/`, created when missing.
pub(super) fn work_dir(app: &AppHandle) -> StudioResult<PathBuf> {
    let dir = app_data_dir(app)?.join(WORK_FOLDER);
    std::fs::create_dir_all(&dir)
        .map_err(|e| StudioError::new(format!("Cannot create the export work folder: {e}")))?;
    Ok(dir)
}

/// Deletes the plain files in the work folder (what an app crash left behind).
pub(super) fn clear_work_dir(dir: &Path) {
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

/// The ffmpeg that makes an MP4 or WebM and waits for the video.
pub(super) struct Running {
    pub(super) child: Child,
    pub(super) stdin: ChildStdin,
    pub(super) stdout: Option<ChildStdout>,
}

/// Starts that ffmpeg. `script` may be left behind, also after an error.
pub(super) fn spawn_pipe(
    binary: &ReadyBinary,
    plan: &Plan,
    script: &Path,
    stderr: &StderrTail,
) -> StudioResult<Running> {
    let (mut cmd, _) = pipe_command(binary, plan, script)?;
    let mut child = cmd
        .spawn()
        .map_err(|error| StudioError::new(format!("ffmpeg could not be started: {error}")))?;
    ffmpeg::adopt_child(&child);
    if let Some(pipe) = child.stderr.take() {
        ffmpeg::drain_stderr(pipe, stderr.clone());
    }
    let stdout = child.stdout.take();
    let Some(stdin) = child.stdin.take() else {
        // Cannot happen with a piped stdin; the child is killed when dropped.
        return Err(StudioError::new("ffmpeg was started without a video pipe."));
    };
    Ok(Running { child, stdin, stdout })
}

pub(super) fn start_pipe(
    app: &AppHandle,
    shared: &SharedExports,
    binary: &ReadyBinary,
    plan: &Plan,
    work: &Path,
    id: &str,
) -> StudioResult<Arc<Job>> {
    let script = work.join(format!("{id}.ffgraph"));
    let stderr = StderrTail::default();
    let running = match spawn_pipe(binary, plan, &script, &stderr) {
        Ok(running) => running,
        Err(error) => {
            let _ = std::fs::remove_file(&script);
            return Err(error);
        }
    };
    let (exit_tx, exit_rx) = watch::channel(None::<bool>);
    let job = Arc::new(Job::new(
        id,
        plan,
        vec![script],
        Sink::Pipe(running.stdin),
        stderr,
        Mode::Pipe { exit: exit_rx },
    ));
    lock(&shared.jobs).insert(id.to_string(), job.clone());
    if let Some(stdout) = running.stdout {
        tauri::async_runtime::spawn(read_progress(app.clone(), job.clone(), stdout));
    }
    tauri::async_runtime::spawn(watch_child(
        app.clone(),
        shared.clone(),
        job.clone(),
        running.child,
        exit_tx,
    ));
    spawn_watchdog(app.clone(), shared.clone(), job.clone());
    Ok(job)
}

pub(super) fn start_gif(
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

/// The first name beside `output` that is free: `video (2).mp4`, `video (3).mp4`.
fn free_name_beside(output: &Path) -> Option<PathBuf> {
    let stem = output.file_stem()?.to_string_lossy().into_owned();
    let extension = output.extension()?.to_string_lossy().into_owned();
    (2..100)
        .map(|number| output.with_file_name(format!("{stem} ({number}).{extension}")))
        .find(|candidate| std::fs::symlink_metadata(candidate).is_err())
}

/// Moves the finished file to `output`. The file there may be one that cannot
/// be replaced: read-only, or on Windows open in a player. The finished
/// video, which may have taken an hour to make, is then kept under a free name
/// beside it and the error says where; the job would delete `part` otherwise.
pub(super) fn put_in_place(part: &Path, output: &Path) -> Result<(), String> {
    let Err(error) = std::fs::rename(part, output) else {
        return Ok(());
    };
    let kept = free_name_beside(output).filter(|other| std::fs::rename(part, other).is_ok());
    Err(match kept {
        Some(other) => format!(
            "\"{}\" could not be replaced. It may be open in another app or read-only ({error}).\n\
             The finished video was saved as \"{}\".",
            output.display(),
            other.display()
        ),
        None => format!("The export was made but could not be put in place: {error}"),
    })
}

/// Moves the finished partial file into place. The stage is checked and
/// changed under one lock, so a cancel that arrives at the same moment
/// either comes first (nothing is renamed) or finds the job done.
/// Returns false when the job was no longer being finished.
pub(super) fn conclude(job: &Job, produced: Result<(), String>) -> bool {
    let mut state = lock(&job.state);
    if state.stage != Stage::Finishing {
        return false;
    }
    match produced {
        Ok(()) => match put_in_place(&job.part, &job.output) {
            Ok(()) => {
                state.stage = Stage::Done;
                state.message = None;
            }
            Err(reason) => {
                state.stage = Stage::Failed;
                state.message = Some(reason);
            }
        },
        Err(reason) => {
            state.stage = Stage::Failed;
            state.message = Some(reason);
        }
    }
    true
}

pub(super) async fn finish_pipe(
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

pub(super) enum StepEnd {
    Success,
    Failed(String),
    /// Stopped because the job was cancelled.
    Killed,
}

/// Runs one ffmpeg of a job (a GIF pass, a group of sound) to its end. A
/// cancel kills it. The child has ended, and was waited for, when this returns.
pub(super) async fn run_step(app: &AppHandle, job: &Arc<Job>, mut cmd: Command) -> StepEnd {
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
pub(super) async fn run_gif_passes(app: &AppHandle, job: &Arc<Job>, plan: &GifPlan) -> Result<(), String> {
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

pub(super) async fn finish_gif(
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

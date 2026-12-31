//! Starts a recording: folder, system audio, shortcuts, first segment.

use super::*;

/// Starts system audio capture into the project folder. A failure never
/// stops the recording; it comes back as a sentence for the user.
pub(super) async fn start_system_audio(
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
pub(super) async fn discard_system_audio(capture: Option<SystemAudioCapture>) {
    if let Some(capture) = capture {
        let _ = tauri::async_runtime::spawn_blocking(move || capture.discard()).await;
    }
}

/// Stops system audio and returns its track and warning.
pub(super) async fn finish_system_audio(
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
pub(super) async fn register_hotkeys(app: &AppHandle) -> Option<GlobalHotkeys> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || global_hotkeys::register_for_recording(&handle))
        .await
        .ok()
}

pub(super) async fn unregister_hotkeys(app: &AppHandle) {
    let handle = app.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        global_hotkeys::unregister_for_recording(&handle)
    })
    .await;
}

pub(super) async fn start_session(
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
    let (project_id, project_dir) = super::super::create_project_dir(app)?;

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
        target,
        bake_cursor,
        encoder,
        width,
        height,
        segments: Vec::new(),
        current: Some(segment),
        tracker,
        system_audio: audio,
    })
}

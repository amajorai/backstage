//! Joins the segments and the tracks into the finished recording.

use super::*;

/// Joins the segments into `display.mp4`, writes `cursor.json`, and reads the
/// real size, frame rate and length back from the finished file.
pub(super) async fn finalize(session: &mut Session) -> StudioResult<RecordingResult> {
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
    let mut screen_segments: Vec<ScreenSegment> = Vec::new();
    for segment in &session.segments {
        let has_data = std::fs::metadata(dir.join(&segment.file_name))
            .map(|meta| meta.is_file() && meta.len() > 0)
            .unwrap_or(false);
        if segment.frames == 0 || !has_data {
            continue;
        }
        total_frames += segment.frames;
        screen_segments.push(ScreenSegment {
            started_at_epoch_ms: segment.started_at_epoch_ms,
            duration_ms: segment.frames as f64 * 1000.0 / fps,
        });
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

    join_segments(&session.binary, &dir, &usable).await?;
    // The ones without a frame are left.
    for segment in &session.segments {
        let _ = std::fs::remove_file(dir.join(&segment.file_name));
    }

    let output = dir.join(DISPLAY_FILE);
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
        screen_segments,
        webview_tracks: recover::webview_tracks(&dir),
    })
}

/// Joins `usable` (file name, exact length in seconds when it is known) into
/// `display.mp4` and removes them. After a failure every segment is still there.
pub(super) async fn join_segments(
    binary: &ReadyBinary,
    dir: &Path,
    usable: &[(String, Option<f64>)],
) -> StudioResult<()> {
    let output = dir.join(DISPLAY_FILE);
    let part = dir.join(DISPLAY_PART_FILE);
    let list_path = dir.join(CONCAT_LIST_FILE);

    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Closed);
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
        for (name, exact) in usable {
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
            super::super::last_lines(&done.stderr, 6)
        )));
    }
    std::fs::rename(&part, &output).map_err(|e| {
        StudioError::new(format!("Cannot put the finished recording in place: {e} {kept}"))
    })?;

    // Only now, with display.mp4 in place, are the segments removed.
    for (name, _) in usable {
        let _ = std::fs::remove_file(dir.join(name));
    }
    let _ = std::fs::remove_file(&list_path);
    Ok(())
}

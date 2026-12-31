//! Unit tests of the recorder state that need no ffmpeg: phase names, the
//! segment file names, the status snapshot (finished segments plus the live
//! one), the "ffmpeg ended by itself" check and the first-frame wait in the
//! cases that answer at once. No process starts and no timer runs out.

use super::*;

fn live(frame: u64, drop_frames: u64, fps: u32, ended: bool, first: Option<FirstFrame>) -> Arc<SegmentLive> {
    Arc::new(SegmentLive {
        data: Mutex::new(LiveData {
            frame,
            drop_frames,
            first,
            ended,
        }),
        fps,
    })
}

#[test]
fn phase_names_match_the_webview_contract() {
    let names: Vec<&str> = [Phase::Idle, Phase::Starting, Phase::Recording, Phase::Paused, Phase::Stopping]
        .iter()
        .map(|phase| phase.as_str())
        .collect();
    assert_eq!(names, vec!["idle", "starting", "recording", "paused", "stopping"]);
}

#[test]
fn segment_files_sort_in_recording_order() {
    assert_eq!(segment_file_name(0), "display-000.ts");
    assert_eq!(segment_file_name(7), "display-007.ts");
    assert_eq!(segment_file_name(123), "display-123.ts");
    let mut names: Vec<String> = (0..12).map(segment_file_name).collect();
    let in_order = names.clone();
    names.sort();
    assert_eq!(names, in_order);
}

#[test]
fn a_new_recorder_is_idle_with_nothing_counted() {
    let state = RecorderState::new();
    let status = snapshot(&state.shared());
    assert_eq!(status.phase, "idle");
    assert!(status.session.is_none());
    assert_eq!(status.elapsed_ms, 0.0);
    assert_eq!(status.dropped_frames, 0);
    assert!(!recording_has_ended(&state.shared()));
}

#[test]
fn the_snapshot_adds_the_live_segment_to_the_finished_ones() {
    let state = RecorderState::new();
    let shared = state.shared();
    {
        let mut view = lock(&shared.view);
        view.phase = Phase::Recording;
        view.finished_ms = 2000.0;
        view.finished_dropped = 3;
        view.live = Some(live(90, 2, 60, false, None));
    }
    let status = snapshot(&shared);
    assert_eq!(status.phase, "recording");
    // 90 frames at 60 fps is 1.5 s on top of the 2 s already finished.
    assert_eq!(status.elapsed_ms, 3500.0);
    assert_eq!(status.dropped_frames, 5);
}

#[test]
fn a_live_segment_with_no_frame_rate_does_not_divide_by_zero() {
    let state = RecorderState::new();
    let shared = state.shared();
    lock(&shared.view).live = Some(live(5, 0, 0, false, None));
    let status = snapshot(&shared);
    assert!(status.elapsed_ms.is_finite());
    assert_eq!(status.elapsed_ms, 5000.0);
}

#[test]
fn publish_without_a_session_clears_the_numbers() {
    let state = RecorderState::new();
    let shared = state.shared();
    {
        let mut view = lock(&shared.view);
        view.finished_ms = 1234.0;
        view.finished_dropped = 9;
        view.live = Some(live(10, 1, 30, false, None));
    }
    publish(&shared, Phase::Idle, None);
    let status = snapshot(&shared);
    assert_eq!(status.phase, "idle");
    assert_eq!(status.elapsed_ms, 0.0);
    assert_eq!(status.dropped_frames, 0);
}

#[test]
fn set_phase_changes_only_the_phase() {
    let state = RecorderState::new();
    let shared = state.shared();
    lock(&shared.view).finished_ms = 500.0;
    set_phase(&shared, Phase::Stopping);
    let status = snapshot(&shared);
    assert_eq!(status.phase, "stopping");
    assert_eq!(status.elapsed_ms, 500.0);
}

#[test]
fn an_ended_ffmpeg_counts_only_while_the_view_says_recording() {
    let state = RecorderState::new();
    let shared = state.shared();
    lock(&shared.view).live = Some(live(10, 0, 30, true, None));
    for (phase, expected) in [
        (Phase::Recording, true),
        (Phase::Paused, false),
        (Phase::Stopping, false),
        (Phase::Starting, false),
    ] {
        set_phase(&shared, phase);
        assert_eq!(recording_has_ended(&shared), expected, "{phase:?}");
    }
    lock(&shared.view).live = Some(live(10, 0, 30, false, None));
    set_phase(&shared, Phase::Recording);
    assert!(!recording_has_ended(&shared));
    lock(&shared.view).live = None;
    assert!(!recording_has_ended(&shared));
}

#[test]
fn the_status_serializes_in_camel_case_without_an_empty_session() {
    let state = RecorderState::new();
    let json = serde_json::to_value(snapshot(&state.shared())).unwrap();
    assert_eq!(
        json,
        serde_json::json!({ "phase": "idle", "elapsedMs": 0.0, "droppedFrames": 0 })
    );
}

#[test]
fn a_lost_capture_tells_why_until_the_take_records_again() {
    let state = RecorderState::new();
    let shared = state.shared();
    publish_capture_lost(&shared, None, "The display is gone.".to_string());
    let json = serde_json::to_value(snapshot(&shared)).unwrap();
    assert_eq!(json["phase"], "paused");
    assert_eq!(json["captureLost"], "The display is gone.");

    // A resume that fails goes back to the pause with the same reason.
    set_phase(&shared, Phase::Starting);
    publish(&shared, Phase::Paused, None);
    assert_eq!(snapshot(&shared).capture_lost.as_deref(), Some("The display is gone."));

    for phase in [Phase::Recording, Phase::Stopping, Phase::Idle] {
        publish_capture_lost(&shared, None, "Lost.".to_string());
        publish(&shared, phase, None);
        assert_eq!(snapshot(&shared).capture_lost, None, "{phase:?}");
    }
}

#[test]
fn a_pause_of_the_user_is_no_lost_capture() {
    let state = RecorderState::new();
    let shared = state.shared();
    publish(&shared, Phase::Recording, None);
    publish(&shared, Phase::Paused, None);
    assert_eq!(snapshot(&shared).capture_lost, None);
}

#[test]
fn the_reason_of_a_lost_capture_names_only_what_can_be_seen() {
    let display = |name: &str, x: i32, width: u32| capture::CaptureDisplay {
        id: format!("{name}@{x},0"),
        name: name.to_string(),
        x,
        y: 0,
        width,
        height: 1080,
        scale_factor: 1.0,
        is_primary: x == 0,
    };
    let captured = CaptureInfo {
        mode: "screen",
        rect: capture::RectPx { x: 1920, y: 0, width: 1920, height: 1080 },
        scale_factor: 1.0,
        monitor_name: Some("B".to_string()),
        window_title: None,
    };
    let own = "stopped on its own";
    let gone = "no longer connected";
    let changed = "changed its size or position";
    let cases = [
        (Some(vec![display("A", 0, 1920), display("B", 1920, 1920)]), own),
        (Some(vec![display("A", 0, 1920)]), gone),
        (Some(vec![display("A", 0, 1920), display("B", 1920, 1280)]), changed),
        (Some(vec![display("B", 0, 1920)]), changed),
        (None, own),
    ];
    for (displays, expected) in cases {
        let reason = capture_lost_reason(&captured, displays.as_deref());
        assert!(reason.contains(expected), "{reason}");
        assert!(reason.contains("What was recorded so far is kept."), "{reason}");
        // A resume would go to a display that is not the recorded one.
        assert_eq!(reason.contains("Resume"), expected == own, "{reason}");
    }
}

#[test]
fn the_first_frame_wait_answers_at_once_when_the_answer_is_known() {
    let first = FirstFrame {
        instant: Instant::now(),
        epoch_ms: 1_700_000_000_000.0,
    };
    let ready = live(1, 0, 30, false, Some(first));
    let result = tauri::async_runtime::block_on(wait_first_frame(&ready, None));
    match result {
        FirstFrameWait::Ready(got) => assert_eq!(got.epoch_ms, first.epoch_ms),
        _ => panic!("expected the first frame"),
    }

    let ended = live(0, 0, 30, true, None);
    let result = tauri::async_runtime::block_on(wait_first_frame(&ended, None));
    assert!(matches!(result, FirstFrameWait::Ended));

    let waiting = live(0, 0, 30, false, None);
    let abort = AtomicBool::new(true);
    let result = tauri::async_runtime::block_on(wait_first_frame(&waiting, Some(&abort)));
    assert!(matches!(result, FirstFrameWait::Aborted));
}

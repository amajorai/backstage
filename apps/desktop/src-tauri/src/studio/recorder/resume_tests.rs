//! Unit tests of the decision to resume: what the display list says about the
//! display a take started on. Nothing is captured here.

use super::*;

fn display(name: &str, x: i32, width: u32) -> capture::CaptureDisplay {
    capture::CaptureDisplay {
        id: format!("{name}@{x},0"),
        name: name.to_string(),
        x,
        y: 0,
        width,
        height: 1080,
        scale_factor: 1.0,
        is_primary: x == 0,
    }
}

fn plan(label: &'static str, fps: u32, input: &str) -> InputPlan {
    InputPlan {
        label,
        fps,
        input_args: vec!["-i".to_string(), input.to_string()],
        pre_filter: None,
        #[cfg(target_os = "macos")]
        screen: None,
    }
}

#[test]
fn a_take_resumes_only_on_the_display_it_started_on() {
    let started_on = display("B", 1920, 1920);
    let gone = Some("no longer connected");
    let changed = Some("changed its size or position");
    let cases = [
        // The same layout, and one where only another display came or went.
        (Some(vec![display("A", 0, 1920), display("B", 1920, 1920)]), None),
        (Some(vec![display("B", 1920, 1920), display("C", 3840, 1280)]), None),
        // Two displays with one name: the right one is still there.
        (Some(vec![display("B", 0, 1920), display("B", 1920, 1920)]), None),
        (Some(vec![display("A", 0, 1920)]), gone),
        // Another display in the same place is not the recorded one.
        (Some(vec![display("A", 1920, 1920)]), gone),
        (Some(vec![display("A", 0, 1280), display("B", 1280, 1920)]), changed),
        (Some(vec![display("A", 0, 1920), display("B", 1920, 1280)]), changed),
        (Some(Vec::new()), gone),
        // The system gave no list: nothing says that the display changed.
        (None, None),
    ];
    for (displays, expected) in cases {
        let refusal = resume_refusal(&started_on, displays.as_deref());
        assert_eq!(refusal.is_some(), expected.is_some(), "{displays:?}");
        if let (Some(refusal), Some(expected)) = (refusal, expected) {
            assert!(refusal.contains(expected), "{refusal}");
            assert!(refusal.contains("What was recorded so far is kept. Stop to save it."), "{refusal}");
        }
    }
}

#[test]
fn a_take_ends_when_its_display_stays_away() {
    let started_on = display("B", 1920, 1920);
    let there = vec![display("A", 0, 1920), display("B", 1920, 1920)];
    let resized = vec![display("A", 0, 1920), display("B", 1920, 1280)];
    let away = vec![display("A", 0, 1920)];

    // Gone three times in a row, and it stays gone.
    let mut watch = DisplayWatch::default();
    let looks: Vec<bool> = (0..4).map(|_| watch.is_gone(&started_on, Some(&away))).collect();
    assert_eq!(looks, [false, false, true, true]);

    // A driver that restarts, another size, and a list that could not be
    // read do not end the take; the count begins again after each.
    for between in [Some(there.as_slice()), Some(resized.as_slice()), None] {
        let mut watch = DisplayWatch::default();
        assert!(!watch.is_gone(&started_on, Some(&away)));
        assert!(!watch.is_gone(&started_on, Some(&away)));
        assert!(!watch.is_gone(&started_on, between));
        assert!(!watch.is_gone(&started_on, Some(&away)));
        assert!(!watch.is_gone(&started_on, Some(&away)));
        assert!(watch.is_gone(&started_on, Some(&away)));
    }
}

#[test]
fn a_lost_capture_never_asks_for_a_resume_that_is_refused() {
    let started_on = display("B", 1920, 1920);
    // An area in the corner of the display, inside it before and after.
    let captured = CaptureInfo {
        mode: "region",
        rect: capture::RectPx { x: 1920, y: 0, width: 640, height: 480 },
        scale_factor: 1.0,
        monitor_name: Some("B".to_string()),
        window_title: None,
    };
    for displays in [
        Some(vec![display("A", 0, 1920), display("B", 1920, 1920)]),
        Some(vec![display("A", 0, 1920), display("B", 1920, 1280)]),
        Some(vec![display("A", 0, 1920)]),
        None,
    ] {
        let reason = lost_reason(&started_on, &captured, displays.as_deref());
        let refused = resume_refusal(&started_on, displays.as_deref()).is_some();
        assert_eq!(reason.contains("Resume"), !refused, "{reason}");
    }
}

#[test]
fn the_next_segment_is_captured_the_same_way() {
    let first = plan("ddagrab", 60, "output_idx=1");
    // The display has another number now; that is taken over.
    let plans = vec![plan("ddagrab", 60, "output_idx=0"), plan("gdigrab", 30, "desktop")];
    let next = same_way(plans, &first).expect("a plan");
    assert_eq!(next.input_args[1], "output_idx=0");

    // Another way or rate would not join with what is there.
    assert!(same_way(vec![plan("gdigrab", 30, "desktop")], &first).is_none());
    assert!(same_way(vec![plan("ddagrab", 30, "output_idx=1")], &first).is_none());
}

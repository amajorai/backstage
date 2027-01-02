//! Tests for `report`.

use super::*;

fn fed(lines: &[&str]) -> Report {
    let mut report = Report::default();
    for line in lines {
        assert!(report.feed(line), "{line}");
    }
    report
}

#[test]
fn a_picture_is_its_time_and_then_its_mark() {
    let report = fed(&[
        "[Parsed_metadata_5 @ 0x1] frame:0    pts:0       pts_time:0",
        "[Parsed_metadata_5 @ 0x1] lavfi.scene_score=0.000000",
        "[Parsed_metadata_5 @ 0x1] frame:1    pts:7200040 pts_time:7200.04",
        "[silencedetect @ 0x2] silence_start: 1.5",
        "[Parsed_metadata_5 @ 0x1] lavfi.scene_score=0.512000",
        "[Parsed_metadata_12 @ 0x3] frame:0    pts:125     pts_time:0.125",
        "[Parsed_metadata_12 @ 0x3] reference_still=1",
    ]);
    assert_eq!(report.scores, [(0, 0.0), (7_200_040, 0.512)]);
    assert_eq!(report.stills, [125]);
    assert_eq!(report.seen_ms(), 7_200_040);
}

#[test]
fn a_mark_without_a_time_and_odd_numbers_are_left_out() {
    let report = fed(&[
        "[m @ 0x1] lavfi.scene_score=0.4",
        "[m @ 0x1] frame:0 pts:-40 pts_time:-0.04",
        "[m @ 0x1] lavfi.scene_score=nan",
        "[m @ 0x1] frame:1 pts:-40 pts_time:-0.04",
        "[m @ 0x1] lavfi.scene_score=7",
    ]);
    assert_eq!(report.scores, [(0, 1.0)]);
}

#[test]
fn other_lines_are_kept_for_the_error_message() {
    let mut report = Report::default();
    for line in [
        "Input #0, mov,mp4, from 'C:\\a.mp4':",
        "  Duration: 00:00:12.00, start: 0.000000, bitrate: 100 kb/s",
        "[image2 @ 0x1] Could not open file : raw_00001.jpg",
        // Not part of a loudness summary.
        "    I:         -14.0 LUFS",
        "",
    ] {
        assert!(!report.feed(line), "{line}");
    }
}

#[test]
fn a_pause_at_the_end_ends_with_the_video() {
    let mut report = fed(&[
        "[silencedetect @ 0x2] silence_start: -0.001",
        "[silencedetect @ 0x2] silence_end: 0.75 | silence_duration: 0.751",
        "[silencedetect @ 0x2] silence_end: 2 | silence_duration: 1",
        "[silencedetect @ 0x2] silence_start: 9.5",
    ]);
    assert_eq!(
        report.take_silences(10_000.0),
        [Silence { start_ms: 0.0, end_ms: 750.0 }, Silence { start_ms: 9500.0, end_ms: 10_000.0 }]
    );
}

#[test]
fn the_loudness_comes_from_the_summary() {
    let summary = |integrated: &str| {
        let integrated = format!("    I:         {integrated} LUFS");
        fed(&[
            "[Parsed_ebur128_1 @ 0x1] Summary:",
            &integrated,
            "    LRA:         5.2 LU",
        ])
        .loudness()
    };
    assert_eq!(summary("-14.3"), Some(Loudness { integrated: -14.3, range: 5.2 }));
    // Nothing but silence.
    assert_eq!(summary("-70.0"), None);
    assert_eq!(summary("-inf"), None);
    assert_eq!(Report::default().loudness(), None);
}

#[test]
fn a_change_is_held_against_the_half_second_around_it() {
    let scores = [(0, 0.9), (400, 0.02), (500, 0.04), (900, 0.5), (1400, 0.0), (1401, 0.9)];
    let found = scenes(&scores, 10);
    assert_eq!(found.iter().map(|scene| scene.at_ms).collect::<Vec<_>>(), [0, 900, 1401]);
    assert_eq!(found[0].around, 0.03);
    assert_eq!(found[1].around, 0.02);
    // 900 is one millisecond too far away.
    assert_eq!(found[2].around, 0.0);
}

#[test]
fn a_lone_change_has_nothing_around_it_and_the_strongest_stay() {
    assert_eq!(scenes(&[(0, 0.5)], 10), [SceneScore { at_ms: 0, score: 0.5, around: 0.0 }]);
    assert!(scenes(&[], 10).is_empty());
    let scores = [(0, 0.2), (1000, 0.9), (2000, 0.1), (3000, 0.8)];
    let times: Vec<u64> = scenes(&scores, 2).iter().map(|scene| scene.at_ms).collect();
    assert_eq!(times, [1000, 3000]);
}

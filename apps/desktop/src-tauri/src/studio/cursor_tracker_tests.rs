//! Unit tests of the cursor track encoding: tracker time to source time
//! across pause gaps, the resting position carried into each segment, and
//! the JSON that `cursor.json` holds. No pointer is read and no thread starts.

use super::*;

/// Two recorded segments: tracker 1000 to 3000 ms is source 0 to 2000 ms,
/// a pause, then tracker 5000 ms onward is source 2000 ms onward.
fn spans() -> Vec<Span> {
    vec![
        Span {
            start_ms: 1000.0,
            end_ms: Some(3000.0),
            base_ms: 0.0,
        },
        Span {
            start_ms: 5000.0,
            end_ms: None,
            base_ms: 2000.0,
        },
    ]
}

#[test]
fn map_time_follows_the_segments_and_skips_the_pause() {
    let spans = spans();
    assert_eq!(map_time(&spans, 1000.0, 9000.0), Some(0.0));
    assert_eq!(map_time(&spans, 2500.0, 9000.0), Some(1500.0));
    assert_eq!(map_time(&spans, 3000.0, 9000.0), Some(2000.0));
    assert_eq!(map_time(&spans, 5500.0, 9000.0), Some(2500.0));
    // Before the first frame, during the pause, after "now".
    assert_eq!(map_time(&spans, 500.0, 9000.0), None);
    assert_eq!(map_time(&spans, 4000.0, 9000.0), None);
    assert_eq!(map_time(&spans, 9500.0, 9000.0), None);
    assert_eq!(map_time(&[], 1000.0, 9000.0), None);
}

#[test]
fn map_moves_drops_the_pause_and_carries_the_resting_position() {
    let moves = vec![
        (500.0, 0.1, 0.1),  // before recording: only the position is kept
        (1500.0, 0.2, 0.2), // source 500
        (4000.0, 0.3, 0.3), // during the pause
        (6000.0, 0.4, 0.4), // source 3000
    ];
    let mapped = map_moves(&moves, &spans(), 9000.0);
    assert_eq!(
        mapped,
        vec![
            (0.0, 0.1, 0.1),
            (500.0, 0.2, 0.2),
            // The second segment starts where the cursor rested.
            (2000.0, 0.3, 0.3),
            (3000.0, 0.4, 0.4),
        ]
    );
}

#[test]
fn map_moves_without_an_earlier_position_starts_with_the_first_move() {
    let moves = vec![(1200.0, 0.5, 0.5)];
    let mapped = map_moves(&moves, &spans()[..1], 9000.0);
    assert_eq!(mapped, vec![(200.0, 0.5, 0.5)]);
    assert!(map_moves(&[], &spans(), 9000.0).is_empty());
}

#[test]
fn source_times_never_go_backwards() {
    // A dense track over both segments and the pause.
    let moves: Vec<(f64, f64, f64)> = (0..800)
        .map(|index| {
            let t = index as f64 * 10.0;
            (t, (index % 100) as f64 / 100.0, 0.5)
        })
        .collect();
    let mapped = map_moves(&moves, &spans(), 7000.0);
    assert!(!mapped.is_empty());
    for pair in mapped.windows(2) {
        assert!(pair[1].0 >= pair[0].0, "{:?} then {:?}", pair[0], pair[1]);
    }
    let last = mapped.last().unwrap();
    assert_eq!(last.0, 4000.0);
}

#[test]
fn build_json_writes_schema_version_moves_and_named_clicks() {
    let data = TrackData {
        moves: vec![(1500.0, 0.123_456_7, 0.5)],
        clicks: vec![
            (1600.0, 0.25, 0.75, 0, true),
            (1700.0, 0.25, 0.75, 0, false),
            (5100.0, 0.5, 0.5, 1, true),
            (5200.0, 0.5, 0.5, 9, true), // an unknown button is "middle"
            (4000.0, 0.5, 0.5, 0, true), // during the pause: dropped
        ],
    };
    let json = build_json(&data, &spans(), 9000.0);
    assert_eq!(
        json,
        "{\"schemaVersion\":1,\"moves\":[[500.0,0.12346,0.50000],[2000.0,0.12346,0.50000]],\"clicks\":[\
         [600.0,0.25000,0.75000,\"left\",1],\
         [700.0,0.25000,0.75000,\"left\",0],\
         [2100.0,0.50000,0.50000,\"right\",1],\
         [2200.0,0.50000,0.50000,\"middle\",1]]}"
    );
    let parsed: serde_json::Value = serde_json::from_str(&json).expect("valid JSON");
    assert_eq!(parsed["schemaVersion"], 1);
}

#[test]
fn build_json_skips_values_that_are_not_numbers() {
    let data = TrackData {
        moves: vec![
            (1100.0, f64::NAN, 0.5),
            (1200.0, 0.5, f64::INFINITY),
            (1300.0, 0.5, 0.5),
        ],
        clicks: vec![(1400.0, f64::NAN, 0.5, 0, true)],
    };
    let json = build_json(&data, &spans(), 9000.0);
    let parsed: serde_json::Value = serde_json::from_str(&json).expect("valid JSON");
    // The good move, and the same position carried into the second segment.
    assert_eq!(parsed["moves"].as_array().unwrap().len(), 2);
    assert_eq!(parsed["clicks"].as_array().unwrap().len(), 0);
}

#[test]
fn build_json_of_an_empty_track_is_still_a_valid_file() {
    let json = build_json(&TrackData::default(), &spans(), 9000.0);
    assert_eq!(json, "{\"schemaVersion\":1,\"moves\":[],\"clicks\":[]}");
}

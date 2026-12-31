//! Unit tests of the filters that cut a camera or microphone track. They
//! check the text that is given to ffmpeg. The last one runs a real ffmpeg:
//!
//! `BACKSTAGE_TEST_FFMPEG=<ffmpeg> cargo test sound_time -- --ignored --nocapture --test-threads=1`

use super::*;

fn piece(media_start_ms: f64, media_end_ms: f64, at_ms: f64) -> TrackPiece {
    TrackPiece {
        media_start_ms,
        media_end_ms,
        at_ms,
    }
}

#[test]
fn a_take_without_a_pause_is_converted_as_before() {
    assert_eq!(video_filter(&[]), "");
    assert_eq!(audio_filter(&[]), "aresample=async=1:first_pts=0");
    assert!(check_pieces(&[]).is_ok());
}

#[test]
fn each_part_is_cut_out_and_put_in_its_place() {
    // 400 ms too much were recorded before the second part.
    let pieces = [piece(0.0, 2000.0, 0.0), piece(2400.0, 5000.0, 2000.0)];
    assert!(check_pieces(&pieces).is_ok());
    let keep = "gte(t,0.000000)*lt(t,2.000000)+gte(t,2.400000)*lt(t,5.000000)";
    let place = "PTS+(gte(T,0.000000)*(0.000000)+gte(T,2.400000)*(-0.400000))/TB";
    assert_eq!(video_filter(&pieces), format!("select='{keep}',setpts='{place}',"));
    let audio = audio_filter(&pieces);
    assert!(audio.contains(&format!("aselect='{keep}',asetpts='{place}'")), "{audio}");
    assert!(audio.ends_with("aresample=async=1:min_hard_comp=0.03:first_pts=0"), "{audio}");
}

#[test]
fn a_shift_takes_the_place_of_the_one_before() {
    // Shifts of -100, -300 and +200 ms: each is written as the step from the last.
    let pieces = [
        piece(100.0, 1000.0, 0.0),
        piece(1300.0, 2000.0, 1000.0),
        piece(2000.0, 3000.0, 2200.0),
    ];
    assert!(check_pieces(&pieces).is_ok());
    assert_eq!(
        placed(&pieces),
        "PTS+(gte(T,0.100000)*(-0.100000)+gte(T,1.300000)*(-0.200000)+gte(T,2.000000)*(0.500000))/TB"
    );
}

#[test]
fn parts_that_make_no_sense_are_refused() {
    let bad = [
        vec![piece(f64::NAN, 1000.0, 0.0)],
        vec![piece(0.0, f64::INFINITY, 0.0)],
        vec![piece(1000.0, 1000.0, 0.0)],
        vec![piece(-50.0, 1000.0, 0.0)],
        // Covers the part before it, in the recorded or in the finished file.
        vec![piece(0.0, 1000.0, 0.0), piece(500.0, 2000.0, 1000.0)],
        vec![piece(0.0, 1000.0, 0.0), piece(1000.0, 2000.0, 500.0)],
        (0..=MAX_PIECES)
            .map(|index| index as f64 * 10.0)
            .map(|start| piece(start, start + 10.0, start))
            .collect(),
    ];
    for pieces in bad {
        assert!(check_pieces(&pieces).is_err(), "{}", pieces.len());
    }
}

#[test]
fn the_parts_come_from_the_webview_in_camel_case() {
    let json = serde_json::json!({ "mediaStartMs": 1.5, "mediaEndMs": 20.0, "atMs": 0.0 });
    let piece: TrackPiece = serde_json::from_value(json).unwrap();
    assert_eq!((piece.media_start_ms, piece.media_end_ms, piece.at_ms), (1.5, 20.0, 0.0));
}

/// Runs ffmpeg and returns what it writes to stdout.
fn ffmpeg(args: &[&str]) -> Vec<u8> {
    let path = std::env::var_os("BACKSTAGE_TEST_FFMPEG").expect("BACKSTAGE_TEST_FFMPEG: the path of an ffmpeg");
    let mut command = std::process::Command::new(path);
    let output = command.args(["-loglevel", "error"]).args(args).output().expect("ffmpeg starts");
    let reason = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "{args:?}: {reason}");
    output.stdout
}

/// The moments (ms) at which a mark starts, and none may be outside its part.
/// `loud` holds the time of every sample or frame that shows a mark.
fn assert_marks(name: &str, loud: &[f64], parts: usize, tolerance_ms: f64) {
    for part in 0..parts {
        let due = part as f64 * 1000.0 + 500.0;
        let first = loud.iter().copied().find(|at| (at - due).abs() < 300.0);
        let first = first.unwrap_or_else(|| panic!("{name}: no mark at {due} ms"));
        println!("{name}: mark {part} due at {due} ms, seen at {first:.1} ms");
        assert!((first - due).abs() <= tolerance_ms, "{name}: mark {part}");
    }
    let stray = loud.iter().find(|at| {
        let in_part = *at % 1000.0;
        in_part < 500.0 - tolerance_ms || in_part > 600.0 + tolerance_ms
    });
    assert_eq!(stray, None, "{name}: something of a pause was kept");
}

/// Ten parts of 1000 ms, and after each one 400 ms that belong to a pause.
/// Every part has a mark from 500 to 600 ms; so has every pause.
#[test]
#[ignore = "needs a real ffmpeg; cuts a file as a browser records it"]
fn sound_time_of_a_take_with_nine_pauses_stays_in_step() {
    const PARTS: usize = 10;
    let pieces: Vec<TrackPiece> = (0..PARTS)
        .map(|part| (part as f64 * 1400.0, part as f64 * 1000.0))
        .map(|(from, at)| piece(from, from + 1000.0, at))
        .collect();
    let mark = |time: &str| format!("(between(mod({time},1.4),0.5,0.6)+between(mod({time},1.4),1.1,1.3))");
    let picture = format!("color=black:s=64x64:r=30:d=14,geq=lum='16+219*{}':cb=128:cr=128", mark("T"));
    let sound = format!("aevalsrc='0.5*sin(2*PI*1000*t)*{}':s=48000:d=14", mark("t"));
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("track.webm");
    let file = file.to_str().unwrap();
    ffmpeg(&[
        "-f", "lavfi", "-i", &picture, "-f", "lavfi", "-i", &sound, "-c:v", "libvpx", "-b:v", "1M", "-c:a", "libopus",
        "-y", file,
    ]);

    let filter = audio_filter(&pieces);
    let samples = ffmpeg(&["-i", file, "-vn", "-af", &filter, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"]);
    let loud: Vec<f64> = samples
        .chunks_exact(4)
        .map(|value| f32::from_le_bytes([value[0], value[1], value[2], value[3]]))
        .enumerate()
        .filter(|(_, value)| value.abs() > 0.1)
        .map(|(index, _)| index as f64 / 48.0)
        .collect();
    assert_marks("sound", &loud, PARTS, 35.0);

    let filter = format!("{}scale=2:2,format=gray", video_filter(&pieces));
    let frames = ffmpeg(&["-i", file, "-an", "-vf", &filter, "-fps_mode", "cfr", "-r", "30", "-f", "rawvideo", "-"]);
    let bright: Vec<f64> = frames
        .chunks_exact(4)
        .enumerate()
        .filter(|(_, frame)| frame[0] > 128)
        .map(|(index, _)| index as f64 * 1000.0 / 30.0)
        .collect();
    assert_marks("picture", &bright, PARTS, 35.0);
}

//! Unit tests of the pure parts of the media module: what ffprobe and the
//! ffmpeg banner say about a file, the import frame rate and the waveform
//! peaks. Nothing here starts a program.

use super::*;
use crate::studio::media_import::{import_frame_rate, stills_concat_list};

// ---------------------------------------------------------------------------
// Numbers in ffprobe output
// ---------------------------------------------------------------------------

#[test]
fn parse_rational_reads_fractions_and_plain_numbers() {
    let ntsc = parse_rational("30000/1001").unwrap();
    assert!((ntsc - 29.970_029_97).abs() < 1e-6);
    assert_eq!(parse_rational("60/1"), Some(60.0));
    assert_eq!(parse_rational(" 25 "), Some(25.0));
}

#[test]
fn parse_rational_refuses_zero_negative_and_garbage() {
    for text in ["0/0", "30/0", "0/1", "-30/1", "abc", "", "30/x", "inf/1"] {
        assert_eq!(parse_rational(text), None, "{text}");
    }
}

#[test]
fn json_number_reads_strings_and_numbers() {
    assert_eq!(json_number(&serde_json::json!("12.5")), Some(12.5));
    assert_eq!(json_number(&serde_json::json!(3)), Some(3.0));
    assert_eq!(json_number(&serde_json::json!(null)), None);
    assert_eq!(json_number(&serde_json::json!("N/A")), None);
}

// ---------------------------------------------------------------------------
// ffprobe JSON
// ---------------------------------------------------------------------------

#[test]
fn a_screen_recording_with_sound() {
    let json = serde_json::json!({
        "format": { "duration": "12.3456" },
        "streams": [
            { "codec_type": "video", "width": 2560, "height": 1440, "avg_frame_rate": "60/1" },
            { "codec_type": "audio", "duration": "12.0" }
        ]
    });
    let probe = parse_ffprobe_json(&json);
    assert!(probe.has_video);
    assert!(probe.has_audio);
    assert_eq!(probe.width, Some(2560));
    assert_eq!(probe.height, Some(1440));
    assert_eq!(probe.fps, Some(60.0));
    assert_eq!(probe.duration_ms, 12_346.0);
}

#[test]
fn a_phone_video_turned_a_quarter_swaps_width_and_height() {
    for rotation in [
        serde_json::json!({ "tags": { "rotate": "90" } }),
        serde_json::json!({ "side_data_list": [{ "rotation": -90 }] }),
        serde_json::json!({ "side_data_list": [{ "rotation": 270 }] }),
    ] {
        let mut stream = serde_json::json!({
            "codec_type": "video", "width": 1920, "height": 1080, "avg_frame_rate": "30/1"
        });
        for (key, value) in rotation.as_object().unwrap() {
            stream[key] = value.clone();
        }
        let probe = parse_ffprobe_json(&serde_json::json!({ "streams": [stream] }));
        assert_eq!(
            (probe.width, probe.height),
            (Some(1080), Some(1920)),
            "{rotation}"
        );
    }
    let upside_down = serde_json::json!({ "streams": [{
        "codec_type": "video", "width": 1920, "height": 1080, "tags": { "rotate": "180" }
    }] });
    let probe = parse_ffprobe_json(&upside_down);
    assert_eq!((probe.width, probe.height), (Some(1920), Some(1080)));
}

/// The size `parse_ffprobe_json` gives for a stream with this pixel shape.
fn probed_size(width: u32, height: u32, extra: serde_json::Value) -> (Option<u32>, Option<u32>) {
    let mut stream = serde_json::json!({
        "codec_type": "video", "width": width, "height": height
    });
    for (key, value) in extra.as_object().unwrap() {
        stream[key] = value.clone();
    }
    let probe = parse_ffprobe_json(&serde_json::json!({ "streams": [stream] }));
    (probe.width, probe.height)
}

#[test]
fn pixels_that_are_not_square_give_the_size_the_video_is_shown_at() {
    let sar = |text: &str| serde_json::json!({ "sample_aspect_ratio": text });
    // HDV: stored as 1440x1080, shown as 16:9.
    assert_eq!(probed_size(1440, 1080, sar("4:3")), (Some(1920), Some(1080)));
    // Narrow pixels make the picture taller, not smaller.
    assert_eq!(probed_size(720, 480, sar("8:9")), (Some(720), Some(540)));
    // A phone held upright: the wide side of the pixels turns with the picture.
    let turned = serde_json::json!({
        "sample_aspect_ratio": "4:3", "side_data_list": [{ "rotation": -90 }]
    });
    assert_eq!(probed_size(1440, 1080, turned), (Some(1080), Some(1920)));
}

#[test]
fn square_and_unknown_pixels_keep_the_stored_size() {
    for text in ["1:1", "0:1", "N/A", ""] {
        let extra = serde_json::json!({ "sample_aspect_ratio": text });
        assert_eq!(probed_size(1441, 1080, extra), (Some(1441), Some(1080)), "{text}");
    }
    assert_eq!(
        probed_size(1441, 1080, serde_json::json!({})),
        (Some(1441), Some(1080))
    );
}

#[test]
fn cover_art_of_an_audio_file_is_not_a_video() {
    let json = serde_json::json!({
        "format": { "duration": "200.0" },
        "streams": [
            { "codec_type": "audio" },
            { "codec_type": "video", "width": 600, "height": 600, "disposition": { "attached_pic": 1 } }
        ]
    });
    let probe = parse_ffprobe_json(&json);
    assert!(!probe.has_video);
    assert!(probe.has_audio);
    assert_eq!(probe.width, None);
    assert_eq!(probe.duration_ms, 200_000.0);
}

#[test]
fn the_first_video_stream_wins_and_a_missing_duration_comes_from_it() {
    let json = serde_json::json!({
        "format": {},
        "streams": [
            { "codec_type": "video", "width": 1280, "height": 720, "avg_frame_rate": "0/0",
              "r_frame_rate": "25/1", "duration": "4.5" },
            { "codec_type": "video", "width": 640, "height": 480, "avg_frame_rate": "30/1" }
        ]
    });
    let probe = parse_ffprobe_json(&json);
    assert_eq!(probe.width, Some(1280));
    // avg_frame_rate 0/0 falls back to r_frame_rate.
    assert_eq!(probe.fps, Some(25.0));
    assert_eq!(probe.duration_ms, 4500.0);
}

#[test]
fn absurd_frame_rates_and_durations_are_dropped() {
    let json = serde_json::json!({
        "format": { "duration": "-1" },
        "streams": [{ "codec_type": "video", "width": 100, "height": 100, "avg_frame_rate": "90000/1" }]
    });
    let probe = parse_ffprobe_json(&json);
    assert_eq!(probe.fps, None);
    assert_eq!(probe.duration_ms, 0.0);
    assert_eq!(parse_ffprobe_json(&serde_json::json!({})).duration_ms, 0.0);
}

// ---------------------------------------------------------------------------
// ffmpeg banner (when there is no ffprobe)
// ---------------------------------------------------------------------------

const BANNER: &str = "ffmpeg version 6.1.1 Copyright (c) 2000-2023 the FFmpeg developers
  configuration: --enable-gpl
Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'C:\\Users\\me\\clip.mp4':
  Metadata:
    major_brand     : isom
  Duration: 00:01:02.50, start: 0.000000, bitrate: 4123 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 3998 kb/s, 29.97 fps, 29.97 tbr, 30k tbn (default)
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 128 kb/s (default)
  Stream #0:2[0x3](und): Video: mjpeg (Baseline), yuvj420p, 300x300, 90k tbr, 90k tbn (attached pic)
At least one output file must be specified";

#[test]
fn the_banner_gives_duration_size_rate_and_tracks() {
    let probe = parse_ffmpeg_banner(BANNER).expect("an input");
    assert_eq!(probe.duration_ms, 62_500.0);
    assert!(probe.has_video);
    assert!(probe.has_audio);
    assert_eq!(probe.width, Some(1920));
    assert_eq!(probe.height, Some(1080));
    assert_eq!(probe.fps, Some(29.97));
}

#[test]
fn the_banner_gives_the_shown_size_of_pixels_that_are_not_square() {
    let size = |shape: &str| {
        let banner = BANNER.replace("1920x1080 [SAR 1:1 DAR 16:9]", shape);
        let probe = parse_ffmpeg_banner(&banner).expect("an input");
        (probe.width, probe.height)
    };
    let shown = (Some(1920), Some(1080));
    let stored = (Some(1440), Some(1080));
    assert_eq!(size("1440x1080 [SAR 4:3 DAR 16:9]"), shown);
    // The file says something else than the codec: the file counts.
    assert_eq!(size("1440x1080 [SAR 1:1 DAR 4:3], SAR 4:3 DAR 16:9"), shown);
    assert_eq!(size("1440x1080 [SAR 1:1 DAR 4:3]"), stored);
    assert_eq!(size("1440x1080"), stored);
}

#[test]
fn a_banner_without_an_input_is_not_a_probe() {
    assert!(parse_ffmpeg_banner("clip.mp4: No such file or directory").is_none());
    // A Duration line before the input description does not count.
    assert!(parse_ffmpeg_banner("  Duration: 00:00:10.00, start: 0").is_none());
}

#[test]
fn clock_times() {
    assert_eq!(parse_clock_ms("00:01:02.50"), Some(62_500.0));
    assert_eq!(parse_clock_ms(" 10:00:00.00 "), Some(36_000_000.0));
    assert_eq!(parse_clock_ms("N/A"), None);
    assert_eq!(parse_clock_ms("00:01"), None);
    assert_eq!(parse_clock_ms("-01:00:00"), None);
}

#[test]
fn frame_size_skips_codec_tags_and_tiny_sizes() {
    let line = "Stream #0:0: Video: h264 (avc1 / 0x31637661), yuv420p, 1280x720 [SAR 1:1 DAR 16:9]";
    assert_eq!(find_frame_size(line), Some((1280, 720)));
    assert_eq!(find_frame_size("Video: rawvideo, 8x8, 2x2"), None);
    assert_eq!(find_frame_size("Video: h264, 123456x720"), None);
}

#[test]
fn frame_rate_is_the_number_before_fps() {
    assert_eq!(
        find_frame_rate("Video: h264, 1920x1080, 3998 kb/s, 59.94 fps, 59.94 tbr"),
        Some(59.94)
    );
    assert_eq!(find_frame_rate("Video: h264, 1920x1080, 90k tbr"), None);
    assert_eq!(find_frame_rate("Video: h264, 0 fps"), None);
}

// ---------------------------------------------------------------------------
// Import frame rate
// ---------------------------------------------------------------------------

#[test]
fn import_keeps_ntsc_fractions_and_whole_rates() {
    assert_eq!(import_frame_rate(Some(29.97)).0, "30000/1001");
    assert_eq!(import_frame_rate(Some(23.976)).0, "24000/1001");
    assert_eq!(import_frame_rate(Some(59.94)).0, "60000/1001");
    assert_eq!(import_frame_rate(Some(25.0)), ("25".to_string(), 25.0));
    assert_eq!(import_frame_rate(Some(24.999)), ("25".to_string(), 25.0));
}

#[test]
fn import_caps_high_rates_and_falls_back_to_30() {
    assert_eq!(import_frame_rate(Some(120.0)), ("60".to_string(), 60.0));
    assert_eq!(import_frame_rate(None), ("30".to_string(), 30.0));
    assert_eq!(import_frame_rate(Some(f64::NAN)), ("30".to_string(), 30.0));
    assert_eq!(import_frame_rate(Some(0.5)), ("30".to_string(), 30.0));
    let (text, value) = import_frame_rate(Some(12.5));
    assert_eq!(text, "12.500");
    assert_eq!(value, 12.5);
}

// ---------------------------------------------------------------------------
// The conversion to an editor track
// ---------------------------------------------------------------------------

#[test]
fn a_converted_track_has_square_pixels_and_even_sides() {
    let job = VideoTranscode {
        input: Path::new("/in.m2t"),
        concat_list: false,
        part: Path::new("/out.part"),
        rate: "25",
        has_audio: false,
        width: 1920,
        height: 1080,
        fps: 25,
        pieces: &[],
    };
    let cmd = video_transcode_command(Path::new("ffmpeg"), &job, &[], "yuv420p");
    let args: Vec<String> = cmd
        .as_std()
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    let at = args.iter().position(|arg| arg == "-vf").expect("a filter");
    assert_eq!(
        args[at + 1],
        "scale=w='trunc(round(iw*max(sar,1))/2)*2':h='trunc(round(ih*max(1/sar,1))/2)*2',\
         setsar=1,format=yuv420p"
    );
}

// ---------------------------------------------------------------------------
// Waveform peaks
// ---------------------------------------------------------------------------

#[test]
fn peaks_keep_the_loudest_sample_of_each_window() {
    let mut peaks = PeakWindows::new();
    for index in 0..PEAK_WINDOW {
        peaks.push(if index == 7 { -1200 } else { 3 });
    }
    for _ in 0..PEAK_WINDOW {
        peaks.push(500);
    }
    // A partial last window still counts.
    peaks.push(i16::MIN);
    assert_eq!(peaks.finish(), vec![1200, 500, 32_768]);
}

#[test]
fn no_samples_give_no_peaks() {
    assert!(PeakWindows::new().finish().is_empty());
    assert!(!PeakWindows::new().is_full());
}

// ---------------------------------------------------------------------------
// Still pictures as a screen track
// ---------------------------------------------------------------------------

#[test]
fn a_stills_list_times_each_picture_and_repeats_the_last() {
    let frames = vec![
        (std::path::PathBuf::from("/data/page-1.png"), 5000.0),
        (std::path::PathBuf::from("/data/page-2.png"), 2500.0),
    ];
    assert_eq!(
        stills_concat_list(&frames),
        "ffconcat version 1.0\n\
         file '/data/page-1.png'\nduration 5.000\n\
         file '/data/page-2.png'\nduration 2.500\n\
         file '/data/page-2.png'\n"
    );
}

#[test]
fn a_quote_in_a_stills_path_is_escaped() {
    let frames = vec![(std::path::PathBuf::from("/data/it's.png"), 1000.0)];
    let list = stills_concat_list(&frames);
    assert!(list.contains("file '/data/it'\\''s.png'\nduration 1.000\n"));
}

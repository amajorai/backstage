//! Unit tests of the pure parts of capture: which display a rectangle is on,
//! the capture target the webview sends, the recording filter and the
//! encoder options. Nothing here lists displays or captures the screen.

use super::*;

fn display(id: &str, x: i32, y: i32, width: u32, height: u32) -> CaptureDisplay {
    CaptureDisplay {
        id: id.to_string(),
        name: format!("Display {id}"),
        x,
        y,
        width,
        height,
        scale_factor: 1.0,
        is_primary: id == "1",
    }
}

fn plan(pre_filter: Option<&str>) -> InputPlan {
    InputPlan {
        label: "gdigrab",
        fps: 30,
        input_args: Vec::new(),
        pre_filter: pre_filter.map(str::to_string),
        #[cfg(target_os = "macos")]
        screen: None,
    }
}

fn value_after(args: &[String], flag: &str) -> String {
    let index = args
        .iter()
        .position(|arg| arg == flag)
        .unwrap_or_else(|| panic!("no {flag} in {args:?}"));
    args[index + 1].clone()
}

// ---------------------------------------------------------------------------
// Displays
// ---------------------------------------------------------------------------

#[test]
fn a_rectangle_belongs_to_the_display_it_overlaps_most() {
    // Primary at 0,0 and a second display to its left (negative coordinates).
    let displays = vec![display("1", 0, 0, 1920, 1080), display("2", -2560, 0, 2560, 1440)];
    let on_primary = display_for_rect(&displays, 100, 100, 900, 700).unwrap();
    assert_eq!(on_primary.id, "1");
    let on_left = display_for_rect(&displays, -2000, 200, -1000, 900).unwrap();
    assert_eq!(on_left.id, "2");
    // Straddling the edge: 300 px on the left display, 700 px on the primary.
    let straddling = display_for_rect(&displays, -300, 0, 700, 500).unwrap();
    assert_eq!(straddling.id, "1");
}

#[test]
fn a_rectangle_off_every_display_or_of_no_size_has_no_display() {
    let displays = vec![display("1", 0, 0, 1920, 1080)];
    assert!(display_for_rect(&displays, 5000, 5000, 6000, 6000).is_none());
    // Touching the edge is not an overlap.
    assert!(display_for_rect(&displays, 1920, 0, 2000, 100).is_none());
    assert!(display_for_rect(&displays, 100, 100, 100, 500).is_none());
    assert!(display_for_rect(&[], 0, 0, 10, 10).is_none());
}

#[test]
fn capture_targets_deserialize_by_kind() {
    let display: CaptureTarget = serde_json::from_value(serde_json::json!({ "kind": "display", "displayId": "7" })).unwrap();
    assert!(matches!(display, CaptureTarget::Display { ref display_id } if display_id == "7"));

    let region: CaptureTarget = serde_json::from_value(serde_json::json!({
        "kind": "region",
        "displayId": "1",
        "rect": { "x": 10.5, "y": 20, "width": 640, "height": 360 }
    }))
    .unwrap();
    match region {
        CaptureTarget::Region { display_id, rect } => {
            assert_eq!(display_id, "1");
            assert_eq!(rect.x, 10.5);
            assert_eq!(rect.width, 640.0);
        }
        other => panic!("expected a region, got {other:?}"),
    }

    let window: CaptureTarget = serde_json::from_value(serde_json::json!({ "kind": "window", "windowId": "0x1234" })).unwrap();
    assert!(matches!(window, CaptureTarget::Window { ref window_id } if window_id == "0x1234"));

    for wrong in [
        serde_json::json!({ "kind": "camera", "displayId": "1" }),
        serde_json::json!({ "kind": "display" }),
        serde_json::json!({ "displayId": "1" }),
    ] {
        assert!(serde_json::from_value::<CaptureTarget>(wrong.clone()).is_err(), "{wrong}");
    }
}

#[test]
fn capture_info_serializes_in_camel_case_without_empty_names() {
    let info = CaptureInfo {
        mode: "region",
        rect: RectPx {
            x: -100,
            y: 20,
            width: 640,
            height: 360,
        },
        scale_factor: 1.5,
        monitor_name: None,
        window_title: None,
    };
    assert_eq!(
        serde_json::to_value(&info).unwrap(),
        serde_json::json!({
            "mode": "region",
            "rect": { "x": -100, "y": 20, "width": 640, "height": 360 },
            "scaleFactor": 1.5
        })
    );
}

// ---------------------------------------------------------------------------
// Filter and encoder options
// ---------------------------------------------------------------------------

#[test]
fn the_record_filter_converts_to_bt709_after_the_crop() {
    assert_eq!(
        record_filter(&plan(None), Encoder::SOFTWARE),
        "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
    );
    let qsv = Encoder {
        kind: EncoderKind::Qsv,
        lean: false,
    };
    assert_eq!(
        record_filter(&plan(Some("crop=640:360:10:20")), qsv),
        "crop=640:360:10:20,scale=out_color_matrix=bt709:out_range=tv,format=nv12"
    );
}

/// What ffmpeg makes of `area_crop` for an input of `iw` x `ih`: one step
/// after the other from left to right, as doubles, like its own expressions.
fn crop_of(filter: &str, iw: u32, ih: u32) -> Vec<u32> {
    let parts = filter.strip_prefix("crop=").expect("a crop").split(':');
    parts
        .map(|part| {
            let (inside, after) = part.strip_prefix("floor(").unwrap().split_once(')').unwrap();
            let (name, steps) = inside.split_at(2);
            let size = if name == "iw" { iw } else { ih };
            let (times, over) = steps.strip_prefix('*').unwrap().split_once('/').unwrap();
            let top = f64::from(size) * times.parse::<f64>().unwrap();
            let whole = over.split('/').fold(top, |value, by| value / by.parse::<f64>().unwrap()).floor();
            (if after == "*2" { whole * 2.0 } else { whole }) as u32
        })
        .collect()
}

#[test]
fn an_area_keeps_every_row_and_column() {
    let area = |width, height| RectPx { x: 300, y: 200, width, height };
    // 400 of 768 is not a round decimal: it became 398.
    let crop = area_crop(&area(600, 400), (300, 200), (1024, 768));
    assert_eq!(crop_of(&crop, 1024, 768), [600, 400, 300, 200]);
    // Every even size of some usual displays, at an odd start.
    for (display_w, display_h) in [(1024, 768), (1440, 900), (1728, 1117), (3024, 1964), (3840, 2160)] {
        for width in (16..display_w - 1).step_by(2) {
            let height = (width * display_h / display_w / 2 * 2).max(2);
            let crop = area_crop(&area(width, height), (1, 1), (display_w, display_h));
            assert_eq!(crop_of(&crop, display_w, display_h), [width, height, 1, 1], "{crop}");
        }
    }
    // A 2x display that arrives in points: half of each number.
    let crop = area_crop(&area(1200, 800), (600, 400), (2048, 1536));
    assert_eq!(crop_of(&crop, 1024, 768), [600, 400, 300, 200]);
}

#[test]
fn encoder_names_and_hardware_flags() {
    let all = [
        (EncoderKind::Nvenc, "h264_nvenc"),
        (EncoderKind::Qsv, "h264_qsv"),
        (EncoderKind::Amf, "h264_amf"),
        (EncoderKind::VideoToolbox, "h264_videotoolbox"),
        (EncoderKind::X264, "libx264"),
    ];
    for (kind, name) in all {
        let encoder = Encoder { kind, lean: false };
        assert_eq!(encoder.name(), name);
        assert_eq!(encoder.is_hardware(), kind != EncoderKind::X264);
    }
    for kind in hardware_candidates() {
        assert_ne!(*kind, EncoderKind::X264);
    }
}

#[test]
fn every_recording_has_short_gops_no_b_frames_and_bt709_tags() {
    for kind in [
        EncoderKind::Nvenc,
        EncoderKind::Qsv,
        EncoderKind::Amf,
        EncoderKind::VideoToolbox,
        EncoderKind::X264,
    ] {
        for lean in [false, true] {
            let encoder = Encoder { kind, lean };
            let args = encoder.record_args(1920, 1080, 60);
            assert_eq!(value_after(&args, "-c:v"), encoder.name(), "{kind:?}");
            assert_eq!(value_after(&args, "-g"), "30", "{kind:?}");
            assert_eq!(value_after(&args, "-bf"), "0", "{kind:?}");
            assert_eq!(value_after(&args, "-pix_fmt"), encoder.pixel_format(), "{kind:?}");
            assert_eq!(value_after(&args, "-color_range"), "tv", "{kind:?}");
        }
    }
}

#[test]
fn the_lean_set_is_only_the_encoder_and_a_bitrate_that_follows_the_pixel_rate() {
    let lean = Encoder {
        kind: EncoderKind::Nvenc,
        lean: true,
    };
    let args = lean.record_args(1920, 1080, 60);
    assert_eq!(&args[..4], ["-c:v", "h264_nvenc", "-b:v", "12441600"]);
    assert!(!args.iter().any(|arg| arg == "-rc"));
    // Small and huge recordings stay inside 8 and 60 Mbit/s.
    assert_eq!(value_after(&lean.record_args(640, 360, 30), "-b:v"), "8000000");
    assert_eq!(value_after(&lean.record_args(7680, 4320, 120), "-b:v"), "60000000");
    // libx264 has no lean set: it keeps constant quality.
    let software = Encoder {
        kind: EncoderKind::X264,
        lean: true,
    };
    assert_eq!(value_after(&software.record_args(1920, 1080, 60), "-crf"), "18");
}

#[test]
fn transcodes_use_a_slower_preset_in_software_only() {
    let software = Encoder::SOFTWARE.transcode_args(1920, 1080, 30);
    assert_eq!(value_after(&software, "-preset"), "veryfast");
    assert_eq!(value_after(&software, "-crf"), "20");
    let nvenc = Encoder {
        kind: EncoderKind::Nvenc,
        lean: false,
    };
    assert_eq!(nvenc.transcode_args(1920, 1080, 30), nvenc.record_args(1920, 1080, 30));
}

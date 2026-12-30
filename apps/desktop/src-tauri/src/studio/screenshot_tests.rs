// Pure parts of `screenshot.rs`, the window filter and the payloads.

use super::*;
use crate::studio::screenshot_pipeline::ScreenshotTimings;

fn display() -> CaptureDisplay {
    CaptureDisplay {
        id: "D1@0,0".to_string(),
        name: "D1".to_string(),
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        scale_factor: 1.0,
        is_primary: true,
    }
}

fn window(id: &str, x: i32, y: i32, width: u32, height: u32) -> CaptureWindow {
    CaptureWindow {
        id: id.to_string(),
        title: id.to_string(),
        app_name: "app".to_string(),
        x,
        y,
        width,
        height,
        display_id: "D1@0,0".to_string(),
    }
}

#[test]
fn windows_on_keeps_those_reaching_into_the_display_in_order() {
    let list = vec![
        window("front", 100, 100, 400, 300),
        window("left-neighbour", -1920, 0, 1920, 1080),
        window("straddling", 1800, 500, 400, 300),
        window("below", 0, 1080, 400, 300),
        window("back", 0, 0, 1920, 1080),
    ];
    let ids: Vec<String> = windows_on(&display(), list).into_iter().map(|w| w.id).collect();
    assert_eq!(ids, ["front", "straddling", "back"]);
}

#[test]
fn purpose_and_mode_parse_from_the_contract_strings() {
    let purpose: OverlayPurpose = serde_json::from_value(serde_json::json!("screenshot")).unwrap();
    assert_eq!(purpose, OverlayPurpose::Screenshot);
    let purpose: OverlayPurpose = serde_json::from_value(serde_json::json!("record")).unwrap();
    assert_eq!(purpose, OverlayPurpose::Record);
    for (text, mode) in [("area", OverlayMode::Area), ("window", OverlayMode::Window), ("display", OverlayMode::Display)] {
        assert_eq!(serde_json::from_value::<OverlayMode>(serde_json::json!(text)).unwrap(), mode);
    }
    assert!(serde_json::from_value::<OverlayMode>(serde_json::json!("Area")).is_err());
}

#[test]
fn payloads_are_camel_case() {
    let session = OverlaySession {
        session_id: "s".to_string(),
        purpose: OverlayPurpose::Screenshot,
        mode: OverlayMode::Area,
        display: display(),
        frame_url: None,
        windows: vec![window("w", 0, 0, 10, 10)],
        displays: vec![display()],
        start_rect: Some(RectPx { x: 1, y: 2, width: 30, height: 40 }),
        grab_ms: 1.5,
    };
    let json = serde_json::to_value(&session).unwrap();
    for key in ["sessionId", "purpose", "mode", "display", "frameUrl", "windows", "displays", "startRect", "grabMs"] {
        assert!(json.get(key).is_some(), "{key}");
    }
    assert_eq!(json["frameUrl"], serde_json::Value::Null);
    assert_eq!(json["display"]["scaleFactor"], 1.0);
    assert_eq!(json["startRect"], serde_json::json!({ "x": 1, "y": 2, "width": 30, "height": 40 }));

    let result = ScreenshotResult {
        id: "r".to_string(),
        path: "p".to_string(),
        width: 1,
        height: 2,
        copied: false,
        copy_error: Some("why".to_string()),
        timings: ScreenshotTimings::default(),
    };
    let json = serde_json::to_value(&result).unwrap();
    for key in ["id", "path", "width", "height", "copied", "copyError", "timings"] {
        assert!(json.get(key).is_some(), "{key}");
    }
    for key in ["grabMs", "cropMs", "encodeMs", "copyMs", "saveMs", "totalMs"] {
        assert!(json["timings"].get(key).is_some(), "{key}");
    }
}

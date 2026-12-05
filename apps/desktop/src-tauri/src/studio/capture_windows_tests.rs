// Placement math of `capture_windows.rs`.

use super::*;

fn work() -> RectPx {
    // A 1920x1080 display with a 48 px taskbar at the bottom.
    RectPx { x: 0, y: 0, width: 1920, height: 1032 }
}

#[test]
fn bottom_center_sits_96_logical_px_above_the_work_area_bottom() {
    assert_eq!(hud_position(&work(), 1.0, HudAnchor::BottomCenter, 640, 72), (640, 1032 - 72 - 96));
    // At 150 % the gap is 144 physical px.
    assert_eq!(hud_position(&work(), 1.5, HudAnchor::BottomCenter, 960, 108), (480, 1032 - 108 - 144));
}

#[test]
fn bottom_right_keeps_24_logical_px_from_both_edges() {
    assert_eq!(hud_position(&work(), 1.0, HudAnchor::BottomRight, 360, 200), (1920 - 360 - 24, 1032 - 200 - 24));
    assert_eq!(hud_position(&work(), 2.0, HudAnchor::BottomRight, 720, 400), (1920 - 720 - 48, 1032 - 400 - 48));
}

#[test]
fn placement_follows_a_display_left_of_the_primary() {
    let left = RectPx { x: -2560, y: -200, width: 2560, height: 1400 };
    assert_eq!(hud_position(&left, 1.0, HudAnchor::BottomCenter, 640, 72), (-2560 + 960, -200 + 1400 - 72 - 96));
}

#[test]
fn a_toolbar_larger_than_the_work_area_stays_inside_its_top_left() {
    let small = RectPx { x: 100, y: 50, width: 300, height: 100 };
    assert_eq!(hud_position(&small, 1.0, HudAnchor::BottomCenter, 640, 200), (100, 50));
    assert_eq!(hud_position(&small, 0.0, HudAnchor::BottomRight, 640, 200), (100, 50));
}

#[test]
fn logical_sizes_are_clamped() {
    assert_eq!(clamp_logical(640.0), 640.0);
    assert_eq!(clamp_logical(1.0), 40.0);
    assert_eq!(clamp_logical(1e9), 4096.0);
    assert_eq!(clamp_logical(f64::NAN), 40.0);
}

#[test]
fn a_drag_is_told_from_rounding() {
    assert!(!moved_by_user(None, (10, 10)));
    assert!(!moved_by_user(Some((100, 100)), (102, 99)));
    assert!(moved_by_user(Some((100, 100)), (300, 100)));
}

#[test]
fn anchors_use_the_contract_names() {
    let anchor: HudAnchor = serde_json::from_value(serde_json::json!("bottom-center")).unwrap();
    assert_eq!(anchor, HudAnchor::BottomCenter);
    let anchor: HudAnchor = serde_json::from_value(serde_json::json!("bottom-right")).unwrap();
    assert_eq!(anchor, HudAnchor::BottomRight);
    assert!(serde_json::from_value::<HudAnchor>(serde_json::json!("top")).is_err());
    let json = serde_json::to_value(HudVisibility { visible: true }).unwrap();
    assert_eq!(json, serde_json::json!({ "visible": true }));
}

// Pure parts of `capture_displays.rs`: finding a remembered display, keeping
// an area on it, and the preview pictures.

use super::*;

fn display(id: &str, name: &str, width: u32, height: u32) -> CaptureDisplay {
    CaptureDisplay {
        id: id.to_string(),
        name: name.to_string(),
        x: 0,
        y: 0,
        width,
        height,
        scale_factor: 1.0,
        is_primary: id == "one@0,0",
    }
}

fn displays() -> Vec<CaptureDisplay> {
    vec![display("one@0,0", "one", 1920, 1080), display("two@1920,0", "two", 2560, 1440)]
}

#[test]
fn a_remembered_display_is_found_by_id_or_after_it_moved() {
    let displays = displays();
    let saved = SavedDisplay::new(&displays[1], &HashMap::new());
    assert_eq!(find_saved(&saved, &displays, &HashMap::new()).unwrap().id, "two@1920,0");
    let moved = SavedDisplay { id: "two@-2560,0".to_string(), ..saved.clone() };
    assert_eq!(find_saved(&moved, &displays, &HashMap::new()).unwrap().id, "two@1920,0");
}

/// Windows can give a monitor another device name when it is plugged in again.
#[test]
fn a_remembered_monitor_is_found_under_another_device_name() {
    let monitors = |two: &str| {
        HashMap::from([("one".to_string(), "path-main".to_string()), (two.to_string(), "path-second".to_string())])
    };
    let saved = SavedDisplay::new(&displays()[1], &monitors("two"));
    assert_eq!(saved.monitor, "path-second");
    let back = [display("one@0,0", "one", 1920, 1080), display("three@1920,0", "three", 2560, 1440)];
    assert_eq!(find_saved(&saved, &back, &monitors("three")).unwrap().id, "three@1920,0");
    // Another monitor of the same size on the new name is not the one.
    let other = HashMap::from([("three".to_string(), "path-third".to_string())]);
    assert!(find_saved(&saved, &back, &other).is_none());
    // What an older version saved has no monitor and matches none by it.
    let old = SavedDisplay { monitor: String::new(), ..saved };
    assert!(find_saved(&old, &back, &HashMap::from([("three".to_string(), String::new())])).is_none());
}

#[test]
fn an_unplugged_display_is_not_replaced_by_another_one() {
    let displays = displays();
    let gone = SavedDisplay { id: "three@0,0".into(), name: "three".into(), width: 1920, height: 1080, monitor: String::new() };
    assert!(find_saved(&gone, &displays, &HashMap::new()).is_none());
    // The same name with another size is another monitor on that port.
    let other = SavedDisplay { id: "two@0,0".into(), name: "two".into(), width: 1280, height: 720, monitor: String::new() };
    assert!(find_saved(&other, &displays, &HashMap::new()).is_none());
}

#[test]
fn an_area_is_kept_on_the_display() {
    let display = display("one@0,0", "one", 1920, 1080);
    let inside = SavedRect { x: 100, y: 50, width: 800, height: 600 };
    assert_eq!(area_on(inside, &display), Some(RectPx { x: 100, y: 50, width: 800, height: 600 }));
    let over = SavedRect { x: 1800, y: 1000, width: 800, height: 600 };
    assert_eq!(area_on(over, &display), Some(RectPx { x: 1800, y: 1000, width: 120, height: 80 }));
    let outside = SavedRect { x: 2000, y: 0, width: 800, height: 600 };
    assert_eq!(area_on(outside, &display), None);
    let left = SavedRect { x: -100, y: -10, width: 200, height: 100 };
    assert_eq!(area_on(left, &display), Some(RectPx { x: 0, y: 0, width: 100, height: 90 }));
}

#[test]
fn a_display_is_named_by_its_monitor_or_its_place() {
    let displays = displays();
    let names = HashMap::from([("two".to_string(), "DELL U2720Q".to_string())]);
    assert_eq!(display_title(&displays[0], 0, &names), "Main display");
    assert_eq!(display_title(&displays[1], 1, &names), "DELL U2720Q");
    assert_eq!(display_title(&displays[1], 1, &HashMap::new()), "Display 2");
}

#[test]
fn a_thumbnail_averages_and_keeps_the_ratio() {
    // Two columns, black and white: each half stays its own colour.
    let row: Vec<u8> = [[0u8, 0, 0, 255]; 4].concat().into_iter().chain([[200u8, 100, 50, 255]; 4].concat()).collect();
    let image = BgraImage::new(8, 4, row.repeat(4)).unwrap();
    let small = thumbnail(&image, 2).unwrap();
    assert_eq!((small.width, small.height), (2, 1));
    assert_eq!(small.pixels, [0, 0, 0, 255, 200, 100, 50, 255]);
    let mixed = thumbnail(&image, 1).unwrap();
    assert_eq!(mixed.pixels, [100, 50, 25, 255]);
    assert_eq!(thumbnail(&image, 100).unwrap(), image);
}

#[test]
fn the_saved_shape_reads_an_empty_and_a_partial_value() {
    assert_eq!(serde_json::from_value::<Saved>(serde_json::json!({})).unwrap(), Saved::default());
    let saved: Saved = serde_json::from_value(serde_json::json!({ "display": { "id": "a", "name": "a" } })).unwrap();
    assert_eq!(saved.display.unwrap().id, "a");
    assert_eq!(saved.area, None);
}

/// Reads the real monitor names of the machine that runs the test, only to
/// see that the calls hold up; a machine without a monitor gives none.
#[test]
fn monitor_names_can_be_read() {
    for (device, name) in monitor_names() {
        assert!(!device.is_empty() && !name.is_empty());
    }
}

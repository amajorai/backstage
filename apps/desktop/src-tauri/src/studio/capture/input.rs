//! The capture arguments of ffmpeg on each system.

use super::*;

/// One way to capture the target. Every string in it is built here from
/// numbers and fixed words; nothing comes from the webview as text.
#[derive(Clone, Debug)]
pub(crate) struct InputPlan {
    /// "ddagrab", "gdigrab", "screencapturekit", "avfoundation" or "x11grab".
    pub label: &'static str,
    /// Frame rate of the recording made with this plan. It can be lower than
    /// the rate that was asked for (gdigrab is capped).
    pub fps: u32,
    /// Input options and the `-i` argument.
    pub input_args: Vec<String>,
    /// Filters that must run before the color conversion (a crop).
    pub pre_filter: Option<String>,
    /// Set when Backstage captures the screen itself and writes the pictures
    /// to ffmpeg's stdin.
    #[cfg(target_os = "macos")]
    pub screen: Option<screen_stream::ScreenRequest>,
}

pub(super) fn strings(items: &[&str]) -> Vec<String> {
    items.iter().map(|item| item.to_string()).collect()
}

/// The ways to capture the target, best first. The recorder tries them in
/// order and keeps the first that delivers a frame.
#[cfg(target_os = "windows")]
pub(crate) fn input_plans(target: &ResolvedTarget, fps: u32, draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    let rect = &target.info.rect;
    let mouse = if draw_mouse { 1 } else { 0 };
    let mut plans: Vec<InputPlan> = Vec::new();

    // ddagrab captures one output of the default adapter, addressed by its
    // DXGI index. The index is found by matching desktop rectangles, so a
    // second identical monitor is never recorded by mistake.
    let outputs = win::default_adapter_outputs();
    let left = rect.x as i64;
    let top = rect.y as i64;
    let right = left + rect.width as i64;
    let bottom = top + rect.height as i64;
    let containing = outputs.iter().find(|output| {
        !output.rotated
            && left >= output.rect.left as i64
            && top >= output.rect.top as i64
            && right <= output.rect.right as i64
            && bottom <= output.rect.bottom as i64
    });
    // (output index, offset inside the output, true when the whole output is captured)
    let dda: Option<(u32, i64, i64, bool)> = match containing {
        Some(output) => {
            let whole = left == output.rect.left as i64
                && top == output.rect.top as i64
                && right == output.rect.right as i64
                && bottom == output.rect.bottom as i64;
            Some((
                output.index,
                left - output.rect.left as i64,
                top - output.rect.top as i64,
                whole,
            ))
        }
        // No DXGI answer at all: with a single display, output 0 is that display.
        None if outputs.is_empty() && target.display_count == 1 && target.full_display => {
            Some((0, 0, 0, true))
        }
        None => None,
    };
    let display_allowed = target.display.is_primary || DDAGRAB_ON_SECONDARY_DISPLAYS;
    if let Some((index, offset_x, offset_y, whole)) = dda {
        if display_allowed && (whole || DDAGRAB_FOR_REGIONS) {
            // ddagrab only emits a frame when the screen changes (ffmpeg
            // 6.1.1 has no dup_frames option). The recorder's
            // `-fps_mode cfr -r <fps>` on the output makes the file constant
            // frame rate by repeating the last frame.
            let mut graph = format!("ddagrab=output_idx={index}:draw_mouse={mouse}:framerate={fps}");
            if !whole {
                graph.push_str(&format!(
                    ":video_size={}x{}:offset_x={}:offset_y={}",
                    rect.width, rect.height, offset_x, offset_y
                ));
            }
            // ddagrab gives GPU frames; bring them to system memory so every
            // encoder (hardware or libx264) takes them the same way.
            graph.push_str(",hwdownload,format=bgra");
            plans.push(InputPlan {
                label: "ddagrab",
                fps,
                input_args: vec!["-f".to_string(), "lavfi".to_string(), "-i".to_string(), graph],
                pre_filter: None,
            });
        }
    }

    // gdigrab takes virtual-desktop coordinates (negative left of or above the primary display).
    let gdi_fps = fps.min(GDIGRAB_MAX_FPS);
    plans.push(InputPlan {
        label: "gdigrab",
        fps: gdi_fps,
        input_args: vec![
            "-f".to_string(),
            "gdigrab".to_string(),
            "-framerate".to_string(),
            gdi_fps.to_string(),
            "-draw_mouse".to_string(),
            mouse.to_string(),
            "-offset_x".to_string(),
            rect.x.to_string(),
            "-offset_y".to_string(),
            rect.y.to_string(),
            "-video_size".to_string(),
            format!("{}x{}", rect.width, rect.height),
            "-i".to_string(),
            "desktop".to_string(),
        ],
        pre_filter: None,
    });
    Ok(plans)
}

/// The crop of an area that starts at `at` inside a display of `display`
/// pixels, as parts of the input size, so it is right whether avfoundation
/// delivers pixels or points. ffmpeg multiplies whole numbers and divides
/// once: a part written as a decimal is a little too small, and `floor` then
/// loses two rows or columns (400 of 768 became 398).
#[cfg(any(target_os = "macos", test))]
pub(super) fn area_crop(area: &RectPx, at: (i32, i32), display: (u32, u32)) -> String {
    let (display_w, display_h) = (display.0.max(1), display.1.max(1));
    format!(
        "crop=floor(iw*{}/{display_w}/2)*2:floor(ih*{}/{display_h}/2)*2:floor(iw*{}/{display_w}):floor(ih*{}/{display_h})",
        area.width, area.height, at.0, at.1,
    )
}

#[cfg(target_os = "macos")]
pub(crate) fn input_plans(target: &ResolvedTarget, fps: u32, draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    // avfoundation names screens "Capture screen N", N being the index in
    // the active display list.
    let screen = mac::screen_for(&target.display);
    let index = screen
        .map(|(index, _)| index)
        .or(if target.display.is_primary { Some(0) } else { None })
        .ok_or_else(|| StudioError::new("That display was not found among the active screens."))?;
    let mut plans = Vec::new();
    // ScreenCaptureKit first: only it can leave the toolbar out.
    if let Some((_, display_id)) = screen.filter(|_| screen_stream::available()) {
        let rect = &target.info.rect;
        let points = |pixels: f64| pixels / if target.display.scale_factor > 0.0 { target.display.scale_factor } else { 1.0 };
        let screen = screen_stream::ScreenRequest {
            display_id,
            area: (
                points(target.local_x.into()),
                points(target.local_y.into()),
                points(rect.width.into()),
                points(rect.height.into()),
            ),
            width: rect.width,
            height: rect.height,
            fps,
            draw_mouse,
        };
        plans.push(InputPlan {
            label: "screencapturekit",
            fps,
            input_args: screen_stream::input_args(&screen),
            pre_filter: Some(screen_stream::TAGS.to_string()),
            screen: Some(screen),
        });
    }
    let pre_filter = if target.full_display {
        "crop=floor(iw/2)*2:floor(ih/2)*2:0:0".to_string()
    } else {
        area_crop(&target.info.rect, (target.local_x, target.local_y), (target.display.width, target.display.height))
    };
    plans.push(InputPlan {
        label: "avfoundation",
        fps,
        input_args: vec![
            "-f".to_string(),
            "avfoundation".to_string(),
            "-capture_cursor".to_string(),
            if draw_mouse { "1" } else { "0" }.to_string(),
            "-capture_mouse_clicks".to_string(),
            "0".to_string(),
            "-framerate".to_string(),
            fps.to_string(),
            "-i".to_string(),
            format!("Capture screen {index}:none"),
        ],
        pre_filter: Some(pre_filter),
        screen: None,
    });
    Ok(plans)
}

#[cfg(target_os = "linux")]
pub(crate) fn input_plans(target: &ResolvedTarget, fps: u32, draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    let display = x11_display()
        .ok_or_else(|| StudioError::new("No X11 display was found, so the screen cannot be recorded."))?;
    let rect = &target.info.rect;
    Ok(vec![InputPlan {
        label: "x11grab",
        fps,
        input_args: vec![
            "-f".to_string(),
            "x11grab".to_string(),
            "-framerate".to_string(),
            fps.to_string(),
            "-draw_mouse".to_string(),
            if draw_mouse { "1" } else { "0" }.to_string(),
            "-video_size".to_string(),
            format!("{}x{}", rect.width, rect.height),
            "-i".to_string(),
            format!("{}+{},{}", display, rect.x.max(0), rect.y.max(0)),
        ],
        pre_filter: None,
    }])
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
pub(crate) fn input_plans(_target: &ResolvedTarget, _fps: u32, _draw_mouse: bool) -> StudioResult<Vec<InputPlan>> {
    Err(StudioError::new("Screen recording is not available on this system."))
}

/// The `-vf` chain of a recording: the plan's crop, then RGB to BT.709
/// limited-range YUV in the pixel format the encoder takes. Without the
/// explicit matrix swscale converts with BT.601 and players that assume
/// BT.709 for HD video show shifted colors.
pub(crate) fn record_filter(plan: &InputPlan, encoder: Encoder) -> String {
    let convert = format!(
        "scale=out_color_matrix=bt709:out_range=tv,format={}",
        encoder.pixel_format()
    );
    match &plan.pre_filter {
        Some(pre) => format!("{pre},{convert}"),
        None => convert,
    }
}

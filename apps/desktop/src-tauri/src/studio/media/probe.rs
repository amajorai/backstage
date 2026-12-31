//! What is in a media file: `ffprobe` when it is installed, else the banner of `ffmpeg`.

use super::*;

// ---------------------------------------------------------------------------
// Probe
// ---------------------------------------------------------------------------

/// `"30000/1001"` gives 29.97. `"0/0"` and anything else gives None.
pub(super) fn parse_rational(text: &str) -> Option<f64> {
    let (num, den) = match text.split_once('/') {
        Some((num, den)) => (
            num.trim().parse::<f64>().ok()?,
            den.trim().parse::<f64>().ok()?,
        ),
        None => (text.trim().parse::<f64>().ok()?, 1.0),
    };
    if !(num.is_finite() && den.is_finite()) || num <= 0.0 || den <= 0.0 {
        return None;
    }
    Some(num / den)
}

/// The shape of one pixel, width over height: `"4:3"` gives 1.333. An unknown
/// shape (`"0:1"`, `"N/A"`) gives None.
pub(super) fn parse_pixel_shape(text: &str) -> Option<f64> {
    parse_rational(&text.replacen(':', "/", 1))
}

/// The size a stored picture is shown at. Pixels that are not square make it
/// wider or taller, never smaller, as video players do. The filter in
/// `video_transcode_command` follows the same rule.
pub(super) fn display_size(width: u32, height: u32, pixel_shape: Option<f64>) -> (u32, u32) {
    let shape = pixel_shape.unwrap_or(1.0);
    let grown = |side: u32, by: f64| (f64::from(side) * by.max(1.0)).round() as u32;
    (grown(width, shape), grown(height, 1.0 / shape))
}

/// A JSON value that ffprobe writes as a string (`"12.345"`) or as a number.
pub(super) fn json_number(value: &serde_json::Value) -> Option<f64> {
    if let Some(number) = value.as_f64() {
        return Some(number);
    }
    value
        .as_str()
        .and_then(|text| text.trim().parse::<f64>().ok())
}

/// True when the stream is shown turned by 90 or 270 degrees.
pub(super) fn is_quarter_turned(stream: &serde_json::Value) -> bool {
    let mut rotation: Option<f64> = json_number(&stream["tags"]["rotate"]);
    if let Some(list) = stream["side_data_list"].as_array() {
        for item in list {
            if let Some(value) = json_number(&item["rotation"]) {
                rotation = Some(value);
            }
        }
    }
    match rotation {
        Some(value) if value.is_finite() => {
            let turned = (value.abs().round() as i64) % 180;
            turned == 90
        }
        _ => false,
    }
}

pub(super) fn parse_ffprobe_json(json: &serde_json::Value) -> MediaProbe {
    let mut probe = MediaProbe::default();
    let mut duration_s =
        json_number(&json["format"]["duration"]).filter(|v| v.is_finite() && *v > 0.0);
    if let Some(streams) = json["streams"].as_array() {
        for stream in streams {
            match stream["codec_type"].as_str() {
                Some("video") => {
                    // Cover art of an audio file is a video stream of one picture.
                    let is_cover = stream["disposition"]["attached_pic"].as_i64() == Some(1);
                    if is_cover || probe.has_video {
                        continue;
                    }
                    probe.has_video = true;
                    let width = stream["width"].as_u64().and_then(|v| u32::try_from(v).ok());
                    let height = stream["height"]
                        .as_u64()
                        .and_then(|v| u32::try_from(v).ok());
                    let pixel_shape = stream["sample_aspect_ratio"]
                        .as_str()
                        .and_then(parse_pixel_shape);
                    let (width, height) = match (width, height) {
                        (Some(width), Some(height)) => {
                            let (width, height) = display_size(width, height, pixel_shape);
                            (Some(width), Some(height))
                        }
                        sizes => sizes,
                    };
                    if is_quarter_turned(stream) {
                        probe.width = height;
                        probe.height = width;
                    } else {
                        probe.width = width;
                        probe.height = height;
                    }
                    probe.fps = stream["avg_frame_rate"]
                        .as_str()
                        .and_then(parse_rational)
                        .or_else(|| stream["r_frame_rate"].as_str().and_then(parse_rational))
                        .filter(|fps| *fps <= 1000.0);
                    if duration_s.is_none() {
                        duration_s =
                            json_number(&stream["duration"]).filter(|v| v.is_finite() && *v > 0.0);
                    }
                }
                Some("audio") => {
                    probe.has_audio = true;
                    if duration_s.is_none() {
                        duration_s =
                            json_number(&stream["duration"]).filter(|v| v.is_finite() && *v > 0.0);
                    }
                }
                _ => {}
            }
        }
    }
    probe.duration_ms = (duration_s.unwrap_or(0.0) * 1000.0).round();
    probe
}

pub(super) async fn probe_with_ffprobe(ffprobe: &Path, path: &Path) -> StudioResult<MediaProbe> {
    let mut cmd = ffprobe_command(ffprobe);
    cmd.args([
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        "-i",
    ]);
    cmd.arg(path);
    let done = ffmpeg::run_to_end(cmd, PROBE_TIMEOUT).await?;
    if !done.success {
        return Err(StudioError::new(format!(
            "The file could not be read as audio or video.\n{}",
            last_lines(&done.stderr, 4)
        )));
    }
    let json: serde_json::Value = serde_json::from_slice(&done.stdout).map_err(|e| {
        StudioError::new(format!("ffprobe gave an answer that cannot be read: {e}"))
    })?;
    Ok(parse_ffprobe_json(&json))
}

/// `00:01:02.50` gives 62500. `N/A` gives None.
pub(super) fn parse_clock_ms(text: &str) -> Option<f64> {
    let mut parts = text.trim().split(':');
    let hours = parts.next()?.trim().parse::<f64>().ok()?;
    let minutes = parts.next()?.trim().parse::<f64>().ok()?;
    let seconds = parts.next()?.trim().parse::<f64>().ok()?;
    let total = (hours * 3600.0 + minutes * 60.0 + seconds) * 1000.0;
    if total.is_finite() && total >= 0.0 {
        Some(total.round())
    } else {
        None
    }
}

/// The first `<width>x<height>` of a `Stream ... Video:` line.
pub(super) fn find_frame_size(line: &str) -> Option<(u32, u32)> {
    for token in line.split(|c: char| c == ',' || c.is_whitespace()) {
        let Some((left, right)) = token.split_once('x') else {
            continue;
        };
        let all_digits = |text: &str| {
            !text.is_empty() && text.len() <= 5 && text.chars().all(|c| c.is_ascii_digit())
        };
        if !all_digits(left) || !all_digits(right) {
            continue;
        }
        let (Ok(width), Ok(height)) = (left.parse::<u32>(), right.parse::<u32>()) else {
            continue;
        };
        if width >= 16 && height >= 16 {
            return Some((width, height));
        }
    }
    None
}

/// The pixel shape of a `Stream ... Video:` line: `[SAR 4:3 DAR 16:9]`. When
/// the file says something else than the codec, both are there and the
/// file's comes last; that one counts.
pub(super) fn find_pixel_shape(line: &str) -> Option<f64> {
    let (_, rest) = line.rsplit_once("SAR ")?;
    parse_pixel_shape(rest.split_whitespace().next()?)
}

/// The number in front of ` fps` of a `Stream ... Video:` line.
pub(super) fn find_frame_rate(line: &str) -> Option<f64> {
    for part in line.split(',') {
        if let Some(number) = part.trim().strip_suffix(" fps") {
            if let Ok(fps) = number.trim().parse::<f64>() {
                if fps.is_finite() && fps > 0.0 && fps <= 1000.0 {
                    return Some(fps);
                }
            }
        }
    }
    None
}

/// Reads the input description that `ffmpeg -i <file>` prints to stderr.
pub(super) fn parse_ffmpeg_banner(text: &str) -> Option<MediaProbe> {
    let mut probe = MediaProbe::default();
    let mut saw_input = false;
    for raw in text.lines() {
        let line = raw.trim();
        if line.starts_with("Input #") {
            saw_input = true;
            continue;
        }
        if !saw_input {
            continue;
        }
        if let Some(rest) = line.strip_prefix("Duration:") {
            let value = rest.split(',').next().unwrap_or("");
            if let Some(ms) = parse_clock_ms(value) {
                probe.duration_ms = ms;
            }
            continue;
        }
        if !line.starts_with("Stream #") {
            continue;
        }
        if line.contains(" Video:") {
            if line.contains("(attached pic)") || probe.has_video {
                continue;
            }
            probe.has_video = true;
            if let Some((width, height)) = find_frame_size(line) {
                let (width, height) = display_size(width, height, find_pixel_shape(line));
                probe.width = Some(width);
                probe.height = Some(height);
            }
            probe.fps = find_frame_rate(line);
        } else if line.contains(" Audio:") {
            probe.has_audio = true;
        }
    }
    if saw_input {
        Some(probe)
    } else {
        None
    }
}

pub(super) async fn probe_with_ffmpeg(ffmpeg_path: &Path, path: &Path) -> StudioResult<MediaProbe> {
    let mut cmd = ffmpeg_command(ffmpeg_path, StdinMode::Closed);
    cmd.arg("-i");
    cmd.arg(path);
    // With no output file ffmpeg prints the input description and ends with
    // an error code. That is expected; only the text matters.
    let done = ffmpeg::run_to_end(cmd, PROBE_TIMEOUT).await?;
    parse_ffmpeg_banner(&done.stderr).ok_or_else(|| {
        StudioError::new(format!(
            "The file could not be read as audio or video.\n{}",
            last_lines(&done.stderr, 4)
        ))
    })
}

/// Size, frame rate, length and stream kinds of a media file. `path` must be
/// absolute.
pub(crate) async fn probe_file(binary: &ReadyBinary, path: &Path) -> StudioResult<MediaProbe> {
    if let Some(ffprobe) = binary.ffprobe.as_ref() {
        if let Ok(probe) = probe_with_ffprobe(ffprobe, path).await {
            return Ok(probe);
        }
    }
    probe_with_ffmpeg(&binary.path, path).await
}

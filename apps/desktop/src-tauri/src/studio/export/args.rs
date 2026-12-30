//! The ffmpeg commands of an export.

use super::*;

pub(super) fn push_all(args: &mut Vec<String>, items: &[&str]) {
    args.extend(items.iter().map(|item| item.to_string()));
}

/// Options that tell ffmpeg what the incoming video is. They go right in
/// front of the `-i` of the video.
pub(super) fn video_input_args(input: ExportVideoInput, fps: u32) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    match input {
        // A bare H.264 stream carries no times. `-framerate` tells the reader
        // the rate, but with `-c:v copy` ffmpeg stops advancing the times
        // after the frames it probed, and every later frame lands on one
        // instant (150 frames in 1.67 s instead of 5 s). `-r` in front of
        // the input stamps each frame by its count, so frame n is at n / fps.
        ExportVideoInput::H264 => {
            push_all(&mut args, &["-fflags", "+genpts", "-r"]);
            args.push(fps.to_string());
            push_all(&mut args, &["-f", "h264", "-framerate"]);
        }
        ExportVideoInput::Mjpeg => push_all(&mut args, &["-f", "image2pipe", "-c:v", "mjpeg", "-framerate"]),
    }
    args.push(fps.to_string());
    args
}

/// JPEG frames are full-range BT.601. Video players expect limited-range
/// BT.709 for HD, so the frames are converted with the matrices named.
pub(super) fn jpeg_to_video_filter(width: u32, height: u32) -> String {
    format!(
        "scale={}:{}:in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p",
        width & !1,
        height & !1
    )
}

/// The video codec options of an MP4 or WebM export.
pub(super) fn video_output_args(plan: &Plan) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    let bitrate = plan.video_bitrate;
    let keyframe_every = (plan.fps * 2).to_string();
    if plan.video_input == ExportVideoInput::Mjpeg {
        args.push("-vf".to_string());
        args.push(jpeg_to_video_filter(plan.width, plan.height));
    }
    match (plan.format, plan.video_input) {
        // The webview's H.264 goes into the MP4 as it is.
        (ExportFormat::Mp4, ExportVideoInput::H264) => push_all(&mut args, &["-c:v", "copy"]),
        (ExportFormat::Mp4, ExportVideoInput::Mjpeg) => {
            push_all(&mut args, &["-c:v", "libx264", "-preset", "veryfast", "-b:v"]);
            args.push(bitrate.to_string());
            args.push("-maxrate".to_string());
            args.push((bitrate + bitrate / 2).to_string());
            args.push("-bufsize".to_string());
            args.push((bitrate * 2).to_string());
            args.push("-g".to_string());
            args.push(keyframe_every);
            push_all(
                &mut args,
                &[
                    "-pix_fmt",
                    "yuv420p",
                    "-colorspace",
                    "bt709",
                    "-color_primaries",
                    "bt709",
                    "-color_trc",
                    "bt709",
                    "-color_range",
                    "tv",
                ],
            );
        }
        (ExportFormat::Webm, _) => {
            push_all(&mut args, &["-c:v", "libvpx-vp9", "-b:v"]);
            args.push(bitrate.to_string());
            push_all(&mut args, &["-deadline", "good", "-cpu-used", "5", "-row-mt", "1", "-g"]);
            args.push(keyframe_every);
            push_all(&mut args, &["-pix_fmt", "yuv420p"]);
        }
        // A GIF is made by `palette_command` and `gif_command`.
        (ExportFormat::Gif, _) => {}
    }
    args
}

/// The option that makes ffmpeg read the filter graph from a file. ffmpeg 7
/// introduced `-/filter_complex <file>` and later dropped the older
/// `-filter_complex_script`. A build without a readable version number is a
/// development build, which is newer than 7.
pub(super) fn graph_file_flag(version: &str) -> &'static str {
    match ffmpeg::parse_major_minor(version) {
        Some((major, _)) if major < 7 => "-filter_complex_script",
        _ => "-/filter_complex",
    }
}

/// Hands the filter graph to ffmpeg: on the command line, or in the file
/// `script` when it is too long for that. True when the file was written.
pub(super) fn push_graph(cmd: &mut Command, binary: &ReadyBinary, graph: &str, script: &Path) -> StudioResult<bool> {
    if graph.len() <= INLINE_GRAPH_LIMIT {
        cmd.arg("-filter_complex");
        cmd.arg(graph);
        return Ok(false);
    }
    std::fs::write(script, graph.as_bytes())
        .map_err(|e| StudioError::new(format!("Cannot prepare the export: {e}")))?;
    cmd.arg(graph_file_flag(&binary.version));
    cmd.arg(script);
    Ok(true)
}

/// The ffmpeg of an MP4 or WebM export: video on stdin, sound from the
/// files of the edit list or from the work file that already holds the whole
/// sound, the result in the partial file. `script` is the work file the filter
/// graph is written to when it is too long for the command line; it is
/// returned so the job can delete it.
pub(super) fn pipe_command(binary: &ReadyBinary, plan: &Plan, script: &Path) -> StudioResult<(Command, Option<PathBuf>)> {
    let mut script_used: Option<PathBuf> = None;
    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Data);
    cmd.args([
        "-loglevel",
        "error",
        "-nostats",
        "-progress",
        "pipe:1",
        "-stats_period",
        "0.5",
    ]);
    cmd.args(video_input_args(plan.video_input, plan.fps));
    cmd.args(["-i", "pipe:0"]);
    for input in &plan.audio_inputs {
        // An absolute path, so it can never be read as an option.
        cmd.arg("-i");
        cmd.arg(input);
    }
    if let Some(mixed) = plan.mixed_sound.as_ref() {
        cmd.args(["-f", "f32le", "-ar"]);
        cmd.arg(MIX_SAMPLE_RATE.to_string());
        cmd.args(["-ac", "2", "-i"]);
        cmd.arg(mixed);
    }
    if let Some(graph) = plan.audio_graph.as_ref() {
        if push_graph(&mut cmd, binary, graph, script)? {
            script_used = Some(script.to_path_buf());
        }
    }
    let has_sound = plan.audio_graph.is_some() || plan.mixed_sound.is_some();
    cmd.args(["-map", "0:v:0"]);
    if plan.mixed_sound.is_some() {
        cmd.args(["-map", "1:a:0"]);
    } else if has_sound {
        cmd.args(["-map", "[aout]"]);
    } else {
        cmd.arg("-an");
    }
    cmd.args(video_output_args(plan));
    match plan.format {
        ExportFormat::Webm => {
            if has_sound {
                cmd.args(["-c:a", "libopus", "-b:a", "160k"]);
            }
            cmd.args(["-f", "webm"]);
        }
        _ => {
            if has_sound {
                cmd.args(["-c:a", "aac", "-b:a", "192k"]);
            }
            cmd.args(["-movflags", "+faststart", "-f", "mp4"]);
        }
    }
    cmd.arg("-y");
    cmd.arg(&plan.part);
    Ok((cmd, script_used))
}

/// GIF pass 1: the best 256 colors for the whole video, as a small PNG.
pub(super) fn palette_command(plan: &GifPlan) -> Command {
    let mut cmd = ffmpeg_command(&plan.binary.path, StdinMode::Closed);
    cmd.args(["-loglevel", "error", "-nostats"]);
    cmd.args(video_input_args(plan.video_input, plan.fps));
    cmd.arg("-i");
    cmd.arg(&plan.source);
    cmd.arg("-vf");
    cmd.arg(format!(
        "scale={}:{}:flags=lanczos,palettegen=stats_mode=diff",
        plan.width, plan.height
    ));
    // `-update 1` writes one image under exactly the name given.
    cmd.args(["-frames:v", "1", "-update", "1", "-f", "image2", "-y"]);
    cmd.arg(&plan.palette);
    cmd
}

/// GIF pass 2: the frames drawn with that palette.
pub(super) fn gif_command(plan: &GifPlan, part: &Path) -> Command {
    let mut cmd = ffmpeg_command(&plan.binary.path, StdinMode::Closed);
    cmd.args([
        "-loglevel",
        "error",
        "-nostats",
        "-progress",
        "pipe:1",
        "-stats_period",
        "0.5",
    ]);
    cmd.args(video_input_args(plan.video_input, plan.fps));
    cmd.arg("-i");
    cmd.arg(&plan.source);
    // With `pattern_type none` the name is taken as it is, never as a pattern.
    cmd.args(["-f", "image2", "-pattern_type", "none", "-i"]);
    cmd.arg(&plan.palette);
    cmd.arg("-filter_complex");
    cmd.arg(format!(
        "[0:v]scale={}:{}:flags=lanczos[frames];[frames][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle",
        plan.width, plan.height
    ));
    cmd.args(["-loop", "0", "-f", "gif", "-y"]);
    cmd.arg(part);
    cmd
}

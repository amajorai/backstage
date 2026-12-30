//! Unit tests of the pure parts of the export: number checks, the audio
//! filter graph, the atempo chain and the ffmpeg arguments. Nothing here
//! starts ffmpeg; commands are only built and their arguments read back.

use super::*;

fn args_of(cmd: &Command) -> Vec<String> {
    cmd.as_std()
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

fn plan(format: ExportFormat, video_input: ExportVideoInput) -> Plan {
    Plan {
        format,
        video_input,
        width: 1920,
        height: 1080,
        fps: 30,
        video_bitrate: 10_000_000,
        output: PathBuf::from("/out/demo.mp4"),
        part: PathBuf::from("/out/demo.mp4.part"),
        audio_inputs: Vec::new(),
        audio_graph: None,
        long_sound: None,
        mixed_sound: None,
    }
}

fn binary(version: &str) -> ReadyBinary {
    ReadyBinary {
        path: PathBuf::from("/opt/ffmpeg/ffmpeg"),
        version: version.to_string(),
        source: ffmpeg::BinarySource::Managed,
        ffprobe: None,
    }
}

fn piece(input: usize, start_s: f64, end_s: f64, delay_samples: u64, speed: f64, gain: f64) -> AudioPiece {
    AudioPiece {
        input,
        start_s,
        end_s,
        delay_samples,
        speed,
        gain,
        fade_in_s: 0.0,
        fade_out_s: 0.0,
    }
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

#[test]
fn whole_number_accepts_whole_values_inside_the_range() {
    assert_eq!(whole_number(1920.0, 16, MAX_SIDE, "width").unwrap(), 1920);
    assert_eq!(whole_number(16.0, 16, MAX_SIDE, "width").unwrap(), 16);
    assert_eq!(whole_number(8192.0, 16, MAX_SIDE, "width").unwrap(), 8192);
    // Float noise from the webview is tolerated.
    assert_eq!(whole_number(59.999_999_9, 1, 120, "frame rate").unwrap(), 60);
}

#[test]
fn whole_number_refuses_fractions_out_of_range_and_non_finite_values() {
    for value in [15.0, 8193.0, 1919.5, -16.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert!(whole_number(value, 16, MAX_SIDE, "width").is_err(), "accepted {value}");
    }
    let error = whole_number(f64::NAN, 1, 120, "frame rate").unwrap_err();
    assert_eq!(error.0, "The export frame rate is not valid.");
}

#[test]
fn export_format_extensions() {
    assert_eq!(ExportFormat::Mp4.extension(), "mp4");
    assert_eq!(ExportFormat::Webm.extension(), "webm");
    assert_eq!(ExportFormat::Gif.extension(), "gif");
}

#[test]
fn stages_that_end_a_job() {
    assert!(!Stage::Encoding.is_terminal());
    assert!(!Stage::Finishing.is_terminal());
    assert!(Stage::Done.is_terminal());
    assert!(Stage::Failed.is_terminal());
    assert!(Stage::Cancelled.is_terminal());
    assert_eq!(Stage::Cancelled.as_str(), "cancelled");
    assert_eq!(Stage::Encoding.as_str(), "encoding");
}

#[test]
fn export_options_deserialize_from_the_webview_shape() {
    let json = serde_json::json!({
        "outputPath": "C:/out/demo.mp4",
        "format": "mp4",
        "width": 1920,
        "height": 1080,
        "fps": 60,
        "durationMs": 1250.5,
        "videoInput": "mjpeg",
        "videoBitrate": 12000000,
        "audio": [{
            "path": "/rec/p/mic.m4a",
            "mediaStartMs": 0,
            "mediaEndMs": 1000,
            "outputStartMs": 0,
            "speed": 1,
            "gain": 1
        }]
    });
    let options: ExportOptions = serde_json::from_value(json).unwrap();
    assert_eq!(options.format, ExportFormat::Mp4);
    assert_eq!(options.video_input, ExportVideoInput::Mjpeg);
    assert_eq!(options.audio.len(), 1);
    assert_eq!(options.audio[0].media_end_ms, 1000.0);
    // Fades may be left out: none.
    assert_eq!(options.audio[0].fade_in_ms, 0.0);
    assert_eq!(options.audio[0].fade_out_ms, 0.0);

    // `audio` may be left out.
    let bare = serde_json::json!({
        "outputPath": "C:/out/demo.gif",
        "format": "gif",
        "width": 640,
        "height": 360,
        "fps": 30,
        "durationMs": 1000,
        "videoInput": "h264",
        "videoBitrate": 1000000
    });
    let options: ExportOptions = serde_json::from_value(bare).unwrap();
    assert!(options.audio.is_empty());

    // An unknown format is refused, not mapped to a default.
    let wrong = serde_json::json!({
        "outputPath": "C:/out/demo.avi",
        "format": "avi",
        "width": 640,
        "height": 360,
        "fps": 30,
        "durationMs": 1000,
        "videoInput": "h264",
        "videoBitrate": 1000000
    });
    assert!(serde_json::from_value::<ExportOptions>(wrong).is_err());
}

// ---------------------------------------------------------------------------
// atempo
// ---------------------------------------------------------------------------

#[test]
fn atempo_chain_is_empty_at_normal_speed() {
    assert!(atempo_chain(1.0).is_empty());
}

#[test]
fn atempo_chain_multiplies_to_the_speed_with_each_factor_in_range() {
    for speed in [MIN_SPEED, 0.25, 0.3, 0.5, 0.75, 1.5, 2.0, 3.0, 4.0, 7.5, 8.0, MAX_SPEED] {
        let chain = atempo_chain(speed);
        assert!(!chain.is_empty(), "no factor for {speed}");
        let product: f64 = chain.iter().product();
        assert!((product - speed).abs() < 1e-9, "{speed}: {chain:?}");
        for factor in &chain {
            assert!((0.5..=2.0).contains(factor), "{speed}: {chain:?}");
        }
    }
}

#[test]
fn atempo_chain_uses_as_few_factors_as_possible() {
    assert_eq!(atempo_chain(2.0), vec![2.0]);
    assert_eq!(atempo_chain(4.0), vec![2.0, 2.0]);
    assert_eq!(atempo_chain(0.5), vec![0.5]);
    assert_eq!(atempo_chain(16.0), vec![2.0, 2.0, 2.0, 2.0]);
}

// ---------------------------------------------------------------------------
// Audio graph
// ---------------------------------------------------------------------------

#[test]
fn one_piece_is_trimmed_padded_and_cut_to_the_export_length() {
    let graph = build_audio_graph(&[piece(0, 1.0, 2.5, 0, 1.0, 1.0)], 1, 10.0);
    assert_eq!(
        graph,
        "[1:a:0]atrim=start=1.000000:end=2.500000,asetpts=PTS-STARTPTS,\
         aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a0];\
         [a0]apad=whole_dur=10.000000,atrim=end=10.000000[aout]"
    );
}

#[test]
fn pieces_of_one_file_split_it_once_and_are_mixed_without_normalizing() {
    let pieces = [
        piece(0, 0.0, 1.0, 0, 1.0, 1.0),
        piece(0, 3.0, 4.0, 48_000, 2.0, 0.5),
    ];
    let graph = build_audio_graph(&pieces, 1, 1.5);
    assert!(graph.starts_with("[1:a:0]asplit=2[s0_0][s0_1];[s0_0]atrim=start=0.000000"), "{graph}");
    assert!(graph.contains("[s0_1]atrim=start=3.000000:end=4.000000"), "{graph}");
    assert!(graph.contains(",atempo=2.000000,volume=0.5000,adelay=48000S:all=1[a1];"), "{graph}");
    assert!(
        graph.ends_with(
            "[a0][a1]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,\
             apad=whole_dur=1.500000,atrim=end=1.500000[aout]"
        ),
        "{graph}"
    );
    // The first piece has no speed, volume or delay filter.
    let first = graph.split("[a0];").next().unwrap();
    assert!(!first.contains("atempo"));
    assert!(!first.contains("volume"));
    assert!(!first.contains("adelay"));
}

#[test]
fn fades_follow_the_speed_and_sit_before_the_volume_and_the_delay() {
    // 2 s of media at 2x is 1 s of output: the fade out starts at 0.75 s.
    let mut faded = piece(0, 1.0, 3.0, 4800, 2.0, 0.5);
    faded.fade_in_s = 0.2;
    faded.fade_out_s = 0.25;
    let graph = build_audio_graph(&[faded], 1, 2.0);
    assert!(
        graph.contains(
            ",atempo=2.000000,afade=t=in:st=0:d=0.200000,\
             afade=t=out:st=0.750000:d=0.250000,volume=0.5000,adelay=4800S:all=1[a0];"
        ),
        "{graph}"
    );
    // A fade longer than the piece is cut to it.
    let mut long = piece(0, 0.0, 0.5, 0, 1.0, 1.0);
    long.fade_in_s = 2.0;
    long.fade_out_s = 2.0;
    let graph = build_audio_graph(&[long], 1, 1.0);
    assert!(
        graph.contains("afade=t=in:st=0:d=0.500000,afade=t=out:st=0.000000:d=0.500000[a0];"),
        "{graph}"
    );
}

#[test]
fn separate_files_are_separate_inputs_after_the_video() {
    let pieces = [piece(0, 0.0, 1.0, 0, 1.0, 1.0), piece(1, 0.0, 1.0, 0, 1.0, 1.0)];
    let graph = build_audio_graph(&pieces, 2, 1.0);
    assert!(!graph.contains("asplit"), "{graph}");
    // Input 0 is the video, so the files are inputs 1 and 2.
    assert!(graph.starts_with("[1:a:0]atrim"), "{graph}");
    assert!(graph.contains("[a0];[2:a:0]atrim"), "{graph}");
}

#[test]
fn the_graph_holds_only_numbers_and_fixed_words() {
    let pieces = [
        piece(0, 0.0, 1.0, 0, 0.25, 8.0),
        piece(1, 2.0, 3.0, 96_000, 16.0, 0.0001),
        piece(0, 5.0, 6.0, 1_728_000_000, 1.0, 1.0),
    ];
    let graph = build_audio_graph(&pieces, 2, MAX_MEDIA_MS / 1000.0);
    for c in graph.chars() {
        assert!(
            c.is_ascii_alphanumeric() || "[]:;,=._-".contains(c),
            "unexpected character {c:?} in {graph}"
        );
    }
}

// ---------------------------------------------------------------------------
// ffmpeg arguments
// ---------------------------------------------------------------------------

#[test]
fn video_input_args_describe_the_incoming_stream() {
    assert_eq!(
        video_input_args(ExportVideoInput::H264, 60),
        vec!["-fflags", "+genpts", "-r", "60", "-f", "h264", "-framerate", "60"]
    );
    assert_eq!(
        video_input_args(ExportVideoInput::Mjpeg, 30),
        vec!["-f", "image2pipe", "-c:v", "mjpeg", "-framerate", "30"]
    );
}

#[test]
fn jpeg_filter_converts_the_range_and_keeps_even_sizes() {
    assert_eq!(
        jpeg_to_video_filter(1281, 721),
        "scale=1280:720:in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p"
    );
}

#[test]
fn an_mp4_of_webcodecs_h264_copies_the_stream() {
    let args = video_output_args(&plan(ExportFormat::Mp4, ExportVideoInput::H264));
    assert_eq!(args, vec!["-c:v", "copy"]);
}

#[test]
fn an_mp4_of_jpeg_frames_is_encoded_with_the_bitrate_limits() {
    let args = video_output_args(&plan(ExportFormat::Mp4, ExportVideoInput::Mjpeg));
    assert_eq!(args[0], "-vf");
    assert!(args[1].starts_with("scale=1920:1080:"));
    let after = |flag: &str| {
        let index = args.iter().position(|arg| arg == flag).unwrap_or_else(|| panic!("no {flag} in {args:?}"));
        args[index + 1].clone()
    };
    assert_eq!(after("-c:v"), "libx264");
    assert_eq!(after("-b:v"), "10000000");
    assert_eq!(after("-maxrate"), "15000000");
    assert_eq!(after("-bufsize"), "20000000");
    // A keyframe every two seconds.
    assert_eq!(after("-g"), "60");
    assert_eq!(after("-color_range"), "tv");
}

#[test]
fn a_webm_is_vp9_and_a_gif_has_no_codec_options() {
    let webm = video_output_args(&plan(ExportFormat::Webm, ExportVideoInput::H264));
    assert!(webm.windows(2).any(|pair| pair == ["-c:v", "libvpx-vp9"]), "{webm:?}");
    assert!(!webm.iter().any(|arg| arg == "-vf"));
    let gif = video_output_args(&plan(ExportFormat::Gif, ExportVideoInput::H264));
    assert!(gif.is_empty(), "{gif:?}");
}

#[test]
fn graph_file_flag_follows_the_ffmpeg_version() {
    assert_eq!(graph_file_flag("6.1.1"), "-filter_complex_script");
    assert_eq!(graph_file_flag("n5.1.2"), "-filter_complex_script");
    assert_eq!(graph_file_flag("7.0"), "-/filter_complex");
    assert_eq!(graph_file_flag("7.1-essentials_build"), "-/filter_complex");
    // A development build is newer than 7.
    assert_eq!(graph_file_flag("N-112233-gabcdef"), "-/filter_complex");
}

#[test]
fn pipe_command_without_sound_reads_stdin_and_writes_the_partial_file() {
    let dir = tempfile::tempdir().unwrap();
    let script = dir.path().join("graph.txt");
    let (cmd, used) = pipe_command(&binary("6.1.1"), &plan(ExportFormat::Mp4, ExportVideoInput::H264), &script).unwrap();
    assert!(used.is_none());
    let args = args_of(&cmd);
    assert_eq!(args[0], "-hide_banner");
    assert!(args.windows(2).any(|pair| pair == ["-i", "pipe:0"]), "{args:?}");
    assert!(args.iter().any(|arg| arg == "-an"));
    assert!(!args.iter().any(|arg| arg == "-filter_complex"));
    assert!(args.windows(2).any(|pair| pair == ["-movflags", "+faststart"]));
    assert_eq!(args[args.len() - 2], "-y");
    assert_eq!(PathBuf::from(&args[args.len() - 1]), PathBuf::from("/out/demo.mp4.part"));
    assert!(!script.exists());
}

#[test]
fn pipe_command_maps_the_mixed_sound_and_passes_audio_files_as_inputs() {
    let dir = tempfile::tempdir().unwrap();
    let script = dir.path().join("graph.txt");
    let mut with_sound = plan(ExportFormat::Webm, ExportVideoInput::H264);
    with_sound.audio_inputs = vec![PathBuf::from("/rec/p/mic.m4a")];
    with_sound.audio_graph = Some(build_audio_graph(&[piece(0, 0.0, 1.0, 0, 1.0, 1.0)], 1, 1.0));
    let (cmd, used) = pipe_command(&binary("6.1.1"), &with_sound, &script).unwrap();
    assert!(used.is_none());
    let args = args_of(&cmd);
    let inputs: Vec<&String> = args
        .windows(2)
        .filter(|pair| pair[0] == "-i")
        .map(|pair| &pair[1])
        .collect();
    assert_eq!(inputs.len(), 2);
    assert_eq!(inputs[0], "pipe:0");
    assert_eq!(PathBuf::from(inputs[1]), PathBuf::from("/rec/p/mic.m4a"));
    assert!(args.windows(2).any(|pair| pair == ["-map", "[aout]"]));
    assert!(args.windows(2).any(|pair| pair == ["-c:a", "libopus"]));
    assert!(args.windows(2).any(|pair| pair == ["-f", "webm"]));
    assert!(!args.iter().any(|arg| arg == "-an"));
}

#[test]
fn a_long_graph_goes_through_a_file_with_the_flag_of_the_version() {
    let pieces: Vec<AudioPiece> = (0..80)
        .map(|index| piece(0, index as f64, index as f64 + 0.5, index as u64 * 48_000, 1.5, 0.8))
        .collect();
    let graph = build_audio_graph(&pieces, 1, 100.0);
    assert!(graph.len() > INLINE_GRAPH_LIMIT);
    for (version, flag) in [("6.1.1", "-filter_complex_script"), ("7.1", "-/filter_complex")] {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("graph.txt");
        let mut long = plan(ExportFormat::Mp4, ExportVideoInput::H264);
        long.audio_inputs = vec![PathBuf::from("/rec/p/mic.m4a")];
        long.audio_graph = Some(graph.clone());
        let (cmd, used) = pipe_command(&binary(version), &long, &script).unwrap();
        assert_eq!(used.as_deref(), Some(script.as_path()));
        assert_eq!(std::fs::read_to_string(&script).unwrap(), graph);
        let args = args_of(&cmd);
        let index = args.iter().position(|arg| arg == flag).unwrap_or_else(|| panic!("no {flag} in {args:?}"));
        assert_eq!(PathBuf::from(&args[index + 1]), script);
        assert!(!args.iter().any(|arg| arg == &graph));
    }
}

#[test]
fn gif_passes_read_the_work_file_and_never_take_the_palette_name_as_a_pattern() {
    let gif = GifPlan {
        binary: binary("6.1.1"),
        video_input: ExportVideoInput::Mjpeg,
        fps: 15,
        width: 640,
        height: 360,
        source: PathBuf::from("/work/frames.bin"),
        palette: PathBuf::from("/work/palette%d.png"),
    };
    let palette = args_of(&palette_command(&gif));
    assert!(palette.windows(2).any(|pair| pair == ["-update", "1"]), "{palette:?}");
    assert!(palette.iter().any(|arg| arg == "scale=640:360:flags=lanczos,palettegen=stats_mode=diff"));
    assert_eq!(PathBuf::from(palette.last().unwrap()), gif.palette);

    let part = PathBuf::from("/out/demo.gif.part");
    let second = args_of(&gif_command(&gif, &part));
    let index = second.iter().position(|arg| arg == "none").expect("pattern_type none");
    assert_eq!(second[index - 1], "-pattern_type");
    assert_eq!(second[index + 1], "-i");
    assert_eq!(PathBuf::from(&second[index + 2]), gif.palette);
    assert!(second.windows(2).any(|pair| pair == ["-loop", "0"]));
    assert_eq!(PathBuf::from(second.last().unwrap()), part);
}

#[test]
fn the_save_dialog_name_counts_with_and_without_the_added_extension() {
    assert_eq!(
        save_dialog_names("/home/a/Videos/clip.mp4", ExportFormat::Mp4),
        vec!["/home/a/Videos/clip.mp4", "/home/a/Videos/clip"]
    );
    assert_eq!(
        save_dialog_names(r"C:\Videos\clip.GIF", ExportFormat::Gif),
        vec![r"C:\Videos\clip.GIF", r"C:\Videos\clip"]
    );
    // Another format's extension is never cut off.
    assert_eq!(save_dialog_names("/home/a/clip.webm", ExportFormat::Mp4), vec!["/home/a/clip.webm"]);
    assert_eq!(save_dialog_names(".mp4", ExportFormat::Mp4), vec![".mp4"]);
}

#[test]
fn the_most_sound_files_an_export_takes_fit_a_windows_command_line() {
    // Each piece may come from a file of its own.
    let dir = tempfile::tempdir().unwrap();
    let mut many = plan(ExportFormat::Mp4, ExportVideoInput::Mjpeg);
    // 260 characters is the longest path that Windows takes by default.
    many.audio_inputs = (0..MAX_GROUP_PIECES)
        .map(|index| PathBuf::from(format!("/{index:0>259}")))
        .collect();
    assert!(many.audio_inputs.len() >= 64);
    many.audio_graph = Some("a".repeat(INLINE_GRAPH_LIMIT));
    let (cmd, used) = pipe_command(&binary("7.1"), &many, &dir.path().join("graph.txt")).unwrap();
    assert!(used.is_none());
    // Two quotes and a space around every argument.
    let length: usize = args_of(&cmd).iter().map(|arg| arg.len() + 3).sum();
    assert!(length < 32_000, "{length}");
}

#[test]
fn a_finished_video_is_kept_when_the_file_at_its_place_cannot_be_replaced() {
    let dir = tempfile::tempdir().unwrap();
    let output = dir.path().join("demo.mp4");
    let part = dir.path().join("demo.mp4.part");
    // A folder with something in it cannot be replaced on any system.
    std::fs::create_dir(&output).unwrap();
    std::fs::write(output.join("inside"), b"x").unwrap();
    for (name, video) in [("demo (2).mp4", "first"), ("demo (3).mp4", "second")] {
        std::fs::write(&part, video).unwrap();
        let message = put_in_place(&part, &output).unwrap_err();
        assert!(message.contains(name), "{message}");
        assert_eq!(std::fs::read_to_string(dir.path().join(name)).unwrap(), video);
        assert!(!part.exists());
    }
}

#[test]
fn a_finished_video_replaces_the_file_the_user_chose() {
    let dir = tempfile::tempdir().unwrap();
    let output = dir.path().join("demo.mp4");
    let part = dir.path().join("demo.mp4.part");
    std::fs::write(&output, b"old").unwrap();
    std::fs::write(&part, b"new").unwrap();
    put_in_place(&part, &output).unwrap();
    assert_eq!(std::fs::read(&output).unwrap(), b"new");
    assert!(!dir.path().join("demo (2).mp4").exists());
}

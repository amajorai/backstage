//! Tests of the sound of an export with many pieces. Nothing here starts
//! ffmpeg: the groups and commands are read back, and a stand-in writes what
//! the ffmpeg of a group would write.

use super::*;
use std::cell::Cell;

/// `count` clips of 600 ms, each cut from the next second of every file, as
/// "Cut silences" makes them for a talk with `files` sound tracks.
fn cut_talk(count: usize, files: usize) -> Vec<AudioPiece> {
    (0..count)
        .map(|index| {
            let clip = index / files;
            AudioPiece {
                input: index % files,
                start_s: clip as f64 + 0.25,
                end_s: clip as f64 + 0.85,
                delay_samples: clip as u64 * 28_800,
                speed: 1.0,
                gain: 0.8,
                fade_in_s: 0.0,
                fade_out_s: 0.0,
            }
        })
        .collect()
}

fn long_sound(pieces: Vec<AudioPiece>, samples: u64) -> LongSound {
    let inputs = pieces.iter().map(|piece| piece.input).max().unwrap_or(0) + 1;
    LongSound {
        // 260 characters is the longest path that Windows takes by default.
        inputs: (0..inputs).map(|index| PathBuf::from(format!("/{index:0>259}"))).collect(),
        pieces,
        samples,
    }
}

fn binary() -> ReadyBinary {
    ReadyBinary {
        path: PathBuf::from("/opt/ffmpeg/ffmpeg"),
        version: "6.1.1".to_string(),
        source: ffmpeg::BinarySource::Managed,
        ffprobe: None,
    }
}

fn args_of(cmd: &Command) -> Vec<String> {
    cmd.as_std()
        .get_args()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

fn write_samples(path: &Path, values: &[f32]) {
    let bytes: Vec<u8> = values.iter().flat_map(|value| value.to_le_bytes()).collect();
    std::fs::write(path, bytes).unwrap();
}

fn read_samples(path: &Path) -> Vec<f32> {
    std::fs::read(path)
        .unwrap()
        .chunks_exact(4)
        .map(|value| f32::from_le_bytes([value[0], value[1], value[2], value[3]]))
        .collect()
}

#[test]
fn a_long_talk_with_thousands_of_cuts_is_taken_and_mixed_in_groups() {
    for count in [514, 3000] {
        assert!(check_piece_count(count).is_ok(), "{count} pieces were refused");
        let inputs = vec![PathBuf::from("/rec/mic.m4a"), PathBuf::from("/rec/system.m4a")];
        let PlannedSound::Long(sound) = arrange_sound(inputs, cut_talk(count, 2), 1_800_000.0) else {
            panic!("{count} pieces in one graph");
        };
        assert_eq!(sound.samples, 86_400_000);
        let groups = sound_groups(&sound.pieces);
        assert_eq!(groups.iter().map(|group| group.pieces.len()).sum::<usize>(), count);
        for group in &groups {
            assert!(group.pieces.len() <= MAX_GROUP_PIECES);
            // Each group reads and writes its own half minute, not the video.
            for piece in &group.pieces {
                assert!(piece.end_s < 40.0, "{}", piece.end_s);
                assert!(piece.delay_samples < 40 * MIX_SAMPLE_RATE as u64);
            }
        }
    }
    assert!(check_piece_count(MAX_AUDIO_SEGMENTS + 1).is_err());
}

#[test]
fn a_short_cut_list_stays_in_the_graph_of_the_video() {
    let sound = arrange_sound(vec![PathBuf::from("/rec/mic.m4a")], cut_talk(MAX_GROUP_PIECES, 1), 60_000.0);
    assert!(matches!(sound, PlannedSound::Graph(ref inputs, _) if inputs.len() == 1));
}

#[test]
fn a_group_keeps_every_piece_on_its_sample() {
    let pieces = cut_talk(400, 2);
    let mut seen = 0;
    for group in sound_groups(&pieces) {
        for piece in &group.pieces {
            let (file, opened_at) = group.inputs[piece.input];
            let original = &pieces[seen];
            assert_eq!(file, original.input);
            assert_eq!(group.at + piece.delay_samples, original.delay_samples);
            assert!((piece.start_s + opened_at as f64 - original.start_s).abs() < 1e-9);
            assert!((piece.end_s + opened_at as f64 - original.end_s).abs() < 1e-9);
            // The decoder gets a second to settle, unless the file starts here.
            assert!(piece.start_s >= 1.0 || opened_at == 0);
            seen += 1;
        }
    }
    assert_eq!(seen, pieces.len());
}

#[test]
fn a_clip_that_was_split_and_not_cut_stays_one_piece() {
    let part = |start_s: f64, end_s: f64, delay_samples: u64| AudioPiece {
        input: 0,
        start_s,
        end_s,
        delay_samples,
        speed: 2.0,
        gain: 1.0,
        fade_in_s: 0.0,
        fade_out_s: 0.0,
    };
    let mut first = part(4.0, 6.0, 0);
    first.fade_in_s = 3.0;
    let mut second = part(6.0, 8.0, 48_000);
    second.fade_out_s = 0.5;
    let joined = sound_groups(&[second.clone(), first.clone()]);
    assert_eq!(joined.len(), 1);
    assert_eq!(joined[0].pieces.len(), 1);
    let whole = &joined[0].pieces[0];
    assert_eq!((whole.start_s, whole.end_s), (1.0, 5.0));
    // The fade was cut to the first piece, which played for one second.
    assert_eq!((whole.fade_in_s, whole.fade_out_s), (1.0, 0.5));

    // A cut in the file, a gap in the export, a fade or another volume at the
    // seam: two pieces.
    let mut faded = part(6.0, 8.0, 48_000);
    faded.fade_in_s = 0.1;
    let mut louder = part(6.0, 8.0, 48_000);
    louder.gain = 0.5;
    for other in [part(6.5, 8.0, 48_000), part(6.0, 8.0, 48_100), faded, louder] {
        assert_eq!(sound_groups(&[first.clone(), other])[0].pieces.len(), 2);
    }
}

#[test]
fn a_group_command_opens_the_files_late_and_fits_a_windows_command_line() {
    let dir = tempfile::tempdir().unwrap();
    let files = SoundFiles::new(dir.path(), "job");
    // The worst case: every piece comes from a file of its own.
    let sound = long_sound(cut_talk(200 * MAX_GROUP_PIECES, MAX_GROUP_PIECES), 10_000_000);
    let groups = sound_groups(&sound.pieces);
    let args = args_of(&group_command(&binary(), &sound, &groups[100], &files).unwrap());
    assert_eq!(args.iter().filter(|arg| *arg == "-i").count(), MAX_GROUP_PIECES);
    let first = args.iter().position(|arg| arg == "-ss").unwrap();
    assert_eq!(args[first + 1], "99");
    assert_eq!(args[first + 2], "-i");
    assert!(args.windows(2).any(|pair| pair == ["-map", "[aout]"]));
    assert_eq!(PathBuf::from(args.last().unwrap()), files.group);
    // Two quotes and a space around every argument.
    let length: usize = args.iter().map(|arg| arg.len() + 3).sum();
    assert!(length < 32_000, "{length}");

    // No video here, so the first file is input 0. The export's end cuts it.
    let graph = std::fs::read_to_string(&files.script).unwrap();
    assert!(graph.starts_with("[0:a:0]atrim=start=1.250000:end=1.850000,"), "{graph}");
    assert!(graph.ends_with(&format!(",atrim=end_sample={}[aout]", 10_000_000 - 100 * 28_800)), "{graph}");
}

#[test]
fn the_video_takes_the_mixed_sound_as_it_is() {
    let dir = tempfile::tempdir().unwrap();
    let plan = Plan {
        format: ExportFormat::Mp4,
        video_input: ExportVideoInput::H264,
        width: 1920,
        height: 1080,
        fps: 30,
        video_bitrate: 10_000_000,
        output: PathBuf::from("/out/demo.mp4"),
        part: PathBuf::from("/out/demo.mp4.part"),
        audio_inputs: Vec::new(),
        audio_graph: None,
        long_sound: None,
        mixed_sound: Some(PathBuf::from("/work/job-sound.f32")),
    };
    let (cmd, script) = pipe_command(&binary(), &plan, &dir.path().join("graph")).unwrap();
    assert!(script.is_none());
    let args = args_of(&cmd);
    let video = args.iter().position(|arg| arg == "pipe:0").unwrap();
    assert_eq!(args[video + 1..video + 8], ["-f", "f32le", "-ar", "48000", "-ac", "2", "-i"]);
    assert_eq!(PathBuf::from(&args[video + 8]), PathBuf::from("/work/job-sound.f32"));
    assert!(args.windows(2).any(|pair| pair == ["-map", "1:a:0"]));
    assert!(args.windows(2).any(|pair| pair == ["-c:a", "aac"]));
    assert!(!args.iter().any(|arg| arg == "-an" || arg == "-filter_complex"));
}

#[test]
fn sound_is_added_at_its_sample_and_ends_with_the_export() {
    let dir = tempfile::tempdir().unwrap();
    let (mix, group) = (dir.path().join("mix"), dir.path().join("group"));
    write_samples(&mix, &[0.5; 12]);
    write_samples(&group, &[1.0, -1.0, 0.25, 2.0]);
    add_sound(&mix, &group, 1).unwrap();
    // Two values make one sample; a sum above 1 is kept for the encoder.
    assert_eq!(
        read_samples(&mix),
        [0.5, 0.5, 1.5, -0.5, 0.75, 2.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]
    );
    add_sound(&mix, &group, 5).unwrap();
    add_sound(&mix, &group, 60).unwrap();
    let end = read_samples(&mix);
    assert_eq!(end.len(), 12);
    assert_eq!(end[10..], [1.5, -0.5]);

    // More than one copy step.
    write_samples(&mix, &vec![0.0; 200_000]);
    write_samples(&group, &vec![0.5; 180_000]);
    add_sound(&mix, &group, 10).unwrap();
    let long = read_samples(&mix);
    assert!(long[..20].iter().chain(&long[180_020..]).all(|value| *value == 0.0));
    assert!(long[20..180_020].iter().all(|value| *value == 0.5));
}

#[test]
fn groups_are_summed_into_one_file_as_long_as_the_export() {
    let dir = tempfile::tempdir().unwrap();
    let files = SoundFiles::new(dir.path(), "job");
    let sound = long_sound(cut_talk(100, 1), 100 * 28_800);
    let started = Cell::new(0);
    let mixed = tauri::async_runtime::block_on(mix_sound(&binary(), &sound, &files, |command| {
        started.set(started.get() + 1);
        // One sample more than the first group is long, so the two overlap.
        write_samples(Path::new(args_of(&command).last().unwrap()), &vec![0.25; (64 * 28_800 + 1) * 2]);
        std::future::ready(StepEnd::Success)
    }));
    assert_eq!(mixed, Ok(()));
    assert_eq!(started.get(), 2);
    let samples = read_samples(&files.mix);
    let seam = 64 * 28_800 * 2;
    assert_eq!(samples.len(), 100 * 28_800 * 2);
    assert_eq!(samples[seam - 1..seam + 3], [0.25, 0.5, 0.5, 0.25]);
    assert_eq!(samples[samples.len() - 1], 0.25);
}

#[test]
fn a_cancel_or_an_error_stops_the_groups_that_are_left() {
    let dir = tempfile::tempdir().unwrap();
    let files = SoundFiles::new(dir.path(), "job");
    let sound = long_sound(cut_talk(500, 1), 48_000);
    for (failed, expected) in [(false, "stopped"), (true, "no such codec")] {
        let started = Cell::new(0);
        let mixed = tauri::async_runtime::block_on(mix_sound(&binary(), &sound, &files, |_| {
            started.set(started.get() + 1);
            std::future::ready(if failed {
                StepEnd::Failed("no such codec".to_string())
            } else {
                StepEnd::Killed
            })
        }));
        assert_eq!(started.get(), 1);
        let message = mixed.unwrap_err();
        assert!(message.contains(expected), "{message}");
    }
}

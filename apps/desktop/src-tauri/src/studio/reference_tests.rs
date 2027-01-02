//! Tests for `reference`, its plan and a run. The last two need a real ffmpeg
//! and are run by hand:
//!
//! `BACKSTAGE_TEST_FFMPEG=<ffmpeg> cargo test sound_time -- --ignored --nocapture --test-threads=1`

use super::plan::{measure_command, picture_graph, StillPlan};
use super::run::{jpeg_size, upright_size};
use super::*;
use crate::studio::ffmpeg::{BinarySource, ReadyBinary};

#[test]
fn ids_and_names_cannot_leave_the_folder() {
    for id in ["a", "3f2a-b_C", "0f8fad5b-d9cb-469f-a165-70867728950e"] {
        assert!(checked_id(id).is_ok(), "{id}");
    }
    let long = "a".repeat(65);
    for id in ["", ".", "..", "a/b", "a\\b", "C:", "a.part", "a b", "\u{e9}", "a\0", long.as_str()] {
        assert!(checked_id(id).is_err(), "{id}");
    }
    for name in ["f_00000000.jpg", "f_00012500.jpg", "f_100000000.jpg"] {
        assert!(is_still_name(name), "{name}");
    }
    for name in ["", "f_1.jpg", "f_0000000a.jpg", "raw_00001.jpg", "f_00012500.png", "../f_00012500.jpg", "f_/0012500.jpg"] {
        assert!(!is_still_name(name), "{name}");
    }
}

#[test]
fn the_arguments_and_the_answer_are_in_camel_case() {
    let json = serde_json::json!({ "jobId": "j", "referenceId": "r", "path": "C:\\a.mp4" });
    let args: MeasureReferenceArgs = serde_json::from_value(json).unwrap();
    assert_eq!((args.job_id.as_str(), args.reference_id.as_str()), ("j", "r"));
    let raw = RawReference {
        duration_ms: 1000.0,
        width: 320,
        height: 180,
        fps: 30.0,
        has_audio: false,
        scenes: vec![SceneScore { at_ms: 40, score: 0.5, around: 0.0 }],
        frames: vec![FrameSample { at_ms: 0, name: "f_00000000.jpg".into(), burst: 0 }],
        silences: vec![Silence { start_ms: 1.0, end_ms: 2.0 }],
        loudness: None,
    };
    assert_eq!(
        serde_json::to_value(raw).unwrap(),
        serde_json::json!({
            "durationMs": 1000.0, "width": 320, "height": 180, "fps": 30.0, "hasAudio": false,
            "scenes": [{ "atMs": 40, "score": 0.5, "around": 0.0 }],
            "frames": [{ "atMs": 0, "name": "f_00000000.jpg", "burst": 0 }],
            "silences": [{ "startMs": 1.0, "endMs": 2.0 }],
            "loudness": null,
        })
    );
}

#[test]
fn the_stills_reach_from_the_first_to_the_last_second() {
    let long = StillPlan::new(2.0 * 60.0 * 60.0 * 1000.0);
    assert_eq!(long.spread.len(), 150);
    assert_eq!((long.spread[0], long.spread[149]), (0, 57_599));
    assert_eq!(long.bursts.len(), 6);
    assert_eq!((long.bursts[0], long.bursts[5]), ((0, 23), (57_576, 57_599)));

    let short = StillPlan::new(10_000.0);
    assert_eq!((short.spread.len(), short.spread[19]), (20, 79));
    assert_eq!(short.bursts, [(0, 23), (28, 51), (56, 79)]);

    for (duration_ms, last) in [(0.0, 0), (f64::NAN, 0), (40.0, 0), (500.0, 3), (2900.0, 22)] {
        let plan = StillPlan::new(duration_ms);
        assert_eq!(plan.bursts, [(0, last)], "{duration_ms}");
        assert_eq!(plan.spread[0], 0, "{duration_ms}");
    }
    for seconds in 1..200 {
        let plan = StillPlan::new(f64::from(seconds) * 500.0);
        assert!(plan.bursts.windows(2).all(|pair| pair[0].1 < pair[1].0), "{plan:?}");
        assert!(plan.spread.windows(2).all(|pair| pair[0] < pair[1]), "{plan:?}");
    }
}

#[test]
fn a_still_of_the_spread_and_a_burst_is_listed_for_both() {
    let plan = StillPlan { spread: vec![0, 40], bursts: vec![(0, 1), (40, 41)] };
    let listed: Vec<(u64, u32)> =
        plan.samples(&[125, 5000, 5125, 9000]).iter().map(|frame| (frame.at_ms, frame.burst)).collect();
    // The first still counts for the whole video, also when it comes late.
    assert_eq!(listed, [(125, 0), (125, 1), (5000, 0), (5000, 2), (5125, 2), (9000, 0)]);
    assert_eq!(plan.samples(&[12_500])[0].name, "f_00012500.jpg");
}

#[test]
fn one_command_reads_the_file_once() {
    let plan = StillPlan::new(1000.0);
    let graph = picture_graph(&plan);
    assert!(graph.contains("select='isnan(prev_selected_pts)+between(pts,0,7)+eq(pts,0)+eq(pts,7)'"), "{graph}");
    assert!(graph.contains("gt(floor(t*25+0.25),floor(prev_selected_t*25+0.25))"), "{graph}");
    // Far below the 32,767 characters of a Windows command line.
    assert!(picture_graph(&StillPlan::new(36_000_000.0)).len() < 6000);

    let (file, dir) = (Path::new("/v/100%.mp4"), Path::new("/stills"));
    let args = |has_audio: bool| -> Vec<String> {
        let cmd = measure_command(Path::new("ffmpeg"), file, &plan, has_audio, dir);
        assert_eq!(cmd.as_std().get_current_dir(), Some(dir));
        cmd.as_std().get_args().map(|arg| arg.to_string_lossy().into_owned()).collect()
    };
    let (sound, silent) = (args(true), args(false));
    for args in [&sound, &silent] {
        assert_eq!(args.iter().filter(|arg| *arg == "-i").count(), 1);
        assert!(args.contains(&"/v/100%.mp4".to_string()));
        assert!(args.contains(&"raw_%05d.jpg".to_string()));
    }
    assert!(sound.contains(&"0:a:0".to_string()));
    assert!(!silent.iter().any(|arg| arg.contains("0:a") || arg.contains("silencedetect")));
}

#[test]
fn the_upright_still_tells_that_a_video_is_turned() {
    // Start, an APP0 segment of 4 bytes, then the frame header: 180 x 320.
    let jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 2, 0xFF, 0xC0, 0, 17, 8, 1, 64, 0, 180, 3];
    assert_eq!(jpeg_size(&jpeg), Some((180, 320)));
    assert_eq!(jpeg_size(&jpeg[..14]), None);
    assert_eq!(jpeg_size(b"no picture"), None);

    assert_eq!(upright_size(Some((1920, 1080)), Some((360, 640))), (1080, 1920));
    assert_eq!(upright_size(Some((1080, 1920)), Some((360, 640))), (1080, 1920));
    assert_eq!(upright_size(Some((1000, 1000)), Some((640, 640))), (1000, 1000));
    assert_eq!(upright_size(None, Some((640, 360))), (640, 360));
    assert_eq!(upright_size(None, None), (0, 0));
}

fn file(path: &Path) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, b"x").unwrap();
}

#[tokio::test]
async fn half_written_stills_are_cleared_and_finished_ones_replaced() {
    let root = tempfile::tempdir().unwrap();
    let root = root.path();
    file(&root.join("new/frames.part/raw_00001.jpg"));
    file(&root.join("again/frames.part/raw_00001.jpg"));
    file(&root.join("again/frames/f_00000000.jpg"));
    file(&root.join("busy/frames.part/raw_00001.jpg"));
    clear_half_written(root, &HashSet::from(["busy".to_string()]));
    assert!(!root.join("new").exists());
    assert!(!root.join("again/frames.part").exists());
    assert!(root.join("again/frames/f_00000000.jpg").exists());
    assert!(root.join("busy/frames.part/raw_00001.jpg").exists());

    let work = make_work_folder(&root.join("busy")).await.unwrap();
    assert_eq!(std::fs::read_dir(&work).unwrap().count(), 0);
    file(&work.join("f_00000125.jpg"));
    file(&root.join("busy/frames/f_00000000.jpg"));
    place_frames(&root.join("busy")).await.unwrap();
    assert!(!work.exists());
    assert!(root.join("busy/frames/f_00000125.jpg").exists());
    assert!(!root.join("busy/frames/f_00000000.jpg").exists());

    file(&root.join("busy/frames/f_00000250.jpg"));
    keep_only(&root.join("busy/frames"), &HashSet::from(["f_00000250.jpg"])).unwrap();
    assert!(!root.join("busy/frames/f_00000125.jpg").exists());
    assert!(root.join("busy/frames/f_00000250.jpg").exists());
    // Nothing there is no error.
    keep_only(&root.join("gone/frames"), &HashSet::new()).unwrap();
    remove_folder(&root.join("gone")).await.unwrap();
}

#[tokio::test]
async fn a_stopped_job_is_gone_before_the_next_one_starts() {
    let running = Arc::new(RunningJobs::default());
    assert!(running.stop(|_, _| true).await);
    let guard = running.begin("one", "video").unwrap();
    assert!(running.begin("one", "other").is_err());
    assert!(running.begin("two", "video").is_err());
    assert_eq!(running.reference_ids(), HashSet::from(["video".to_string()]));
    let ended = tokio::spawn(async move {
        guard.job.cancel.notified().await;
        drop(guard);
    });
    assert!(running.stop(|id, _| id == "one").await);
    ended.await.unwrap();
    assert!(running.begin("two", "video").is_ok());
}

// ---------------------------------------------------------------------------
// With a real ffmpeg
// ---------------------------------------------------------------------------

fn real_ffmpeg() -> ReadyBinary {
    let path = std::env::var_os("BACKSTAGE_TEST_FFMPEG").expect("BACKSTAGE_TEST_FFMPEG: the path of an ffmpeg");
    ReadyBinary { path: path.into(), version: String::new(), source: BinarySource::Custom, ffprobe: None }
}

fn make(binary: &ReadyBinary, args: &[&str]) {
    let mut command = std::process::Command::new(&binary.path);
    let output = command.args(["-loglevel", "error"]).args(args).output().expect("ffmpeg starts");
    let reason = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "{args:?}: {reason}");
}

/// Twelve seconds: black, white from 4 s, black from 8 s. A tone that is
/// silent from 5 to 6 s.
#[tokio::test]
#[ignore = "needs a real ffmpeg; measures a made video with cuts and a pause"]
async fn sound_time_of_cuts_pauses_and_stills_in_a_reference() {
    let binary = real_ffmpeg();
    let root = tempfile::tempdir().unwrap();
    let video = root.path().join("cuts 100%.mp4");
    make(&binary, &[
        "-f", "lavfi", "-i", "color=black:s=1280x720:r=30:d=12,drawbox=color=white:t=fill:enable='between(t,3.99,7.98)'",
        "-f", "lavfi", "-i", "aevalsrc='0.5*sin(2*PI*1000*t)*(1-between(t,5,6))':s=48000:d=12",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", video.to_str().unwrap(),
    ]);
    let dir = root.path().join("stills %d");
    std::fs::create_dir(&dir).unwrap();
    let mut steps: Vec<f64> = Vec::new();
    let raw = measure_file(&binary, &video, &dir, &Notify::new(), |step| steps.push(step)).await.unwrap();
    println!("{:?}\n{:?}\n{:?}", raw.scenes, raw.silences, raw.loudness);

    assert_eq!((raw.width, raw.height, raw.has_audio), (1280, 720, true));
    assert!((raw.duration_ms - 12_000.0).abs() < 100.0, "{}", raw.duration_ms);
    let cuts: Vec<u64> = raw.scenes.iter().filter(|scene| scene.score > 0.4).map(|scene| scene.at_ms).collect();
    assert_eq!(cuts.len(), 2, "{cuts:?}");
    assert!(cuts[0].abs_diff(4000) <= 70 && cuts[1].abs_diff(8000) <= 70, "{cuts:?}");
    assert_eq!(raw.silences.len(), 1);
    assert!((raw.silences[0].start_ms - 5000.0).abs() < 100.0 && (raw.silences[0].end_ms - 6000.0).abs() < 100.0);
    assert!(raw.loudness.is_some_and(|loudness| (-20.0..0.0).contains(&loudness.integrated)));

    assert!(raw.frames.iter().all(|frame| dir.join(&frame.name).metadata().is_ok_and(|meta| meta.len() > 0)));
    let spread: Vec<u64> = raw.frames.iter().filter(|frame| frame.burst == 0).map(|frame| frame.at_ms).collect();
    assert_eq!(spread[0], 0);
    assert!(spread[spread.len() - 1] >= 11_000, "{spread:?}");
    for burst in 1..=4 {
        let times: Vec<u64> = raw.frames.iter().filter(|frame| frame.burst == burst).map(|frame| frame.at_ms).collect();
        assert_eq!(times.len(), 24, "burst {burst}");
        assert!(times.windows(2).all(|pair| pair[1] - pair[0] == 125), "{times:?}");
    }
    let first = std::fs::read(dir.join(&raw.frames[0].name)).unwrap();
    assert_eq!(jpeg_size(&first), Some((640, 360)));
    assert!(steps.windows(2).all(|pair| pair[0] <= pair[1]) && steps.last().is_some_and(|last| *last > 0.9));

    let stop = Notify::new();
    stop.notify_one();
    assert!(measure_file(&binary, &video, &dir, &stop, |_| {}).await.is_err());
}

/// Two seconds, turned by 90 degrees, without sound. The second half has a
/// fifth of the pictures.
#[tokio::test]
#[ignore = "needs a real ffmpeg; measures a short turned video without sound"]
async fn sound_time_is_not_needed_for_a_short_turned_reference() {
    let binary = real_ffmpeg();
    let root = tempfile::tempdir().unwrap();
    let (flat, turned) = (root.path().join("flat.mp4"), root.path().join("turned.mp4"));
    let (flat, turned_name) = (flat.to_str().unwrap(), turned.to_str().unwrap());
    make(&binary, &[
        "-f", "lavfi", "-i", "testsrc=s=320x180:r=30:d=2,select='lt(t,1)+not(mod(n,5))'", "-fps_mode", "vfr",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-y", flat,
    ]);
    make(&binary, &["-display_rotation", "90", "-i", flat, "-c", "copy", "-y", turned_name]);
    let dir = root.path().join("stills");
    std::fs::create_dir(&dir).unwrap();
    let raw = measure_file(&binary, &turned, &dir, &Notify::new(), |_| {}).await.unwrap();
    println!("{:?}", raw.frames);

    assert_eq!((raw.width, raw.height, raw.has_audio), (180, 320, false));
    assert!(raw.silences.is_empty() && raw.loudness.is_none());
    let burst: Vec<u64> = raw.frames.iter().filter(|frame| frame.burst == 1).map(|frame| frame.at_ms).collect();
    assert!(burst.len() >= 14, "{burst:?}");
    assert!(burst.windows(2).all(|pair| pair[1] - pair[0] == 125), "{burst:?}");
    assert_eq!((raw.frames[0].at_ms, raw.frames[0].burst), (0, 0));
}

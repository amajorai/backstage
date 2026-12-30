//! Measurements with a real ffmpeg: how long the sound of a cut talk takes,
//! and that no piece moves by a sample. Run by hand:
//!
//! `BACKSTAGE_TEST_FFMPEG=<ffmpeg> cargo test sound_time -- --ignored --nocapture --test-threads=1`

use super::*;

/// More than any single ffmpeg here needs, and an end for the slow one.
const LIMIT: Duration = Duration::from_secs(120);

fn real_ffmpeg() -> ReadyBinary {
    let path = std::env::var_os("BACKSTAGE_TEST_FFMPEG").expect("BACKSTAGE_TEST_FFMPEG: the path of an ffmpeg");
    let path = PathBuf::from(path);
    let output = std::process::Command::new(&path).arg("-version").output().expect("ffmpeg starts");
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    ReadyBinary {
        path,
        version: text.split_whitespace().nth(2).unwrap_or_default().to_string(),
        source: ffmpeg::BinarySource::Custom,
        ffprobe: None,
    }
}

async fn finish(command: Command) -> StepEnd {
    match ffmpeg::run_to_end(command, LIMIT).await {
        Ok(done) if done.success => StepEnd::Success,
        Ok(done) => StepEnd::Failed(done.stderr),
        Err(error) => StepEnd::Failed(error.0),
    }
}

/// Runs ffmpeg with `args`, then the file it writes.
fn make(binary: &ReadyBinary, args: &[&str], output: &Path) {
    let mut command = ffmpeg_command(&binary.path, StdinMode::Closed);
    command.args(["-loglevel", "error"]).args(args).arg("-y").arg(output);
    if let StepEnd::Failed(reason) = tauri::async_runtime::block_on(finish(command)) {
        panic!("{args:?}: {reason}");
    }
}

/// Two minutes of noise, which is different at every sample. Without
/// `aac_pns` the decoder makes no noise of its own.
fn make_noise(binary: &ReadyBinary, seed: u32, output: &Path) {
    let noise = format!("anoisesrc=r=48000:a=0.3:d=120:seed={seed}");
    let codec: &[&str] = match output.extension().and_then(|text| text.to_str()) {
        Some("wav") => &["-c:a", "pcm_s16le"],
        _ => &["-c:a", "aac", "-aac_pns", "0", "-b:a", "128k"],
    };
    let mut args = vec!["-f", "lavfi", "-i", noise.as_str()];
    args.extend(codec);
    make(binary, &args, output);
}

/// A talk of `seconds` where every clip keeps three quarters of its time, on
/// `tracks` files at once. All times are whole milliseconds.
fn cut_talk(clips: usize, tracks: usize, seconds: usize) -> Vec<AudioPiece> {
    let every_ms = seconds * 1000 / clips;
    let kept_ms = every_ms * 3 / 4;
    (0..clips * tracks)
        .map(|index| {
            let clip = index / tracks;
            let start_ms = clip * every_ms + 7;
            AudioPiece {
                input: index % tracks,
                start_s: start_ms as f64 / 1000.0,
                end_s: (start_ms + kept_ms) as f64 / 1000.0,
                delay_samples: (clip * kept_ms * 48) as u64,
                speed: 1.0,
                gain: 0.5,
                fade_in_s: 0.0,
                fade_out_s: 0.0,
            }
        })
        .collect()
}

fn end_of(pieces: &[AudioPiece]) -> u64 {
    pieces
        .iter()
        .map(|piece| piece.delay_samples + ((piece.end_s - piece.start_s) * 48_000.0).round() as u64)
        .max()
        .unwrap_or(0)
}

/// One hour of sound for each of two tracks.
fn long_talk(binary: &ReadyBinary, dir: &Path) -> Vec<PathBuf> {
    ["mic", "system"]
        .iter()
        .enumerate()
        .map(|(index, name)| {
            let short = dir.join(format!("{name}-short.m4a"));
            let long = dir.join(format!("{name}.m4a"));
            make_noise(binary, index as u32 + 1, &short);
            let from = short.to_string_lossy().into_owned();
            make(binary, &["-stream_loop", "29", "-i", &from, "-c", "copy"], &long);
            long
        })
        .collect()
}

#[test]
#[ignore = "needs a real ffmpeg; prints how long the sound of an export takes"]
fn time_to_mix_300_1000_and_3000_pieces_of_an_hour() {
    let binary = real_ffmpeg();
    let dir = tempfile::tempdir().unwrap();
    let inputs = long_talk(&binary, dir.path());
    let files = SoundFiles::new(dir.path(), "job");
    for count in [300, 1000, 3000] {
        let pieces = cut_talk(count / 2, 2, 3600);
        let samples = end_of(&pieces);
        let sound = LongSound { inputs: inputs.clone(), pieces, samples };
        let started = Instant::now();
        tauri::async_runtime::block_on(mix_sound(&binary, &sound, &files, finish)).unwrap();
        println!("{count} pieces: {:.1} s", started.elapsed().as_secs_f64());
        assert_eq!(std::fs::metadata(&files.mix).unwrap().len(), samples * SAMPLE_BYTES);
        assert!(started.elapsed() < Duration::from_secs(90), "{count} pieces took too long");
    }
}

/// What raising the limit would have meant: everything in one graph.
#[test]
#[ignore = "needs a real ffmpeg; prints how long one graph takes, for comparison"]
fn time_of_300_pieces_in_one_graph() {
    let binary = real_ffmpeg();
    let dir = tempfile::tempdir().unwrap();
    let inputs = long_talk(&binary, dir.path());
    let files = SoundFiles::new(dir.path(), "job");
    let pieces = cut_talk(150, 2, 3600);
    let everything = SoundGroup { at: 0, inputs: vec![(0, 0), (1, 0)], pieces: pieces.clone() };
    let sound = LongSound { inputs, samples: end_of(&pieces), pieces };
    let command = group_command(&binary, &sound, &everything, &files).unwrap();
    let started = Instant::now();
    let ended = match tauri::async_runtime::block_on(finish(command)) {
        StepEnd::Success => "done".to_string(),
        StepEnd::Failed(reason) => reason,
        StepEnd::Killed => "stopped".to_string(),
    };
    println!("300 pieces in one graph: {:.1} s ({ended})", started.elapsed().as_secs_f64());
}

fn read_samples(path: &Path) -> Vec<f32> {
    std::fs::read(path)
        .unwrap()
        .chunks_exact(4)
        .map(|value| f32::from_le_bytes([value[0], value[1], value[2], value[3]]))
        .collect()
}

#[test]
#[ignore = "needs a real ffmpeg; compares every sample with the uncut files"]
fn sound_time_of_every_piece_is_exact_to_the_sample() {
    let binary = real_ffmpeg();
    for extension in ["wav", "m4a"] {
        let dir = tempfile::tempdir().unwrap();
        let inputs: Vec<PathBuf> = (0..2).map(|index| dir.path().join(format!("{index}.{extension}"))).collect();
        let mut whole: Vec<Vec<f32>> = Vec::new();
        for (index, input) in inputs.iter().enumerate() {
            make_noise(&binary, index as u32 + 1, input);
            let raw = dir.path().join("whole.f32");
            let from = input.to_string_lossy().into_owned();
            let format = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
            make(&binary, &["-i", &from, "-af", format, "-c:a", "pcm_f32le", "-f", "f32le"], &raw);
            whole.push(read_samples(&raw));
        }
        // 300 cuts of one file, with a minute of the other one under them.
        let mut pieces = cut_talk(300, 1, 119);
        let mut music = pieces[0].clone();
        music.input = 1;
        music.start_s = 30.0;
        music.end_s = 90.0;
        music.gain = 0.25;
        pieces.push(music);
        let samples = end_of(&pieces);
        let mut expected = vec![0.0_f32; samples as usize * 2];
        for piece in &pieces {
            let from = (piece.start_s * 48_000.0).round() as usize * 2;
            let to = (piece.end_s * 48_000.0).round() as usize * 2;
            let at = piece.delay_samples as usize * 2;
            for (sum, value) in expected[at..].iter_mut().zip(&whole[piece.input][from..to]) {
                *sum += *value * piece.gain as f32;
            }
        }
        let files = SoundFiles::new(dir.path(), "job");
        let sound = LongSound { inputs, pieces, samples };
        tauri::async_runtime::block_on(mix_sound(&binary, &sound, &files, finish)).unwrap();
        let mixed = read_samples(&files.mix);
        assert_eq!(mixed.len(), expected.len());
        let wrong = mixed.iter().zip(&expected).position(|(a, b)| (a - b).abs() > 1e-3);
        assert_eq!(wrong, None, "{extension}: the first value that differs");
        println!("{extension}: {} pieces, every sample in its place", sound.pieces.len());
    }
}

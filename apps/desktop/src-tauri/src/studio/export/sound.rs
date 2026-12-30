//! The sound of an export with many pieces.
//!
//! One filter graph for everything does not scale: each piece adds a silence
//! as long as the video before it and an input to the mixer, and every sound
//! frame of a file goes past every piece cut from it. Twice the pieces cost
//! four times the work. So the pieces are mixed in groups of at most
//! `MAX_GROUP_PIECES`, in the order they play. The ffmpeg of a group reads and
//! writes only its own part of the timeline, and what it wrote is added to one
//! work file that holds the sound of the whole export, sample by sample. The
//! ffmpeg that makes the video then reads that file like any other sound.
//!
//! This happens after `studio_export_start` has returned, so Cancel works. The
//! first write waits until the sound is there: the task here holds the sink.

use std::future::Future;
use std::io::{Read, Seek, SeekFrom};

use super::*;

/// Every group starts one ffmpeg with at most this many files on its command
/// line, which also bounds that line (32,767 characters on Windows).
pub(super) const MAX_GROUP_PIECES: usize = 64;
/// The work file holds two channels of 32-bit floats.
pub(super) const SAMPLE_BYTES: u64 = 8;
/// A file is opened this long before the first piece that is cut from it, so
/// the decoder has settled when the piece starts.
const LEAD_IN_S: f64 = 1.0;
const COPY_BYTES: usize = 256 * 1024;

/// The sound of an export that has too many pieces for one graph.
#[derive(Clone)]
pub(super) struct LongSound {
    /// The distinct audio files, as in `AudioPiece::input`.
    pub(super) inputs: Vec<PathBuf>,
    pub(super) pieces: Vec<AudioPiece>,
    /// Length of the export.
    pub(super) samples: u64,
}

pub(super) enum PlannedSound {
    /// Mixed by the ffmpeg that makes the video.
    Graph(Vec<PathBuf>, String),
    /// Mixed in groups first.
    Long(LongSound),
}

pub(super) fn arrange_sound(inputs: Vec<PathBuf>, pieces: Vec<AudioPiece>, duration_ms: f64) -> PlannedSound {
    if pieces.len() <= MAX_GROUP_PIECES {
        let graph = build_audio_graph(&pieces, inputs.len(), duration_ms / 1000.0);
        return PlannedSound::Graph(inputs, graph);
    }
    PlannedSound::Long(LongSound {
        inputs,
        pieces,
        samples: (duration_ms * MIX_SAMPLE_RATE as f64 / 1000.0).round() as u64,
    })
}

/// Work files of the sound, in the work folder.
pub(super) struct SoundFiles {
    /// The sound of the whole export.
    pub(super) mix: PathBuf,
    /// What the ffmpeg of one group wrote.
    pub(super) group: PathBuf,
    /// The filter graph of one group.
    pub(super) script: PathBuf,
}

impl SoundFiles {
    pub(super) fn new(work: &Path, id: &str) -> Self {
        Self {
            mix: work.join(format!("{id}-sound.f32")),
            group: work.join(format!("{id}-group.f32")),
            script: work.join(format!("{id}.ffgraph")),
        }
    }
}

/// Pieces that one ffmpeg mixes. Their times count from the group's start and
/// from where each file is opened.
pub(super) struct SoundGroup {
    /// Where the group starts in the export, in samples.
    pub(super) at: u64,
    /// Index of each file and the whole second it is opened at. Whole seconds
    /// are whole samples at every rate, so the cuts stay on the same sample.
    pub(super) inputs: Vec<(usize, u64)>,
    pub(super) pieces: Vec<AudioPiece>,
}

fn output_seconds(piece: &AudioPiece) -> f64 {
    (piece.end_s - piece.start_s) / piece.speed
}

/// True when `next` goes on exactly where `piece` stops, in the file and in
/// the export: a clip that was split and not cut.
fn goes_on(piece: &AudioPiece, next: &AudioPiece) -> bool {
    let end = piece.delay_samples + (output_seconds(piece) * MIX_SAMPLE_RATE as f64).round() as u64;
    (next.start_s - piece.end_s).abs() < 1e-6
        && end.abs_diff(next.delay_samples) <= 1
        && next.speed == piece.speed
        && next.gain == piece.gain
        && piece.fade_out_s <= 0.0
        && next.fade_in_s <= 0.0
}

/// The pieces in the order they play. Those that go on without a cut become
/// one, so two groups only ever meet where the sound is cut anyway.
fn in_playing_order(pieces: &[AudioPiece]) -> Vec<AudioPiece> {
    let mut sorted = pieces.to_vec();
    sorted.sort_by_key(|piece| piece.delay_samples);
    let mut joined: Vec<AudioPiece> = Vec::with_capacity(sorted.len());
    let mut last_of_file: HashMap<usize, usize> = HashMap::new();
    for piece in sorted {
        let last = last_of_file.get(&piece.input).copied();
        if let Some(index) = last.filter(|index| goes_on(&joined[*index], &piece)) {
            let longer = &mut joined[index];
            // A fade is never longer than the piece it was made for.
            longer.fade_in_s = longer.fade_in_s.min(output_seconds(longer));
            longer.fade_out_s = piece.fade_out_s.min(output_seconds(&piece));
            longer.end_s = piece.end_s;
            continue;
        }
        last_of_file.insert(piece.input, joined.len());
        joined.push(piece);
    }
    joined
}

fn group_of(pieces: &[AudioPiece]) -> SoundGroup {
    let at = pieces.iter().map(|piece| piece.delay_samples).min().unwrap_or(0);
    let mut inputs: Vec<(usize, u64)> = Vec::new();
    let mut pieces = pieces.to_vec();
    for piece in &mut pieces {
        let opened_at = (piece.start_s - LEAD_IN_S).floor().max(0.0) as u64;
        let index = match inputs.iter().position(|(file, _)| *file == piece.input) {
            Some(index) => index,
            None => {
                inputs.push((piece.input, opened_at));
                inputs.len() - 1
            }
        };
        inputs[index].1 = inputs[index].1.min(opened_at);
        piece.input = index;
        piece.delay_samples -= at;
    }
    for piece in &mut pieces {
        let opened_at = inputs[piece.input].1 as f64;
        piece.start_s -= opened_at;
        piece.end_s -= opened_at;
    }
    SoundGroup { at, inputs, pieces }
}

pub(super) fn sound_groups(pieces: &[AudioPiece]) -> Vec<SoundGroup> {
    in_playing_order(pieces).chunks(MAX_GROUP_PIECES).map(group_of).collect()
}

/// The ffmpeg that mixes one group into `files.group`.
pub(super) fn group_command(
    binary: &ReadyBinary,
    sound: &LongSound,
    group: &SoundGroup,
    files: &SoundFiles,
) -> StudioResult<Command> {
    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Closed);
    cmd.args(["-loglevel", "error", "-nostats"]);
    for (file, opened_at) in &group.inputs {
        if *opened_at > 0 {
            cmd.arg("-ss");
            cmd.arg(opened_at.to_string());
        }
        // An absolute path, so it can never be read as an option.
        cmd.arg("-i");
        cmd.arg(&sound.inputs[*file]);
    }
    let graph = build_group_graph(&group.pieces, group.inputs.len(), sound.samples.saturating_sub(group.at));
    push_graph(&mut cmd, binary, &graph, &files.script)?;
    cmd.args(["-map", "[aout]", "-c:a", "pcm_f32le", "-f", "f32le", "-y"]);
    cmd.arg(&files.group);
    Ok(cmd)
}

/// Adds the sound in `group` to `mix`, starting at the sample `at`. What would
/// go past the end of `mix` is left out.
pub(super) fn add_sound(mix: &Path, group: &Path, at: u64) -> std::io::Result<()> {
    let mut target = std::fs::OpenOptions::new().read(true).write(true).open(mix)?;
    let mut source = std::fs::File::open(group)?;
    let end = target.metadata()?.len();
    let mut position = at * SAMPLE_BYTES;
    let mut added: Vec<u8> = Vec::with_capacity(COPY_BYTES);
    let mut sum = vec![0u8; COPY_BYTES];
    while position < end {
        added.clear();
        let room = (end - position).min(COPY_BYTES as u64);
        Read::by_ref(&mut source).take(room).read_to_end(&mut added)?;
        let length = added.len() - added.len() % SAMPLE_BYTES as usize;
        if length == 0 {
            break;
        }
        let sum = &mut sum[..length];
        target.seek(SeekFrom::Start(position))?;
        target.read_exact(sum)?;
        for (total, value) in sum.chunks_exact_mut(4).zip(added.chunks_exact(4)) {
            let mixed = f32::from_le_bytes([total[0], total[1], total[2], total[3]])
                + f32::from_le_bytes([value[0], value[1], value[2], value[3]]);
            total.copy_from_slice(&mixed.to_le_bytes());
        }
        target.seek(SeekFrom::Start(position))?;
        target.write_all(sum)?;
        position += length as u64;
    }
    Ok(())
}

/// Runs disk work away from the async threads.
async fn on_disk<F>(work: F) -> Result<(), String>
where
    F: FnOnce() -> std::io::Result<()> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(Ok(())) => Ok(()),
        Ok(Err(error)) => Err(format!("The sound of the export could not be written ({error}).")),
        Err(error) => Err(format!("The sound of the export could not be written ({error}).")),
    }
}

/// Mixes the whole sound into `files.mix`. `run` runs one ffmpeg to its end.
pub(super) async fn mix_sound<F, Fut>(
    binary: &ReadyBinary,
    sound: &LongSound,
    files: &SoundFiles,
    run: F,
) -> Result<(), String>
where
    F: Fn(Command) -> Fut,
    Fut: Future<Output = StepEnd>,
{
    let mix = files.mix.clone();
    let bytes = sound.samples * SAMPLE_BYTES;
    // The new part of a file reads as zeros, which is silence.
    on_disk(move || std::fs::File::create(mix)?.set_len(bytes)).await?;
    for group in sound_groups(&sound.pieces) {
        let command = group_command(binary, sound, &group, files).map_err(|error| error.0)?;
        match run(command).await {
            StepEnd::Success => {}
            StepEnd::Failed(detail) => {
                return Err(format!("The sound of the export could not be mixed.\n{detail}"))
            }
            StepEnd::Killed => return Err("The export was stopped.".to_string()),
        }
        let (mix, part, at) = (files.mix.clone(), files.group.clone(), group.at);
        on_disk(move || add_sound(&mix, &part, at)).await?;
    }
    Ok(())
}

/// Runs the ffmpeg of one group, unless the export has ended meanwhile.
async fn run_group(app: &AppHandle, job: &Arc<Job>, command: Command) -> StepEnd {
    if job.stage().is_terminal() {
        return StepEnd::Killed;
    }
    run_step(app, job, command).await
}

/// Starts an export whose sound is mixed in groups first. Returns at once; the
/// ffmpeg that makes the video is started when the sound is ready.
pub(super) fn start_long_sound(
    app: &AppHandle,
    shared: &SharedExports,
    binary: &ReadyBinary,
    plan: &Plan,
    sound: &LongSound,
    work: &Path,
    id: &str,
) -> StudioResult<Arc<Job>> {
    let files = SoundFiles::new(work, id);
    let (exit_tx, exit_rx) = watch::channel(None::<bool>);
    let job = Arc::new(Job::new(
        id,
        plan,
        vec![files.mix.clone(), files.group.clone(), files.script.clone()],
        Sink::Closed,
        StderrTail::default(),
        Mode::Pipe { exit: exit_rx },
    ));
    // Held until ffmpeg takes the video, so the first write waits for it.
    let mut sink = job
        .sink
        .clone()
        .try_lock_owned()
        .map_err(|_| StudioError::new("The export could not be started."))?;
    lock(&shared.jobs).insert(id.to_string(), job.clone());
    spawn_watchdog(app.clone(), shared.clone(), job.clone());

    let (app, shared, binary, sound) = (app.clone(), shared.clone(), binary.clone(), sound.clone());
    let mut plan = plan.clone();
    let running_job = job.clone();
    tauri::async_runtime::spawn(async move {
        let job = running_job;
        let mixed = mix_sound(&binary, &sound, &files, |command| run_group(&app, &job, command)).await;
        plan.mixed_sound = Some(files.mix.clone());
        let started = mixed.and_then(|()| {
            spawn_pipe(&binary, &plan, &files.script, &job.stderr).map_err(|error| error.0)
        });
        match started {
            Ok(running) => {
                // The wait for the sound does not count as a wait for frames.
                job.touch();
                *sink = Sink::Pipe(running.stdin);
                drop(sink);
                if let Some(stdout) = running.stdout {
                    tauri::async_runtime::spawn(read_progress(app.clone(), job.clone(), stdout));
                }
                // A cancel since the last group is still noted in `job.kill`.
                watch_child(app, shared, job, running.child, exit_tx).await;
            }
            Err(reason) => {
                // Changes nothing when the export was cancelled.
                if job.advance(Stage::Failed, Some(reason)).is_some() {
                    emit_progress(&app, &job);
                }
                drop(sink);
                job.release(&shared);
                let _ = exit_tx.send(Some(false));
            }
        }
    });
    Ok(job)
}

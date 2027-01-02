//! Which stills of a video are taken, and the one ffmpeg command that
//! measures everything.

use std::path::Path;
use std::process::Stdio;

use crate::studio::ffmpeg::{ffmpeg_command, StdinMode};

use super::FrameSample;

/// The stills are taken on a grid of this many pictures a second.
const GRID_FPS: u64 = 8;
const GRID_MS: u64 = 1000 / GRID_FPS;
/// Most stills spread over the whole video, and the least distance of two.
const MAX_SPREAD: u64 = 150;
const SPREAD_STEP: u64 = GRID_FPS / 2;
const MAX_BURSTS: u64 = 6;
/// Grid places of one burst: 3 seconds.
const BURST_LENGTH: u64 = 3 * GRID_FPS;

/// The scene scores are measured on at most this many pictures a second.
const SCORE_FPS: u32 = 25;
const SCORE_SIDE: u32 = 320;
const STILL_SIDE: u32 = 640;
/// What marks the lines ffmpeg prints for the stills, see `report.rs`.
pub(super) const STILL_KEY: &str = "reference_still";
pub(super) const SCORE_KEY: &str = "lavfi.scene_score";

/// Quieter than this is a pause. Room noise and breath stay below it.
const SILENCE_LEVEL: &str = "-35dB";
const SILENCE_SECONDS: &str = "0.2";

/// The places on the grid a still is taken at.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct StillPlan {
    pub(super) spread: Vec<u64>,
    /// First and last place of every burst.
    pub(super) bursts: Vec<(u64, u64)>,
}

/// Place `index` of `count` that are spread evenly from 0 to `last`.
fn even(index: u64, count: u64, last: u64) -> u64 {
    if count < 2 {
        return 0;
    }
    (index as f64 * last as f64 / (count - 1) as f64).round() as u64
}

impl StillPlan {
    pub(super) fn new(duration_ms: f64) -> Self {
        // A cast of a number that is no length gives 0.
        let places = ((duration_ms / GRID_MS as f64) as u64).max(1);
        let last = places - 1;
        let spread = (last / SPREAD_STEP + 1).min(MAX_SPREAD);
        // Bursts never overlap, so a short video has fewer of them.
        let bursts = (places / BURST_LENGTH).clamp(1, MAX_BURSTS);
        let length = BURST_LENGTH.min(places);
        Self {
            spread: (0..spread).map(|index| even(index, spread, last)).collect(),
            bursts: (0..bursts)
                .map(|index| even(index, bursts, places - length))
                .map(|first| (first, first + length - 1))
                .collect(),
        }
    }

    /// The condition of the `select` filter, for a stream whose timestamps
    /// are places on the grid. The first picture is always taken: a video
    /// that starts late has none at place 0.
    fn select(&self) -> String {
        let mut text = String::from("isnan(prev_selected_pts)");
        for (first, last) in &self.bursts {
            text.push_str(&format!("+between(pts,{first},{last})"));
        }
        for place in &self.spread {
            text.push_str(&format!("+eq(pts,{place})"));
        }
        text
    }

    /// The stills made at `times` (ms, in order) as the webview gets them. A
    /// still that is part of the spread and of a burst is listed for both.
    pub(super) fn samples(&self, times: &[u64]) -> Vec<FrameSample> {
        let mut samples = Vec::with_capacity(times.len());
        for (index, at_ms) in times.iter().copied().enumerate() {
            let place = at_ms / GRID_MS;
            let burst = self.bursts.iter().position(|(first, last)| (*first..=*last).contains(&place));
            let mut add = |burst: u32| samples.push(FrameSample { at_ms, name: still_name(at_ms), burst });
            if index == 0 || burst.is_none() || self.spread.contains(&place) {
                add(0);
            }
            if let Some(burst) = burst {
                add(burst as u32 + 1);
            }
        }
        samples
    }
}

pub(super) fn still_name(at_ms: u64) -> String {
    format!("f_{at_ms:08}.jpg")
}

/// The name ffmpeg gives still `index`, before its time is known.
pub(super) fn raw_still_name(index: usize) -> String {
    format!("raw_{:05}.jpg", index + 1)
}

/// The filter graph of the picture. ffmpeg turns the video upright before it.
///
/// - `scores`: at most `SCORE_FPS` pictures a second, small. Pictures are
///   only left out, never repeated: a repeated one would make the next look
///   like a change. Each gets its scene score, which is printed.
/// - `stills`: the grid, which also fills the gaps of a variable frame rate.
///   `round=up` gives every place the picture that is on screen at that time.
///   Only the chosen ones are made small and printed.
///
/// Both count in whole milliseconds at the end: ffmpeg prints timestamps in
/// seconds with six digits, which is too coarse for a long video.
pub(super) fn picture_graph(plan: &StillPlan) -> String {
    let wide = "iw*max(sar,1)";
    let tall = "ih*max(1/sar,1)";
    let scale = format!("min(1,{STILL_SIDE}/max({wide},{tall}))");
    let cell = |time: &str| format!("floor({time}*{SCORE_FPS}+0.25)");
    format!(
        "[0:V:0]split=2[all][shown];\
         [all]select='isnan(prev_selected_t)+gt({now},{before})',\
         scale=w={SCORE_SIDE}:h={SCORE_SIDE}:force_original_aspect_ratio=decrease:flags=bilinear,\
         settb=1/1000,select='gte(scene,0)',metadata=mode=print:key={SCORE_KEY}[scores];\
         [shown]fps=fps={GRID_FPS}:round=up,select='{chosen}',\
         scale=w='max(2,trunc(round({wide}*{scale})/2)*2)':h='max(2,trunc(round({tall}*{scale})/2)*2)',\
         setsar=1,format=yuvj420p,settb=1/1000,\
         metadata=mode=add:key={STILL_KEY}:value=1,metadata=mode=print:key={STILL_KEY}[stills]",
        now = cell("t"),
        before = cell("prev_selected_t"),
        chosen = plan.select(),
    )
}

/// Finds pauses and the loudness. Both are printed.
pub(super) fn sound_filter() -> String {
    format!("silencedetect=noise={SILENCE_LEVEL}:d={SILENCE_SECONDS},ebur128=framelog=verbose")
}

/// One run that reads the file once. The stills go into `dir`, which is the
/// working folder: a `%` in its path would be read as part of the pattern.
/// Everything else is printed to stderr, line by line.
pub(super) fn measure_command(
    ffmpeg_path: &Path,
    file: &Path,
    plan: &StillPlan,
    has_audio: bool,
    dir: &Path,
) -> tokio::process::Command {
    let mut cmd = ffmpeg_command(ffmpeg_path, StdinMode::Closed);
    cmd.current_dir(dir).stdout(Stdio::null());
    cmd.args(["-loglevel", "info", "-nostats", "-i"]);
    cmd.arg(file);
    cmd.arg("-filter_complex");
    cmd.arg(picture_graph(plan));
    // One output each: two streams of one output would wait for each other.
    cmd.args(["-map", "[scores]", "-fps_mode", "passthrough", "-f", "null", "-"]);
    cmd.args(["-map", "[stills]", "-fps_mode", "passthrough", "-enc_time_base", "1:1000"]);
    cmd.args(["-c:v", "mjpeg", "-q:v", "3", "-f", "image2", "-y", "raw_%05d.jpg"]);
    if has_audio {
        cmd.args(["-map", "0:a:0", "-af"]);
        cmd.arg(sound_filter());
        cmd.args(["-f", "null", "-"]);
    }
    cmd
}

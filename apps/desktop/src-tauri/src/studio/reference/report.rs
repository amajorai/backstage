//! Reads what the run of `plan::measure_command` prints to stderr. A picture
//! is two lines, its time and its mark:
//!
//! ```text
//! [Parsed_metadata_5 @ 0x1] frame:12   pts:480     pts_time:0.48
//! [Parsed_metadata_5 @ 0x1] lavfi.scene_score=0.012345
//! ```
//!
//! The lines of the sound can come in between.

use super::plan::{SCORE_KEY, STILL_KEY};
use super::{Loudness, SceneScore, Silence};

/// Frames that changed less than this are not passed on.
const MIN_SCORE: f64 = 0.05;
const MAX_SCENES: usize = 20_000;
/// How far around a frame its surroundings reach.
const AROUND_MS: u64 = 500;
/// What ebur128 gives for a file with nothing loud enough to measure.
const SILENT_LUFS: f64 = -70.0;

#[derive(Default)]
pub(super) struct Report {
    /// Time of the picture whose mark comes next.
    pending: Option<u64>,
    /// Time and scene score of every picture that was looked at.
    scores: Vec<(u64, f64)>,
    /// Times of the stills, in the order of their files.
    pub(super) stills: Vec<u64>,
    silences: Vec<Silence>,
    silence_from: Option<f64>,
    in_summary: bool,
    integrated: Option<f64>,
    range: Option<f64>,
}

/// The number right after `key`.
fn number_after(line: &str, key: &str) -> Option<f64> {
    let (_, rest) = line.split_once(key)?;
    let number = rest.trim_start().split(|c: char| c.is_whitespace() || c == '|').next()?;
    number.parse::<f64>().ok().filter(|value| value.is_finite())
}

/// The `pts:` of a `frame:` line, in milliseconds.
fn picture_time(line: &str) -> Option<u64> {
    let (_, rest) = line.split_once("frame:")?;
    let pts = rest.split_whitespace().find_map(|part| part.strip_prefix("pts:"))?;
    pts.parse::<i64>().ok().map(|ms| ms.max(0) as u64)
}

impl Report {
    /// Takes one line. False when it is none of ours, so it may say what
    /// went wrong.
    pub(super) fn feed(&mut self, line: &str) -> bool {
        if let Some(at_ms) = picture_time(line) {
            self.pending = Some(at_ms);
        } else if line.contains(SCORE_KEY) {
            let score = number_after(line, "scene_score=");
            if let (Some(at_ms), Some(score)) = (self.pending.take(), score) {
                self.scores.push((at_ms, score.clamp(0.0, 1.0)));
            }
        } else if line.contains(STILL_KEY) {
            self.stills.extend(self.pending.take());
        } else if let Some(start) = number_after(line, "silence_start:") {
            self.silence_from = Some(start * 1000.0);
        } else if let Some(end) = number_after(line, "silence_end:") {
            self.end_silence(end * 1000.0);
        } else if line.trim_end().ends_with("Summary:") {
            self.in_summary = true;
        } else if self.in_summary && line.trim_start().starts_with("I:") {
            self.integrated = number_after(line, "I:");
        } else if self.in_summary && line.trim_start().starts_with("LRA:") {
            self.range = number_after(line, "LRA:");
        } else {
            return false;
        }
        true
    }

    fn end_silence(&mut self, end_ms: f64) {
        let Some(start_ms) = self.silence_from.take() else {
            return;
        };
        let (start_ms, end_ms) = (start_ms.max(0.0).round(), end_ms.round());
        if end_ms > start_ms {
            self.silences.push(Silence { start_ms, end_ms });
        }
    }

    /// Time of the last picture that was looked at.
    pub(super) fn seen_ms(&self) -> u64 {
        self.scores.last().map_or(0, |(at_ms, _)| *at_ms)
    }

    /// The pauses. One that goes on to the end ends there.
    pub(super) fn take_silences(&mut self, duration_ms: f64) -> Vec<Silence> {
        self.end_silence(duration_ms);
        let mut silences = std::mem::take(&mut self.silences);
        for silence in &mut silences {
            silence.end_ms = silence.end_ms.min(duration_ms);
        }
        silences.retain(|silence| silence.end_ms > silence.start_ms);
        silences
    }

    pub(super) fn loudness(&self) -> Option<Loudness> {
        let integrated = self.integrated.filter(|value| *value > SILENT_LUFS)?;
        Some(Loudness { integrated, range: self.range.unwrap_or(0.0) })
    }

    pub(super) fn scenes(&self) -> Vec<SceneScore> {
        scenes(&self.scores, MAX_SCENES)
    }
}

/// The frames that changed, with the mean of their surroundings. Of more than
/// `most` the strongest stay.
fn scenes(scores: &[(u64, f64)], most: usize) -> Vec<SceneScore> {
    // `sums[n]` is the sum of the first n scores.
    let mut sums = Vec::with_capacity(scores.len() + 1);
    let mut sum = 0.0_f64;
    sums.push(sum);
    for (_, score) in scores.iter().copied() {
        sum += score;
        sums.push(sum);
    }
    let (mut from, mut to) = (0_usize, 0_usize);
    let mut found = Vec::new();
    for (index, (at_ms, score)) in scores.iter().copied().enumerate() {
        while scores[from].0 + AROUND_MS < at_ms {
            from += 1;
        }
        to = to.max(index + 1);
        while to < scores.len() && scores[to].0 <= at_ms + AROUND_MS {
            to += 1;
        }
        if score < MIN_SCORE {
            continue;
        }
        let others = to - from - 1;
        let around = if others == 0 { 0.0 } else { (sums[to] - sums[from] - score) / others as f64 };
        let around = (around.max(0.0) * 1_000_000.0).round() / 1_000_000.0;
        found.push(SceneScore { at_ms, score, around });
    }
    if found.len() > most {
        found.sort_by(|a, b| b.score.total_cmp(&a.score));
        found.truncate(most);
        found.sort_by_key(|scene| scene.at_ms);
    }
    found
}

#[cfg(test)]
#[path = "report_tests.rs"]
mod tests;

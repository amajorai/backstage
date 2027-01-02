//! One run: look at the file, start ffmpeg, read its report, name the stills.

use std::path::Path;
use std::time::Duration;

use tokio::sync::Notify;

use crate::studio::ffmpeg::{
    self, ffmpeg_command, read_lines_lossy, ProgressParser, ReadyBinary, StderrTail, StdinMode,
};
use crate::studio::media::{probe_file, MediaProbe, IMPORT_TIMEOUT};
use crate::studio::{StudioError, StudioResult};

use super::plan::{measure_command, raw_still_name, still_name, StillPlan};
use super::report::Report;
use super::RawReference;

/// For going through a file without decoding it.
const LENGTH_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// Share of the progress when the last picture has been looked at. The rest
/// is for the end of ffmpeg and for the stills.
const READ_SHARE: f64 = 0.98;
/// For a file that does not say how many pictures a second it has.
const UNKNOWN_FPS: f64 = 30.0;

pub(super) fn cancelled() -> StudioError {
    StudioError::new("Reading the video was cancelled.")
}

/// The length of a video whose file does not say it, as a browser records
/// one: goes through all packets without decoding them.
async fn read_length(binary: &ReadyBinary, file: &Path) -> StudioResult<f64> {
    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Closed);
    cmd.args(["-loglevel", "error", "-nostats", "-progress", "pipe:1", "-i"]);
    cmd.arg(file);
    cmd.args(["-map", "0:V:0", "-c", "copy", "-f", "null", "-"]);
    let done = ffmpeg::run_to_end(cmd, LENGTH_TIMEOUT).await?;
    let mut parser = ProgressParser::default();
    let text = String::from_utf8_lossy(&done.stdout);
    let length = text.lines().filter_map(|line| parser.feed(line)?.out_time_us).max();
    length
        .filter(|us| *us > 0)
        .map(|us| (us as f64 / 1000.0).round())
        .ok_or_else(|| StudioError::new("The length of the video could not be read."))
}

async fn look_at(binary: &ReadyBinary, file: &Path) -> StudioResult<MediaProbe> {
    let mut probed = probe_file(binary, file).await?;
    if !probed.has_video {
        return Err(StudioError::new("That file has no video in it."));
    }
    if probed.duration_ms <= 0.0 {
        probed.duration_ms = read_length(binary, file).await?;
    }
    Ok(probed)
}

enum End {
    Done(std::io::Result<std::process::ExitStatus>),
    Cancelled,
    TooLong,
}

/// Measures `file` and puts its stills into `dir`, an empty folder. After an
/// error ffmpeg is gone and the folder can be deleted.
pub(super) async fn measure_file(
    binary: &ReadyBinary,
    file: &Path,
    dir: &Path,
    cancel: &Notify,
    mut on_progress: impl FnMut(f64) + Send,
) -> StudioResult<RawReference> {
    let probed = tokio::select! {
        probed = look_at(binary, file) => probed?,
        _ = cancel.notified() => return Err(cancelled()),
    };
    let duration_ms = probed.duration_ms;
    let plan = StillPlan::new(duration_ms);

    let mut child = measure_command(&binary.path, file, &plan, probed.has_audio, dir)
        .spawn()
        .map_err(|e| StudioError::new(format!("ffmpeg could not be started: {e}")))?;
    ffmpeg::adopt_child(&child);
    let Some(stderr) = child.stderr.take() else {
        // Cannot happen with a piped stderr; the child is killed when dropped.
        return Err(StudioError::new("ffmpeg was started without an output pipe."));
    };
    let mut report = Report::default();
    let tail = StderrTail::default();
    let end = {
        let work = async {
            read_lines_lossy(stderr, |line| {
                if report.feed(line) {
                    let share = report.seen_ms() as f64 / duration_ms;
                    on_progress(share.clamp(0.0, 1.0) * READ_SHARE);
                } else {
                    tail.push_line(line);
                }
            })
            .await;
            child.wait().await
        };
        tokio::select! {
            status = work => End::Done(status),
            _ = cancel.notified() => End::Cancelled,
            _ = tokio::time::sleep(IMPORT_TIMEOUT) => End::TooLong,
        }
    };
    match end {
        End::Done(Ok(status)) if status.success() => {}
        End::Done(_) => {
            return Err(StudioError::new(format!("The video could not be read.\n{}", tail.last(4))));
        }
        stopped => {
            let _ = child.kill().await;
            return Err(match stopped {
                End::Cancelled => cancelled(),
                _ => StudioError::new("Reading the video took too long and was stopped."),
            });
        }
    }

    let times = name_stills(dir, &report.stills)?;
    let Some(first) = times.first() else {
        return Err(StudioError::new("No picture could be read from the video."));
    };
    let still = std::fs::read(dir.join(still_name(*first))).ok().and_then(|bytes| jpeg_size(&bytes));
    let (width, height) = upright_size(probed.width.zip(probed.height), still);
    Ok(RawReference {
        duration_ms,
        width,
        height,
        fps: probed.fps.unwrap_or(UNKNOWN_FPS),
        has_audio: probed.has_audio,
        scenes: report.scenes(),
        frames: plan.samples(&times),
        silences: report.take_silences(duration_ms),
        loudness: report.loudness(),
    })
}

/// Gives the numbered files of ffmpeg the names with their times. Returns the
/// times of the stills that are there.
fn name_stills(dir: &Path, times: &[u64]) -> StudioResult<Vec<u64>> {
    let mut named = Vec::with_capacity(times.len());
    for (index, at_ms) in times.iter().copied().enumerate() {
        match std::fs::rename(dir.join(raw_still_name(index)), dir.join(still_name(at_ms))) {
            Ok(()) => named.push(at_ms),
            // A picture that could not be encoded has a line but no file.
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(StudioError::new(format!("Cannot name the stills: {error}"))),
        }
    }
    Ok(named)
}

/// Width and height in the header of a JPEG.
pub(super) fn jpeg_size(bytes: &[u8]) -> Option<(u32, u32)> {
    let number = |at: usize| Some(u32::from(u16::from_be_bytes([*bytes.get(at)?, *bytes.get(at + 1)?])));
    let mut at = 2;
    while *bytes.get(at)? == 0xFF {
        let marker = *bytes.get(at + 1)?;
        if (0xC0..=0xCF).contains(&marker) && ![0xC4, 0xC8, 0xCC].contains(&marker) {
            return Some((number(at + 7)?, number(at + 5)?));
        }
        at += 2 + number(at + 2)? as usize;
    }
    None
}

/// The size of the video as shown. Without ffprobe the probe does not know
/// that a phone video is turned, but its still is upright and tells.
pub(super) fn upright_size(probed: Option<(u32, u32)>, still: Option<(u32, u32)>) -> (u32, u32) {
    match (probed, still) {
        (Some((width, height)), Some((still_width, still_height))) => {
            let turned = (width > height && still_width < still_height)
                || (width < height && still_width > still_height);
            if turned {
                (height, width)
            } else {
                (width, height)
            }
        }
        (size, still) => size.or(still).unwrap_or((0, 0)),
    }
}

//! System audio: the sound the computer plays, recorded next to the screen.
//!
//! Windows only. WASAPI delivers it in loopback mode when an input stream is
//! opened on the default OUTPUT device (cpal does that for a render device).
//! macOS and Linux report the capability as off (`capture.rs`) and `start`
//! returns an error there, so the code compiles on every platform.
//!
//! The track is `system-audio.wav` in the project folder: 16 bit PCM,
//! stereo, at the device's own sample rate. Its time 0 is frame 0 of the
//! screen recording, so its `offsetMs` is 0, and paused stretches are left
//! out exactly as the screen segments leave them out:
//! - `open_span(instant, base_ms)` when a screen segment has its first frame
//!   (the same instant the cursor tracker gets),
//! - `close_span(duration_ms)` when the segment ended, with its real length.
//!   The track is padded with silence or cut back to that length, so every
//!   span starts on the frame its screen segment starts on.
//!
//! WASAPI loopback delivers nothing while nothing plays. The writer fills
//! those gaps with silence from the clock, so the track stays in sync.
//!
//! Threads: cpal calls back on its own audio thread; the callback only
//! converts samples and sends them over a channel. One writer thread per
//! recording owns the stream and the file. Nothing here blocks the recorder:
//! `open_span` and `close_span` only send a message. `start`, `finish` and
//! `discard` wait for the writer (at most a few seconds) and are called
//! from `spawn_blocking`.
//!
//! When the playback device is unplugged or changed, the track ends there,
//! the recording goes on, and `on_lost` gets a sentence for the user.

use std::collections::VecDeque;
use std::fs::{File, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use super::media::AudioTrackSource;

mod writer;
use writer::run_writer;

/// File name of the track inside the project folder.
pub const SYSTEM_AUDIO_FILE: &str = "system-audio.wav";
/// Event with a plain sentence when system audio stopped during a recording.
pub const SYSTEM_AUDIO_LOST_EVENT: &str = "studio-system-audio-lost";

/// The sentence for the user when the playback device went away.
pub const DEVICE_LOST_MESSAGE: &str = "System audio stopped because the playback device was unplugged or changed. The screen recording goes on, and the sound up to that moment is kept.";

pub const WAV_HEADER_LEN: u64 = 44;
/// The track is always stereo; other layouts are mixed down.
pub const OUT_CHANNELS: u16 = 2;
const BYTES_PER_SAMPLE: u16 = 2;
/// Bytes of one stereo 16 bit frame.
pub const BLOCK_ALIGN: u64 = (OUT_CHANNELS * BYTES_PER_SAMPLE) as u64;

/// A packet that starts or ends this close to where the track is, is
/// appended as it is. Larger gaps get silence, larger overlaps are cut.
const TOLERANCE_MS: f64 = 20.0;
/// Silence is filled only up to this far behind now, so a packet that is
/// still on its way finds its place free.
const LATE_MARGIN: Duration = Duration::from_millis(250);
/// Packets kept while no span is open; a span opens for an instant in the
/// past (the first frame is known only after ffmpeg reports it).
const PREROLL: Duration = Duration::from_secs(3);
const TICK: Duration = Duration::from_millis(100);
/// How often the WAV header is brought up to date, so a crash leaves a
/// readable file.
const HEADER_EVERY: Duration = Duration::from_secs(2);
const START_TIMEOUT: Duration = Duration::from_secs(8);
const STOP_TIMEOUT: Duration = Duration::from_secs(10);

// ---------------------------------------------------------------------------
// Pure parts (tested in `system_audio_tests.rs`)
// ---------------------------------------------------------------------------

/// The 44 byte header of a PCM WAV file with `data_bytes` of samples.
pub fn wav_header(sample_rate: u32, channels: u16, bits_per_sample: u16, data_bytes: u32) -> [u8; 44] {
    let block_align = channels.saturating_mul(bits_per_sample / 8);
    let byte_rate = sample_rate.saturating_mul(u32::from(block_align));
    let riff_size = data_bytes.saturating_add(36);
    let mut header = [0u8; 44];
    header[0..4].copy_from_slice(b"RIFF");
    header[4..8].copy_from_slice(&riff_size.to_le_bytes());
    header[8..12].copy_from_slice(b"WAVE");
    header[12..16].copy_from_slice(b"fmt ");
    header[16..20].copy_from_slice(&16u32.to_le_bytes());
    // 1 = integer PCM.
    header[20..22].copy_from_slice(&1u16.to_le_bytes());
    header[22..24].copy_from_slice(&channels.to_le_bytes());
    header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    header[28..32].copy_from_slice(&byte_rate.to_le_bytes());
    header[32..34].copy_from_slice(&block_align.to_le_bytes());
    header[34..36].copy_from_slice(&bits_per_sample.to_le_bytes());
    header[36..40].copy_from_slice(b"data");
    header[40..44].copy_from_slice(&data_bytes.to_le_bytes());
    header
}

/// The most stereo frames one WAV file can hold (its sizes are 32 bit).
pub fn max_frames() -> u64 {
    (u64::from(u32::MAX) - 36) / BLOCK_ALIGN
}

/// Size of the data chunk for `frames` stereo frames, capped at what fits.
pub fn data_bytes_for(frames: u64) -> u32 {
    let bytes = frames.min(max_frames()) * BLOCK_ALIGN;
    u32::try_from(bytes).unwrap_or(u32::MAX)
}

/// A float sample (-1.0 to 1.0) as 16 bit PCM. Out of range values are
/// clipped and NaN is silence.
pub fn f32_to_i16(sample: f32) -> i16 {
    if sample.is_nan() {
        return 0;
    }
    let clamped = sample.clamp(-1.0, 1.0);
    (clamped * 32767.0).round() as i16
}

/// One frame of any channel count as stereo. Mono is copied to both sides;
/// for 3 channels and more, front left and right get the centre channel
/// (index 2) at -3 dB, the usual layout order of WASAPI mix formats.
pub fn downmix_to_stereo(frame: &[f32]) -> (f32, f32) {
    match frame.len() {
        0 => (0.0, 0.0),
        1 => (frame[0], frame[0]),
        2 => (frame[0], frame[1]),
        _ => {
            let centre = frame[2] * std::f32::consts::FRAC_1_SQRT_2;
            (frame[0] + centre, frame[1] + centre)
        }
    }
}

/// Interleaved float samples with `channels` channels, appended to `out` as
/// interleaved stereo 16 bit samples. A trailing partial frame is dropped.
pub fn append_stereo_i16(samples: &[f32], channels: u16, out: &mut Vec<i16>) {
    let channels = usize::from(channels.max(1));
    out.reserve(samples.len() / channels * 2);
    for frame in samples.chunks_exact(channels) {
        let (left, right) = downmix_to_stereo(frame);
        out.push(f32_to_i16(left));
        out.push(f32_to_i16(right));
    }
}

/// Frames in `ms` milliseconds at `rate`, rounded to the nearest frame.
pub fn frames_for_ms(ms: f64, rate: u32) -> u64 {
    if !ms.is_finite() || ms <= 0.0 {
        return 0;
    }
    (ms * f64::from(rate) / 1000.0).round() as u64
}

/// Milliseconds of `frames` frames at `rate`.
pub fn ms_for_frames(frames: u64, rate: u32) -> f64 {
    if rate == 0 {
        return 0.0;
    }
    frames as f64 * 1000.0 / f64::from(rate)
}

/// Frames in a signed span of nanoseconds, rounded to the nearest frame.
pub fn frames_for_nanos(nanos: i128, rate: u32) -> i64 {
    let scaled = nanos * i128::from(rate);
    let frames = (scaled + 500_000_000).div_euclid(1_000_000_000);
    i64::try_from(frames).unwrap_or(if frames < 0 { i64::MIN } else { i64::MAX })
}

/// Signed nanoseconds from `origin` to `at`.
pub fn signed_nanos(at: Instant, origin: Instant) -> i128 {
    if at >= origin {
        at.duration_since(origin).as_nanos() as i128
    } else {
        -(origin.duration_since(at).as_nanos() as i128)
    }
}

/// Where a packet goes in the track.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Placement {
    /// Frames of silence to write before the packet.
    pub silence_frames: u64,
    /// Frames to drop from the start of the packet (they are already covered).
    pub skip_frames: u64,
}

/// Places a packet of `packet_frames` frames whose first frame belongs at
/// track frame `packet_start` (negative: before the track) when `written`
/// frames are in the track. Within `tolerance` frames the packet is appended
/// as it is, so timestamp jitter never makes clicks.
pub fn place_packet(written: u64, packet_start: i64, packet_frames: u64, tolerance: u64) -> Placement {
    let written_i = i128::from(written);
    let start = i128::from(packet_start);
    let end = start + i128::from(packet_frames);
    if end <= written_i - i128::from(tolerance) || end <= 0 {
        return Placement {
            silence_frames: 0,
            skip_frames: packet_frames,
        };
    }
    if start > written_i + i128::from(tolerance) {
        return Placement {
            silence_frames: (start - written_i) as u64,
            skip_frames: 0,
        };
    }
    if start < written_i - i128::from(tolerance) || start < 0 {
        let skip = (written_i - start).max(-start).clamp(0, i128::from(packet_frames));
        return Placement {
            silence_frames: 0,
            skip_frames: skip as u64,
        };
    }
    Placement {
        silence_frames: 0,
        skip_frames: 0,
    }
}

/// Frames of silence to add so the track reaches `target` (a position the
/// clock says must be covered by now), or 0 within the tolerance.
pub fn silence_to_fill(written: u64, target: i64, tolerance: u64) -> u64 {
    let target = i128::from(target);
    let written_i = i128::from(written);
    if target > written_i + i128::from(tolerance) {
        (target - written_i) as u64
    } else {
        0
    }
}

/// What makes the track exactly `end` frames long when a span closes or opens.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Align {
    Exact,
    /// Append this many frames of silence.
    Pad(u64),
    /// Cut the track back to this many frames.
    Truncate(u64),
}

pub fn align_to(written: u64, end: u64) -> Align {
    match written.cmp(&end) {
        std::cmp::Ordering::Equal => Align::Exact,
        std::cmp::Ordering::Less => Align::Pad(end - written),
        std::cmp::Ordering::Greater => Align::Truncate(end),
    }
}

/// The track as the project stores it, or None when it holds no sound time.
/// Its time 0 is frame 0 of the screen recording, so the offset is 0.
pub fn track_source(frames: u64, rate: u32) -> Option<AudioTrackSource> {
    if frames == 0 || rate == 0 {
        return None;
    }
    Some(AudioTrackSource {
        path: SYSTEM_AUDIO_FILE.to_string(),
        duration_ms: ms_for_frames(frames, rate).round(),
        offset_ms: 0.0,
    })
}

// ---------------------------------------------------------------------------
// Messages between the callback, the recorder and the writer thread
// ---------------------------------------------------------------------------

/// Converted samples of one callback: interleaved stereo 16 bit.
pub struct Packet {
    /// When the first frame was captured, on the `Instant` clock.
    pub capture: Instant,
    pub samples: Vec<i16>,
}

impl Packet {
    fn frames(&self) -> u64 {
        (self.samples.len() / usize::from(OUT_CHANNELS)) as u64
    }
}

pub enum Msg {
    Packet(Packet),
    OpenSpan { start: Instant, base_ms: f64 },
    CloseSpan { duration_ms: f64 },
    Lost,
    Finish(Sender<FinishedTrack>),
    Discard(Sender<()>),
}

/// What the writer leaves when it ends.
pub struct FinishedTrack {
    pub frames: u64,
    pub rate: u32,
    /// Why the track ended early, when it did.
    pub note: Option<String>,
}

/// What `finish` hands to the recording result.
pub struct SystemAudioOutcome {
    pub track: Option<AudioTrackSource>,
    /// A sentence for the user when the track is missing or ended early.
    pub warning: Option<String>,
}

// ---------------------------------------------------------------------------
// The loopback stream (Windows) and its stand-in elsewhere
// ---------------------------------------------------------------------------

#[cfg(target_os = "windows")]
#[path = "system_audio/loopback.rs"]
mod loopback;

#[cfg(not(target_os = "windows"))]
mod loopback {
    use std::sync::mpsc::Sender;

    use super::Msg;

    pub struct Stream;

    pub fn open(_tx: Sender<Msg>) -> Result<(Stream, u32), String> {
        Err("System audio can be recorded on Windows only.".to_string())
    }
}

// ---------------------------------------------------------------------------
// The handle the recorder keeps
// ---------------------------------------------------------------------------

/// System audio capture of one recording.
pub struct SystemAudioCapture {
    tx: Sender<Msg>,
    thread: Option<JoinHandle<()>>,
}

impl SystemAudioCapture {
    /// Opens loopback capture and creates `path` (a new file in the project
    /// folder). Blocks until the device is open, at most a few seconds:
    /// call it from `spawn_blocking`. `on_lost` is called from the writer
    /// thread with a sentence for the user when the track ends early.
    pub fn start(path: PathBuf, on_lost: Box<dyn Fn(String) + Send>) -> Result<Self, String> {
        let (tx, rx) = mpsc::channel::<Msg>();
        let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
        let writer_tx = tx.clone();
        let thread = std::thread::Builder::new()
            .name("studio-system-audio".to_string())
            .spawn(move || run_writer(path, writer_tx, rx, ready_tx, on_lost))
            .map_err(|e| format!("System audio could not start a thread: {e}"))?;
        match ready_rx.recv_timeout(START_TIMEOUT) {
            Ok(Ok(())) => Ok(Self {
                tx,
                thread: Some(thread),
            }),
            Ok(Err(message)) => {
                let _ = thread.join();
                Err(message)
            }
            Err(_) => {
                // The device did not answer. The thread ends by itself once it
                // does and finds this handle gone.
                Err("The playback device did not answer, so system audio is not recorded.".to_string())
            }
        }
    }

    /// A screen segment has its first frame at `start`; `base_ms` is the
    /// length of the segments before it.
    pub fn open_span(&self, start: Instant, base_ms: f64) {
        let _ = self.tx.send(Msg::OpenSpan { start, base_ms });
    }

    /// The running screen segment ended and is `duration_ms` long.
    pub fn close_span(&self, duration_ms: f64) {
        let _ = self.tx.send(Msg::CloseSpan { duration_ms });
    }

    /// Stops the capture and returns the finished track. Blocking.
    pub fn finish(mut self) -> SystemAudioOutcome {
        let (reply_tx, reply_rx) = mpsc::channel();
        let sent = self.tx.send(Msg::Finish(reply_tx)).is_ok();
        let finished = if sent {
            reply_rx.recv_timeout(STOP_TIMEOUT).ok()
        } else {
            None
        };
        if let Some(thread) = self.thread.take() {
            if finished.is_some() {
                let _ = thread.join();
            }
        }
        match finished {
            Some(track) => SystemAudioOutcome {
                track: track_source(track.frames, track.rate),
                warning: track.note,
            },
            None => SystemAudioOutcome {
                track: None,
                warning: Some("System audio could not be saved: its writer did not answer.".to_string()),
            },
        }
    }

    /// Stops the capture and deletes the file. Blocking.
    pub fn discard(mut self) {
        let (reply_tx, reply_rx) = mpsc::channel();
        if self.tx.send(Msg::Discard(reply_tx)).is_ok() && reply_rx.recv_timeout(STOP_TIMEOUT).is_ok() {
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
        }
    }
}

impl Drop for SystemAudioCapture {
    /// A capture dropped without `finish` or `discard` (an early return or a
    /// panic in the recorder) still ends: the writer closes the file and the
    /// stream, so no device stays open.
    fn drop(&mut self) {
        if self.thread.take().is_some() {
            let (reply_tx, _reply_rx) = mpsc::channel();
            let _ = self.tx.send(Msg::Finish(reply_tx));
        }
    }
}

#[cfg(test)]
#[path = "system_audio_tests.rs"]
mod tests;

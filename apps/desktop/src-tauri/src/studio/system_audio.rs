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
mod loopback {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::Sender;
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{Data, ErrorKind, FromSample, InputCallbackInfo, SampleFormat, SizedSample};

    use super::{append_stereo_i16, Msg, Packet};

    /// Keeps the cpal stream alive; dropping it stops the capture.
    pub struct Stream {
        _stream: cpal::Stream,
    }

    fn to_f32<T>(data: &Data) -> Option<Vec<f32>>
    where
        T: SizedSample,
        f32: FromSample<T>,
    {
        let slice = data.as_slice::<T>()?;
        Some(slice.iter().map(|sample| <f32 as FromSample<T>>::from_sample_(*sample)).collect())
    }

    fn samples_as_f32(data: &Data) -> Option<Vec<f32>> {
        match data.sample_format() {
            SampleFormat::F32 => data.as_slice::<f32>().map(<[f32]>::to_vec),
            SampleFormat::F64 => to_f32::<f64>(data),
            SampleFormat::I16 => to_f32::<i16>(data),
            SampleFormat::I32 => to_f32::<i32>(data),
            SampleFormat::U16 => to_f32::<u16>(data),
            SampleFormat::U8 => to_f32::<u8>(data),
            SampleFormat::I8 => to_f32::<i8>(data),
            _ => None,
        }
    }

    /// Opens loopback capture on the default output device and starts it.
    /// Returns the stream and the sample rate of the track.
    pub fn open(tx: Sender<Msg>) -> Result<(Stream, u32), String> {
        let host = cpal::default_host();
        let device = host.default_output_device().ok_or_else(|| {
            "No playback device was found, so there is no system audio to record.".to_string()
        })?;
        let supported = device
            .default_output_config()
            .map_err(|e| format!("The playback device did not report its format: {e}"))?;
        let sample_format = supported.sample_format();
        let config = supported.config();
        let channels = config.channels;
        let rate = config.sample_rate;

        let data_tx = tx.clone();
        let on_data = move |data: &Data, info: &InputCallbackInfo| {
            // Map cpal's capture time onto the `Instant` clock the recorder
            // uses: now, minus how long ago the first frame was captured.
            let now = Instant::now();
            let stamp = info.timestamp();
            let delay = stamp.callback.duration_since(stamp.capture);
            let capture = now.checked_sub(delay).unwrap_or(now);
            let Some(floats) = samples_as_f32(data) else {
                return;
            };
            let mut samples = Vec::new();
            append_stereo_i16(&floats, channels, &mut samples);
            if samples.is_empty() {
                return;
            }
            let _ = data_tx.send(Msg::Packet(Packet { capture, samples }));
        };

        let lost_sent = Arc::new(AtomicBool::new(false));
        let error_tx = tx;
        let on_error = move |error: cpal::Error| {
            // A glitch or a reroute that cpal handled is not the end.
            if matches!(error.kind(), ErrorKind::Xrun | ErrorKind::DeviceChanged) {
                return;
            }
            if !lost_sent.swap(true, Ordering::SeqCst) {
                let _ = error_tx.send(Msg::Lost);
            }
        };

        let stream = device
            .build_input_stream_raw(
                config,
                sample_format,
                on_data,
                on_error,
                Some(Duration::from_secs(5)),
            )
            .map_err(|e| format!("System audio could not be opened: {e}"))?;
        stream
            .play()
            .map_err(|e| format!("System audio could not be started: {e}"))?;
        Ok((Stream { _stream: stream }, rate))
    }
}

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
// The writer
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct Span {
    start: Instant,
    base: u64,
}

struct Writer {
    file: File,
    rate: u32,
    written: u64,
    span: Option<Span>,
    preroll: VecDeque<Packet>,
    note: Option<String>,
    /// True once the track has ended (device lost or file full).
    ended: bool,
    header_frames: u64,
}

impl Writer {
    fn tolerance(&self) -> u64 {
        frames_for_ms(TOLERANCE_MS, self.rate)
    }

    fn position(&self, span: Span, at: Instant) -> i64 {
        let offset = frames_for_nanos(signed_nanos(at, span.start), self.rate);
        i64::try_from(span.base).unwrap_or(i64::MAX).saturating_add(offset)
    }

    fn room(&self) -> u64 {
        max_frames().saturating_sub(self.written)
    }

    fn end_track(&mut self, note: &str) {
        self.ended = true;
        self.span = None;
        if self.note.is_none() {
            self.note = Some(note.to_string());
        }
    }

    fn write_samples(&mut self, samples: &[i16]) -> std::io::Result<()> {
        let frames = (samples.len() / usize::from(OUT_CHANNELS)) as u64;
        let room = self.room();
        let take = frames.min(room);
        if take == 0 {
            self.end_track("System audio stopped because its file reached the 4 GB size limit of WAV files. The screen recording goes on.");
            return Ok(());
        }
        let count = take as usize * usize::from(OUT_CHANNELS);
        let mut bytes = Vec::with_capacity(count * 2);
        for sample in &samples[..count] {
            bytes.extend_from_slice(&sample.to_le_bytes());
        }
        self.file.write_all(&bytes)?;
        self.written += take;
        if take < frames {
            self.end_track("System audio stopped because its file reached the 4 GB size limit of WAV files. The screen recording goes on.");
        }
        Ok(())
    }

    fn write_silence(&mut self, frames: u64) -> std::io::Result<()> {
        let mut left = frames;
        // At most one second at a time, so a long gap needs no big buffer.
        let chunk = u64::from(self.rate.max(1));
        while left > 0 && !self.ended {
            let now = left.min(chunk);
            let zeros = vec![0i16; now as usize * usize::from(OUT_CHANNELS)];
            self.write_samples(&zeros)?;
            left -= now;
        }
        Ok(())
    }

    fn truncate(&mut self, frames: u64) -> std::io::Result<()> {
        self.file.flush()?;
        self.file.set_len(WAV_HEADER_LEN + frames * BLOCK_ALIGN)?;
        self.file.seek(SeekFrom::End(0))?;
        self.written = frames;
        Ok(())
    }

    fn align(&mut self, end: u64) -> std::io::Result<()> {
        match align_to(self.written, end) {
            Align::Exact => Ok(()),
            Align::Pad(frames) => self.write_silence(frames),
            Align::Truncate(frames) => self.truncate(frames),
        }
    }

    fn update_header(&mut self) -> std::io::Result<()> {
        let header = wav_header(self.rate, OUT_CHANNELS, BYTES_PER_SAMPLE * 8, data_bytes_for(self.written));
        self.file.flush()?;
        self.file.seek(SeekFrom::Start(0))?;
        self.file.write_all(&header)?;
        self.file.seek(SeekFrom::End(0))?;
        self.header_frames = self.written;
        Ok(())
    }

    fn place(&mut self, packet: &Packet) -> std::io::Result<()> {
        let Some(span) = self.span else {
            return Ok(());
        };
        let start = self.position(span, packet.capture);
        let placement = place_packet(self.written, start, packet.frames(), self.tolerance());
        if placement.skip_frames >= packet.frames() {
            return Ok(());
        }
        if placement.silence_frames > 0 {
            self.write_silence(placement.silence_frames)?;
        }
        let from = placement.skip_frames as usize * usize::from(OUT_CHANNELS);
        if !self.ended {
            self.write_samples(&packet.samples[from..])?;
        }
        Ok(())
    }

    fn on_packet(&mut self, packet: Packet) -> std::io::Result<()> {
        if self.ended {
            return Ok(());
        }
        if self.span.is_some() {
            return self.place(&packet);
        }
        let newest = packet.capture;
        self.preroll.push_back(packet);
        while let Some(front) = self.preroll.front() {
            if newest.saturating_duration_since(front.capture) > PREROLL {
                self.preroll.pop_front();
            } else {
                break;
            }
        }
        Ok(())
    }

    fn open_span(&mut self, start: Instant, base_ms: f64) -> std::io::Result<()> {
        if self.ended {
            return Ok(());
        }
        let base = frames_for_ms(base_ms, self.rate);
        self.align(base)?;
        self.span = Some(Span { start, base });
        // Packets that arrived before the span was known, from its start on.
        let waiting: Vec<Packet> = self.preroll.drain(..).collect();
        for packet in &waiting {
            self.place(packet)?;
        }
        Ok(())
    }

    fn close_span(&mut self, duration_ms: f64) -> std::io::Result<()> {
        let Some(span) = self.span.take() else {
            return Ok(());
        };
        if self.ended {
            return Ok(());
        }
        let end = span.base + frames_for_ms(duration_ms, self.rate);
        self.align(end)?;
        self.update_header()
    }

    /// Silence for the stretch the clock says has passed without sound.
    fn on_tick(&mut self, now: Instant) -> std::io::Result<()> {
        if self.ended {
            return Ok(());
        }
        if let Some(span) = self.span {
            let target = self.position(span, now.checked_sub(LATE_MARGIN).unwrap_or(now));
            let silence = silence_to_fill(self.written, target, self.tolerance());
            if silence > 0 {
                self.write_silence(silence)?;
            }
        }
        Ok(())
    }

    /// The device went away: the track ends at this moment.
    fn on_lost(&mut self, now: Instant) -> std::io::Result<()> {
        if self.ended {
            return Ok(());
        }
        if let Some(span) = self.span {
            let target = self.position(span, now);
            let silence = silence_to_fill(self.written, target, 0);
            if silence > 0 {
                self.write_silence(silence)?;
            }
        }
        self.end_track(DEVICE_LOST_MESSAGE);
        self.update_header()
    }
}

fn create_wav(path: &Path, rate: u32) -> Result<File, String> {
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| format!("The system audio file could not be created: {e}"))?;
    file.write_all(&wav_header(rate, OUT_CHANNELS, BYTES_PER_SAMPLE * 8, 0))
        .map_err(|e| format!("The system audio file could not be written: {e}"))?;
    Ok(file)
}

/// The writer thread: opens the device, reports the outcome on `ready`,
/// then writes until `Finish` or `Discard`.
fn run_writer(
    path: PathBuf,
    tx: Sender<Msg>,
    rx: Receiver<Msg>,
    ready: Sender<Result<(), String>>,
    on_lost: Box<dyn Fn(String) + Send>,
) {
    let (stream, rate) = match loopback::open(tx) {
        Ok(opened) => opened,
        Err(message) => {
            let _ = ready.send(Err(message));
            return;
        }
    };
    let file = match create_wav(&path, rate) {
        Ok(file) => file,
        Err(message) => {
            drop(stream);
            let _ = ready.send(Err(message));
            return;
        }
    };
    if ready.send(Ok(())).is_err() {
        // `start` gave up waiting: nobody will ever stop this capture.
        drop(stream);
        drop(file);
        let _ = std::fs::remove_file(&path);
        return;
    }

    let mut stream = Some(stream);
    let mut writer = Writer {
        file,
        rate,
        written: 0,
        span: None,
        preroll: VecDeque::new(),
        note: None,
        ended: false,
        header_frames: 0,
    };
    let mut last_header = Instant::now();
    let fail_note = |error: std::io::Error| {
        format!("System audio stopped because its file could not be written: {error}. The screen recording goes on.")
    };

    loop {
        let message = rx.recv_timeout(TICK);
        let step = match message {
            Ok(Msg::Packet(packet)) => writer.on_packet(packet),
            Ok(Msg::OpenSpan { start, base_ms }) => writer.open_span(start, base_ms),
            Ok(Msg::CloseSpan { duration_ms }) => writer.close_span(duration_ms),
            Ok(Msg::Lost) => {
                stream = None;
                let was_ended = writer.ended;
                let step = writer.on_lost(Instant::now());
                if !was_ended {
                    on_lost(DEVICE_LOST_MESSAGE.to_string());
                }
                step
            }
            Ok(Msg::Finish(reply)) => {
                drop(stream.take());
                let _ = writer.update_header();
                let _ = writer.file.flush();
                let frames = writer.written;
                let note = writer.note.take();
                drop(writer);
                if frames == 0 {
                    let _ = std::fs::remove_file(&path);
                }
                let _ = reply.send(FinishedTrack { frames, rate, note });
                return;
            }
            Ok(Msg::Discard(reply)) => {
                drop(stream.take());
                drop(writer);
                let _ = std::fs::remove_file(&path);
                let _ = reply.send(());
                return;
            }
            Err(RecvTimeoutError::Timeout) => writer.on_tick(Instant::now()),
            Err(RecvTimeoutError::Disconnected) => {
                // The capture handle was dropped without finish: keep a
                // readable file.
                drop(stream.take());
                let _ = writer.update_header();
                return;
            }
        };
        if let Err(error) = step {
            stream = None;
            if !writer.ended {
                let note = fail_note(error);
                writer.end_track(&note);
                on_lost(note);
            }
        }
        if writer.written != writer.header_frames && last_header.elapsed() >= HEADER_EVERY {
            last_header = Instant::now();
            let _ = writer.update_header();
        }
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

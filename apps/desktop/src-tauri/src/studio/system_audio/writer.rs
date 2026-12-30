//! The writer thread: puts the packets of the device into the WAV file, in time.

use super::*;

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
pub(super) fn run_writer(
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

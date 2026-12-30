//! Audio peaks for the timeline waveform.

use super::*;

/// Collects the largest sample of every 10 ms window.
pub(super) struct PeakWindows {
    windows: Vec<u16>,
    peak: u16,
    filled: usize,
}

impl PeakWindows {
    pub(super) fn new() -> Self {
        Self {
            windows: Vec::new(),
            peak: 0,
            filled: 0,
        }
    }

    pub(super) fn push(&mut self, sample: i16) {
        self.peak = self.peak.max(sample.unsigned_abs());
        self.filled += 1;
        if self.filled >= PEAK_WINDOW {
            self.windows.push(self.peak);
            self.peak = 0;
            self.filled = 0;
        }
    }

    pub(super) fn finish(mut self) -> Vec<u16> {
        if self.filled > 0 {
            self.windows.push(self.peak);
        }
        self.windows
    }

    pub(super) fn is_full(&self) -> bool {
        self.windows.len() >= MAX_PEAK_WINDOWS
    }
}

/// Reads mono 16-bit samples from ffmpeg's stdout until it closes.
pub(super) async fn read_peak_windows(stdout: &mut tokio::process::ChildStdout) -> Vec<u16> {
    let mut collected = PeakWindows::new();
    let mut buffer = vec![0u8; 64 * 1024];
    // A sample can be split across two reads: its first byte waits here.
    let mut carry: Option<u8> = None;
    loop {
        let count = match stdout.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(count) => count,
        };
        let mut index = 0usize;
        if let Some(low) = carry.take() {
            collected.push(i16::from_le_bytes([low, buffer[0]]));
            index = 1;
        }
        while index + 1 < count {
            collected.push(i16::from_le_bytes([buffer[index], buffer[index + 1]]));
            index += 2;
        }
        if index < count {
            carry = Some(buffer[index]);
        }
        if collected.is_full() {
            break;
        }
    }
    collected.finish()
}

#[tauri::command]
pub async fn studio_audio_peaks(
    app: AppHandle,
    state: State<'_, StudioState>,
    args: AudioPeaksArgs,
) -> StudioResult<Vec<f32>> {
    let file = require_readable_file(&app, &args.path)?;
    if !args.buckets.is_finite() || args.buckets < 1.0 {
        return Err(StudioError::new(
            "The number of waveform buckets is not valid.",
        ));
    }
    let buckets = (args.buckets.round() as usize).clamp(1, MAX_BUCKETS);
    let binary = ffmpeg::require_ready(&app, &state.ffmpeg).await?;

    // Decode the first audio stream to mono, 8 kHz, 16-bit, through a pipe.
    let mut cmd = ffmpeg_command(&binary.path, StdinMode::Closed);
    cmd.args(["-loglevel", "error", "-i"]);
    cmd.arg(&file);
    cmd.args(["-vn", "-sn", "-dn", "-map", "0:a:0", "-ac", "1", "-ar"]);
    cmd.arg(PEAK_SAMPLE_RATE.to_string());
    cmd.args(["-c:a", "pcm_s16le", "-f", "s16le", "pipe:1"]);
    let mut child = cmd
        .spawn()
        .map_err(|e| StudioError::new(format!("ffmpeg could not be started: {e}")))?;
    ffmpeg::adopt_child(&child);
    let tail = StderrTail::default();
    if let Some(pipe) = child.stderr.take() {
        ffmpeg::drain_stderr(pipe, tail.clone());
    }
    let Some(mut stdout) = child.stdout.take() else {
        return Err(StudioError::new(
            "ffmpeg was started without an output pipe.",
        ));
    };

    let read = tokio::time::timeout(PEAKS_TIMEOUT, read_peak_windows(&mut stdout)).await;
    drop(stdout);
    let windows = match read {
        Ok(windows) => windows,
        Err(_) => {
            let _ = child.kill().await;
            return Err(StudioError::new(
                "Reading the audio took too long and was stopped.",
            ));
        }
    };
    // ffmpeg has ended or, past eight hours of audio, is stopped here.
    if tokio::time::timeout(Duration::from_secs(5), child.wait())
        .await
        .is_err()
    {
        let _ = child.kill().await;
    }

    // A file without sound gives no samples: no peaks, no waveform.
    if windows.is_empty() {
        return Ok(Vec::new());
    }
    let total = windows.len();
    let mut peaks: Vec<f32> = Vec::with_capacity(buckets);
    for bucket in 0..buckets {
        let start = bucket * total / buckets;
        let end = ((bucket + 1) * total / buckets).max(start + 1).min(total);
        let peak = if start < total {
            windows[start..end].iter().copied().max().unwrap_or(0)
        } else {
            0
        };
        let value = (peak as f32 / 32768.0).min(1.0);
        peaks.push((value * 10_000.0).round() / 10_000.0);
    }
    Ok(peaks)
}

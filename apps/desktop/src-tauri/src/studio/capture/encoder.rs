//! The H.264 encoder: which one this computer has, and its arguments.

use super::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum EncoderKind {
    Nvenc,
    Qsv,
    Amf,
    VideoToolbox,
    X264,
}

/// The H.264 encoder of a recording and which of its two option sets is used.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Encoder {
    pub kind: EncoderKind,
    /// True when the full option set of a hardware encoder failed its test
    /// encode (an option this ffmpeg or driver does not know) and the lean
    /// set passed: only the encoder name and a bitrate. Never true for libx264.
    pub lean: bool,
}

impl Encoder {
    /// libx264, the encoder every full ffmpeg build has.
    pub(crate) const SOFTWARE: Encoder = Encoder {
        kind: EncoderKind::X264,
        lean: false,
    };

    pub(crate) fn is_hardware(self) -> bool {
        self.kind != EncoderKind::X264
    }

    /// The name ffmpeg knows the encoder by.
    pub(crate) fn name(self) -> &'static str {
        match self.kind {
            EncoderKind::Nvenc => "h264_nvenc",
            EncoderKind::Qsv => "h264_qsv",
            EncoderKind::Amf => "h264_amf",
            EncoderKind::VideoToolbox => "h264_videotoolbox",
            EncoderKind::X264 => "libx264",
        }
    }

    pub(crate) fn pixel_format(self) -> &'static str {
        match self.kind {
            EncoderKind::Qsv => "nv12",
            _ => "yuv420p",
        }
    }

    /// A generous bitrate that follows the pixel rate, for encoders or option
    /// sets without a constant-quality mode.
    pub(super) fn bitrate_for(width: u32, height: u32, fps: u32) -> u64 {
        let pixels_per_second = width as u64 * height as u64 * fps as u64;
        (pixels_per_second / 10).clamp(8_000_000, 60_000_000)
    }

    /// Encoder options for a live recording: constant quality where the
    /// encoder has it, no B-frames, a keyframe every 30 frames (fast seeking
    /// in the editor), and as little output delay as the encoder allows,
    /// because the start time of the recording is derived from the moment
    /// ffmpeg reports its first written frame.
    pub(crate) fn record_args(self, width: u32, height: u32, fps: u32) -> Vec<String> {
        let mut args = if self.lean && self.is_hardware() {
            // The lean set: nothing but the encoder and a bitrate.
            let mut list = strings(&["-c:v", self.name(), "-b:v"]);
            list.push(Self::bitrate_for(width, height, fps).to_string());
            list
        } else {
            match self.kind {
                EncoderKind::X264 => strings(&[
                    "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-crf", "18",
                ]),
                EncoderKind::Nvenc => strings(&[
                    "-c:v", "h264_nvenc", "-rc", "constqp", "-qp", "20", "-delay", "0",
                ]),
                EncoderKind::Qsv => strings(&[
                    "-c:v", "h264_qsv", "-global_quality", "20", "-async_depth", "1",
                ]),
                EncoderKind::Amf => strings(&[
                    "-c:v", "h264_amf", "-rc", "cqp", "-qp_i", "20", "-qp_p", "22",
                ]),
                EncoderKind::VideoToolbox => {
                    // VideoToolbox has no constant-quality mode on every Mac,
                    // so a bitrate is used here too.
                    let mut list = strings(&["-c:v", "h264_videotoolbox", "-realtime", "1", "-b:v"]);
                    list.push(Self::bitrate_for(width, height, fps).to_string());
                    list
                }
            }
        };
        args.extend(self.common_args());
        args
    }

    /// Encoder options for work that is not live (import, camera track).
    pub(crate) fn transcode_args(self, width: u32, height: u32, fps: u32) -> Vec<String> {
        match self.kind {
            EncoderKind::X264 => {
                let mut args = strings(&["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"]);
                args.extend(self.common_args());
                args
            }
            _ => self.record_args(width, height, fps),
        }
    }

    pub(super) fn common_args(self) -> Vec<String> {
        strings(&[
            "-pix_fmt",
            self.pixel_format(),
            "-g",
            "30",
            "-bf",
            "0",
            "-colorspace",
            "bt709",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            "-color_range",
            "tv",
        ])
    }
}

pub(super) fn hardware_candidates() -> &'static [EncoderKind] {
    if cfg!(target_os = "windows") {
        &[EncoderKind::Nvenc, EncoderKind::Qsv, EncoderKind::Amf]
    } else if cfg!(target_os = "macos") {
        &[EncoderKind::VideoToolbox]
    } else {
        // h264_vaapi is not tried in v1.
        &[]
    }
}

/// The encoder that works with a given ffmpeg binary, found once per binary
/// and app run with a one-frame test encode and kept in memory.
pub struct EncoderCache(Mutex<HashMap<PathBuf, Encoder>>);

impl EncoderCache {
    pub fn new() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

impl Default for EncoderCache {
    fn default() -> Self {
        Self::new()
    }
}

/// Encodes one black 640x360 frame with the exact options a recording uses,
/// the constant frame rate output options included (`-fps_mode cfr -r 30`).
/// A missing encoder, a missing GPU or driver, or an option this ffmpeg does
/// not know all end in a failed exit, and the next candidate is tried.
pub(super) async fn probe_encoder(ffmpeg: &Path, encoder: Encoder) -> bool {
    let mut cmd = ffmpeg_command(ffmpeg, StdinMode::Closed);
    cmd.args([
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=640x360:r=30",
        "-vf",
    ]);
    cmd.arg(format!("format={}", encoder.pixel_format()));
    cmd.arg("-an");
    cmd.args(encoder.record_args(640, 360, 30));
    cmd.args(["-fps_mode", "cfr", "-r", "30", "-frames:v", "1", "-f", "null", "-"]);
    // Hardware encoders can take seconds to start on a busy PC.
    match run_to_end(cmd, Duration::from_secs(15)).await {
        Ok(done) => done.success,
        Err(_) => false,
    }
}

/// The encoder for recordings made with this ffmpeg. Each hardware encoder
/// of the platform is tried with its full option set, then with its lean set
/// (encoder name and bitrate only), before the next one; libx264 is the
/// fallback. The answer is kept for the life of the app.
pub(crate) async fn choose_encoder(cache: &EncoderCache, ffmpeg: &Path) -> StudioResult<Encoder> {
    let cached = lock(&cache.0).get(ffmpeg).copied();
    if let Some(encoder) = cached {
        return Ok(encoder);
    }
    let mut chosen: Option<Encoder> = None;
    'candidates: for kind in hardware_candidates() {
        for lean in [false, true] {
            let candidate = Encoder { kind: *kind, lean };
            if probe_encoder(ffmpeg, candidate).await {
                chosen = Some(candidate);
                break 'candidates;
            }
        }
    }
    let encoder = match chosen {
        Some(encoder) => encoder,
        None => {
            if !probe_encoder(ffmpeg, Encoder::SOFTWARE).await {
                return Err(StudioError::new(
                    "This ffmpeg has no usable H.264 encoder (libx264 is missing). Use a full ffmpeg build.",
                ));
            }
            Encoder::SOFTWARE
        }
    };
    lock(&cache.0).insert(ffmpeg.to_path_buf(), encoder);
    Ok(encoder)
}

//! The ffmpeg filter graph of an export's sound: every kept piece is cut,
//! sped up (pitch kept), faded, set to its volume, delayed to its place and
//! mixed. Built from numbers and fixed words only.

use std::fmt::Write as _;

use super::MIX_SAMPLE_RATE;

/// One kept piece of sound, checked.
#[derive(Clone)]
pub(super) struct AudioPiece {
    /// Index into the list of distinct audio files.
    pub(super) input: usize,
    pub(super) start_s: f64,
    pub(super) end_s: f64,
    /// Where the piece starts in the export, in samples at `MIX_SAMPLE_RATE`.
    pub(super) delay_samples: u64,
    pub(super) speed: f64,
    pub(super) gain: f64,
    /// Fades in output seconds, each at most the piece's output length.
    pub(super) fade_in_s: f64,
    pub(super) fade_out_s: f64,
}

/// `atempo` factors that multiply to `speed`, each inside 0.5 to 2.
pub(super) fn atempo_chain(speed: f64) -> Vec<f64> {
    let mut factors: Vec<f64> = Vec::new();
    let mut rest = speed;
    while rest > 2.0 + 1e-9 && factors.len() < 8 {
        factors.push(2.0);
        rest /= 2.0;
    }
    while rest < 0.5 - 1e-9 && factors.len() < 8 {
        factors.push(0.5);
        rest /= 0.5;
    }
    if (rest - 1.0).abs() > 1e-6 {
        factors.push(rest.clamp(0.5, 2.0));
    }
    factors
}

/// The filter graph that cuts, speeds up, places and mixes the pieces.
/// Input 0 of ffmpeg is the video, so audio file `i` is input `i + 1`. The
/// graph is built from numbers and fixed words only. Its output pad is
/// `[aout]`, exactly as long as the export.
pub(super) fn build_audio_graph(pieces: &[AudioPiece], input_count: usize, duration_s: f64) -> String {
    let mut graph = mixed_pieces(pieces, input_count, 1);
    let _ = write!(graph, "apad=whole_dur={duration_s:.6},atrim=end={duration_s:.6}[aout]");
    graph
}

/// The same for one group of a long export (`export/sound.rs`): there is no
/// video, so audio file `i` is input `i`, and the sound ends with the last
/// piece, at most after `samples`.
pub(super) fn build_group_graph(pieces: &[AudioPiece], input_count: usize, samples: u64) -> String {
    let mut graph = mixed_pieces(pieces, input_count, 0);
    let _ = write!(graph, "atrim=end_sample={samples}[aout]");
    graph
}

/// The graph up to the mix, open for one more filter. Audio file 0 is the
/// ffmpeg input `first_input`.
fn mixed_pieces(pieces: &[AudioPiece], input_count: usize, first_input: usize) -> String {
    let mut graph = String::with_capacity(pieces.len() * 200 + 128);
    let mut uses = vec![0usize; input_count];
    for piece in pieces {
        uses[piece.input] += 1;
    }
    // A stream can feed one filter only, so a file that several pieces are
    // cut from is split first. The file is still decoded once.
    for (input, count) in uses.iter().enumerate() {
        if *count > 1 {
            let _ = write!(graph, "[{}:a:0]asplit={}", input + first_input, count);
            for branch in 0..*count {
                let _ = write!(graph, "[s{input}_{branch}]");
            }
            graph.push(';');
        }
    }
    let mut next_branch = vec![0usize; input_count];
    for (index, piece) in pieces.iter().enumerate() {
        if uses[piece.input] > 1 {
            let _ = write!(graph, "[s{}_{}]", piece.input, next_branch[piece.input]);
            next_branch[piece.input] += 1;
        } else {
            let _ = write!(graph, "[{}:a:0]", piece.input + first_input);
        }
        let _ = write!(
            graph,
            "atrim=start={:.6}:end={:.6},asetpts=PTS-STARTPTS,\
             aformat=sample_fmts=fltp:sample_rates={}:channel_layouts=stereo",
            piece.start_s, piece.end_s, MIX_SAMPLE_RATE
        );
        // atempo changes the speed and keeps the pitch.
        for factor in atempo_chain(piece.speed) {
            let _ = write!(graph, ",atempo={factor:.6}");
        }
        // Fades run on the output clock: after atempo, before the delay.
        let length_s = (piece.end_s - piece.start_s) / piece.speed;
        if piece.fade_in_s > 0.0 {
            let _ = write!(graph, ",afade=t=in:st=0:d={:.6}", piece.fade_in_s.min(length_s));
        }
        if piece.fade_out_s > 0.0 {
            let fade = piece.fade_out_s.min(length_s);
            let _ = write!(graph, ",afade=t=out:st={:.6}:d={fade:.6}", (length_s - fade).max(0.0));
        }
        if (piece.gain - 1.0).abs() > 1e-6 {
            let _ = write!(graph, ",volume={:.4}", piece.gain);
        }
        if piece.delay_samples > 0 {
            // `S` is a count of samples; `all=1` delays every channel alike,
            // which ffmpeg does by emitting silence first, without a buffer.
            let _ = write!(graph, ",adelay={}S:all=1", piece.delay_samples);
        }
        let _ = write!(graph, "[a{index}];");
    }
    if pieces.len() == 1 {
        graph.push_str("[a0]");
    } else {
        for index in 0..pieces.len() {
            let _ = write!(graph, "[a{index}]");
        }
        // normalize=0: the pieces are summed as they are, not turned down
        // by the number of inputs.
        let _ = write!(
            graph,
            "amix=inputs={}:duration=longest:dropout_transition=0:normalize=0,",
            pieces.len()
        );
    }
    graph
}


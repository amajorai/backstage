//! The parts of a camera or microphone file that belong to a paused take.
//!
//! The webview cannot pause a device at the exact moment the screen capture
//! pauses, so its file has a little too much around each pause. The webview
//! measures both and names the parts to keep (`studio/recorder/track-sync.ts`).
//! Each part gets its own place, so a delay at one pause never moves the parts
//! after it.

use serde::Deserialize;

use super::{StudioError, StudioResult};

/// More parts would make the command line of ffmpeg too long for Windows.
const MAX_PIECES: usize = 200;
/// Rounding on the way from the webview.
const TOLERANCE_MS: f64 = 1.0;

/// Milliseconds: `media_*` in the recorded file, `at_ms` in the finished one.
#[derive(Deserialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TrackPiece {
    pub media_start_ms: f64,
    pub media_end_ms: f64,
    pub at_ms: f64,
}

/// The parts must be in order, and none may cover another in either file.
pub(super) fn check_pieces(pieces: &[TrackPiece]) -> StudioResult<()> {
    let mut media_end = 0.0;
    let mut placed_end = 0.0;
    for piece in pieces {
        let finite =
            piece.media_start_ms.is_finite() && piece.media_end_ms.is_finite() && piece.at_ms.is_finite();
        if !finite
            || piece.media_end_ms <= piece.media_start_ms
            || piece.media_start_ms < media_end - TOLERANCE_MS
            || piece.at_ms < placed_end - TOLERANCE_MS
        {
            return Err(StudioError::new("The parts of the track are not valid."));
        }
        media_end = piece.media_end_ms;
        placed_end = piece.at_ms + piece.media_end_ms - piece.media_start_ms;
    }
    if pieces.len() > MAX_PIECES {
        return Err(StudioError::new("The track has too many parts."));
    }
    Ok(())
}

/// The frames to keep, as the expression of `select` and `aselect`. A part
/// ends before its last moment, so parts that touch never keep a frame twice.
fn kept(pieces: &[TrackPiece]) -> String {
    let parts: Vec<String> = pieces
        .iter()
        .map(|piece| {
            format!(
                "gte(t,{:.6})*lt(t,{:.6})",
                piece.media_start_ms / 1000.0,
                piece.media_end_ms / 1000.0
            )
        })
        .collect();
    parts.join("+")
}

/// The new timestamps, as the expression of `setpts` and `asetpts`. From the
/// start of each part on, its shift takes the place of the one before.
fn placed(pieces: &[TrackPiece]) -> String {
    let mut text = String::from("PTS+(");
    let mut shift = 0.0;
    for (index, piece) in pieces.iter().enumerate() {
        let next = (piece.at_ms - piece.media_start_ms) / 1000.0;
        if index > 0 {
            text.push('+');
        }
        text.push_str(&format!(
            "gte(T,{:.6})*({:.6})",
            piece.media_start_ms / 1000.0,
            next - shift
        ));
        shift = next;
    }
    text.push_str(")/TB");
    text
}

/// Goes in front of the video filters; empty when the whole file is kept. The
/// constant frame rate of the output fills the time between two parts.
pub(super) fn video_filter(pieces: &[TrackPiece]) -> String {
    if pieces.is_empty() {
        return String::new();
    }
    format!("select='{}',setpts='{}',", kept(pieces), placed(pieces))
}

/// The audio filters of a camera or microphone track.
pub(super) fn audio_filter(pieces: &[TrackPiece]) -> String {
    // `async=1` fills gaps in the audio timestamps with silence, so the sound
    // stays in step with the picture.
    if pieces.is_empty() {
        return "aresample=async=1:first_pts=0".to_string();
    }
    // Whole blocks are kept or dropped, so they are made small first. Without
    // `min_hard_comp` a gap below 100 ms would stay as an error.
    format!(
        "asetnsamples=n=256:p=0,aselect='{}',asetpts='{}',aresample=async=1:min_hard_comp=0.03:first_pts=0",
        kept(pieces),
        placed(pieces)
    )
}

#[cfg(test)]
#[path = "track_pieces_tests.rs"]
mod tests;

//! Whether a paused take can go on. Every segment is captured with
//! coordinates of the display it started on and joined without encoding, so a
//! display that is gone, moved or resized would put another part of the
//! desktop into the same video.

use super::*;

pub(super) const RESUME_FAILED: &str =
    "The recording could not resume. What was recorded so far is kept; you can stop to save it.";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum DisplayNow {
    Same,
    /// Moved or resized.
    Changed,
    Gone,
}

/// What became of the display a take started on. None: the system could not
/// list the displays, and what is not known does not count as a change.
pub(super) fn display_now(
    started_on: &capture::CaptureDisplay,
    displays: Option<&[capture::CaptureDisplay]>,
) -> DisplayNow {
    let Some(displays) = displays else {
        return DisplayNow::Same;
    };
    let mut answer = DisplayNow::Gone;
    // Two displays can have one name, so every one with the name is looked at.
    for display in displays.iter().filter(|display| display.name == started_on.name) {
        let same_place = display.x == started_on.x
            && display.y == started_on.y
            && display.width == started_on.width
            && display.height == started_on.height;
        if same_place {
            return DisplayNow::Same;
        }
        answer = DisplayNow::Changed;
    }
    answer
}

/// A graphics driver that restarts takes its displays away for a moment, so
/// only a display that is missing this many times in a row is gone.
const LOOKS_WITHOUT_DISPLAY: u32 = 3;

/// Watches the display of a running take. A display that is not the main one
/// is captured from the desktop (gdigrab), which goes on with black pictures
/// when the display is pulled out, so ffmpeg never says that it is gone.
#[derive(Default)]
pub(super) struct DisplayWatch {
    missed: u32,
}

impl DisplayWatch {
    /// One look at the displays. True once the display is gone for good.
    pub(super) fn is_gone(
        &mut self,
        started_on: &capture::CaptureDisplay,
        displays: Option<&[capture::CaptureDisplay]>,
    ) -> bool {
        self.missed = match display_now(started_on, displays) {
            DisplayNow::Gone => self.missed.saturating_add(1),
            DisplayNow::Same | DisplayNow::Changed => 0,
        };
        self.missed >= LOOKS_WITHOUT_DISPLAY
    }
}

/// Why the take must not resume, as a sentence, or None when it may.
pub(super) fn resume_refusal(
    started_on: &capture::CaptureDisplay,
    displays: Option<&[capture::CaptureDisplay]>,
) -> Option<&'static str> {
    match display_now(started_on, displays) {
        DisplayNow::Same => None,
        DisplayNow::Changed => Some(
            "The display changed its size or position since the recording started. What was recorded so far is kept. Stop to save it.",
        ),
        DisplayNow::Gone => Some(
            "The display of this recording is no longer connected. What was recorded so far is kept. Stop to save it.",
        ),
    }
}

/// `capture_lost_reason`, but never an invitation to resume that
/// `resume_refusal` would turn down: an area can still be inside a display
/// that was resized.
pub(super) fn lost_reason(
    started_on: &capture::CaptureDisplay,
    captured: &CaptureInfo,
    displays: Option<&[capture::CaptureDisplay]>,
) -> String {
    match display_now(started_on, displays) {
        DisplayNow::Changed => LOST_TO_DISPLAY_CHANGE.to_string(),
        DisplayNow::Same | DisplayNow::Gone => capture_lost_reason(captured, displays),
    }
}

/// The plan that captures the way the first segment was captured. Another way
/// or rate would not join with the segments that are there.
pub(super) fn same_way(plans: Vec<InputPlan>, first: &InputPlan) -> Option<InputPlan> {
    plans
        .into_iter()
        .find(|plan| plan.label == first.label && plan.fps == first.fps)
}

/// The plan of the next segment. It is made anew: the number ffmpeg knows a
/// display by can change when another display comes or goes.
pub(super) fn plan_for_resume(
    session: &mut Session,
    displays: Option<&[capture::CaptureDisplay]>,
) -> StudioResult<InputPlan> {
    if let Some(refusal) = resume_refusal(&session.target.display, displays) {
        return Err(StudioError::new(refusal));
    }
    if let Some(displays) = displays {
        session.target.display_count = displays.len();
    }
    capture::input_plans(&session.target, session.plan.fps, session.bake_cursor)
        .ok()
        .and_then(|plans| same_way(plans, &session.plan))
        .ok_or_else(|| StudioError::new(RESUME_FAILED))
}

#[cfg(test)]
#[path = "resume_tests.rs"]
mod tests;

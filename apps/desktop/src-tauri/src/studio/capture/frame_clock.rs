//! When each picture of a constant frame rate recording is due. A display
//! only reports a new picture when it changes, and the file needs one for
//! every frame, so the recorder writes the newest one at these moments.

use std::time::{Duration, Instant};

pub(super) struct FrameClock {
    first: Instant,
    /// How long after its own time a frame is taken: half a frame after new
    /// pictures arrive, so a few milliseconds of jitter never repeat one
    /// picture and skip the next.
    delay: Duration,
    fps: u32,
}

impl FrameClock {
    /// `first` is the moment of frame 0; `arrived` is when a picture last came.
    pub(super) fn new(first: Instant, arrived: Instant, fps: u32) -> Self {
        let fps = fps.max(1);
        let period = 1.0 / f64::from(fps);
        let age = first.saturating_duration_since(arrived).as_secs_f64() % period;
        let delay = (period * 1.5 - age) % period;
        Self { first, delay: Duration::from_secs_f64(delay), fps }
    }

    /// The start of a frame on the recording's own time line.
    fn at(&self, frame: u64) -> Instant {
        // Whole numbers: an hour of thirds of a millisecond adds up to nothing.
        let nanos = u128::from(frame) * 1_000_000_000 / u128::from(self.fps);
        self.first + Duration::from_nanos(nanos.min(u128::from(u64::MAX)) as u64)
    }

    /// When the picture of a frame is taken.
    pub(super) fn due(&self, frame: u64) -> Instant {
        self.at(frame) + self.delay
    }

    /// True when a frame starts after the recording was stopped.
    pub(super) fn is_after(&self, frame: u64, stop: Instant) -> bool {
        self.at(frame) >= stop
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_minute_has_every_frame() {
        let first = Instant::now();
        for fps in [30, 60] {
            let clock = FrameClock::new(first, first, fps);
            let stop = first + Duration::from_secs(60);
            let frames = (0u64..).take_while(|frame| !clock.is_after(*frame, stop)).count();
            assert_eq!(frames as u32, 60 * fps);
        }
    }

    #[test]
    fn frames_are_taken_between_two_arrivals() {
        let arrived = Instant::now();
        for late_ms in [0, 3, 20, 40, 500] {
            let clock = FrameClock::new(arrived + Duration::from_millis(late_ms), arrived, 30);
            let after = (clock.due(7) - arrived).as_secs_f64() * 30.0;
            assert!((after.fract() - 0.5).abs() < 0.001, "{late_ms} ms late: {after}");
            assert!(clock.due(0) < clock.at(1));
        }
    }
}

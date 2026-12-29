//! Whether Rust may send a piece of telemetry right now: the user's switch
//! for its kind, and a per-minute limit.
//!
//! The page tells Rust when the user turns analytics or logging on or off
//! (`telemetry_set_enabled`). Until it has, Rust goes by the switch saved in
//! `settings.json` (`analytics_enabled`, `logging_enabled`, kept by
//! `src/stores/use-app-settings-store.ts`), so whatever the page sends before
//! its settings load is held to the saved choice.

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::Value;

/// The window the rate limits count in.
const RATE_WINDOW: Duration = Duration::from_secs(60);
/// Analytics events per minute. posthog-js sends one per click it tracks.
const ANALYTICS_PER_MINUTE: u32 = 300;
/// Log batches per minute. The page sends one about every second, or at
/// once when 100 entries are waiting.
const LOG_BATCHES_PER_MINUTE: u32 = 120;

const UNKNOWN: u8 = 0;
const OFF: u8 = 1;
const ON: u8 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TelemetryKind {
    Analytics,
    Logging,
}

/// The user's switch for one kind of telemetry.
pub(crate) struct Switch {
    state: AtomicU8,
    /// Its key in `settings.json`.
    key: &'static str,
}

/// A saved switch is on when it is missing or null (the page's default, as
/// in `FIELDS`) or `true`. Any other value keeps it off.
fn stored_is_on(stored: Option<&Value>) -> bool {
    matches!(stored, None | Some(Value::Null) | Some(Value::Bool(true)))
}

impl Switch {
    const fn new(key: &'static str) -> Self {
        Self { state: AtomicU8::new(UNKNOWN), key }
    }

    pub(crate) fn set(&self, on: bool) {
        self.state.store(if on { ON } else { OFF }, Ordering::SeqCst);
    }

    /// Whether the switch is on. The first time, before the page has said,
    /// `stored` reads the saved value under the switch's key.
    pub(crate) fn is_on(&self, stored: impl FnOnce(&str) -> Option<Value>) -> bool {
        if self.state.load(Ordering::SeqCst) == UNKNOWN {
            let saved = if stored_is_on(stored(self.key).as_ref()) { ON } else { OFF };
            // The page may have said in the meantime; its word wins.
            let _ = self.state.compare_exchange(UNKNOWN, saved, Ordering::SeqCst, Ordering::SeqCst);
        }
        self.state.load(Ordering::SeqCst) == ON
    }

    /// Whether the switch is off as far as is known, without reading the
    /// saved value.
    pub(super) fn is_known_off(&self) -> bool {
        self.state.load(Ordering::SeqCst) == OFF
    }
}

struct Window {
    start: Instant,
    count: u32,
}

/// At most `per_minute` sends in any window of `RATE_WINDOW` that starts
/// with a send.
pub(crate) struct RateLimit {
    per_minute: u32,
    window: Mutex<Option<Window>>,
}

impl RateLimit {
    pub(super) const fn new(per_minute: u32) -> Self {
        Self { per_minute, window: Mutex::new(None) }
    }

    /// Counts a send at `now`, or refuses it when the window is full.
    pub(crate) fn allow(&self, now: Instant) -> bool {
        let mut window = self.window.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        match window.as_mut() {
            Some(open) if now.saturating_duration_since(open.start) < RATE_WINDOW => {
                if open.count >= self.per_minute {
                    return false;
                }
                open.count += 1;
            }
            _ => *window = Some(Window { start: now, count: 1 }),
        }
        true
    }
}

static ANALYTICS: Switch = Switch::new("analytics_enabled");
static LOGGING: Switch = Switch::new("logging_enabled");
static ANALYTICS_RATE: RateLimit = RateLimit::new(ANALYTICS_PER_MINUTE);
static LOG_RATE: RateLimit = RateLimit::new(LOG_BATCHES_PER_MINUTE);

pub(crate) fn switch(kind: TelemetryKind) -> &'static Switch {
    match kind {
        TelemetryKind::Analytics => &ANALYTICS,
        TelemetryKind::Logging => &LOGGING,
    }
}

pub(crate) fn rate(kind: TelemetryKind) -> &'static RateLimit {
    match kind {
        TelemetryKind::Analytics => &ANALYTICS_RATE,
        TelemetryKind::Logging => &LOG_RATE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_saved_switch_is_used_until_the_page_says() {
        let switch = Switch::new("analytics_enabled");
        assert!(!switch.is_on(|key| {
            assert_eq!(key, "analytics_enabled");
            Some(json!(false))
        }));
        // Read once: later answers from the file do not matter.
        assert!(!switch.is_on(|_| Some(json!(true))));
        switch.set(true);
        assert!(switch.is_on(|_| Some(json!(false))));
        switch.set(false);
        assert!(!switch.is_on(|_| None));
    }

    #[test]
    fn a_missing_switch_is_on_and_a_damaged_one_is_off() {
        for (stored, on) in [
            (None, true),
            (Some(json!(null)), true),
            (Some(json!(true)), true),
            (Some(json!(false)), false),
            (Some(json!("false")), false),
            (Some(json!(0)), false),
        ] {
            let switch = Switch::new("logging_enabled");
            assert_eq!(switch.is_on(|_| stored.clone()), on, "{stored:?}");
        }
    }

    #[test]
    fn the_page_word_is_kept_without_reading_the_file() {
        let switch = Switch::new("analytics_enabled");
        assert!(!switch.is_known_off());
        switch.set(false);
        assert!(switch.is_known_off());
        assert!(!switch.is_on(|_| panic!("the saved value is not needed")));
    }

    #[test]
    fn a_rate_limit_refuses_the_rest_of_a_full_minute() {
        let limit = RateLimit::new(3);
        let start = Instant::now();
        assert!((0..3).all(|_| limit.allow(start)));
        assert!(!limit.allow(start + Duration::from_secs(59)));
        assert!(limit.allow(start + RATE_WINDOW));
        assert!(limit.allow(start + RATE_WINDOW + Duration::from_secs(1)));
    }

    #[test]
    fn each_kind_has_its_own_switch_and_limit() {
        assert_eq!(switch(TelemetryKind::Analytics).key, "analytics_enabled");
        assert_eq!(switch(TelemetryKind::Logging).key, "logging_enabled");
        assert_eq!(rate(TelemetryKind::Analytics).per_minute, ANALYTICS_PER_MINUTE);
        assert_eq!(rate(TelemetryKind::Logging).per_minute, LOG_BATCHES_PER_MINUTE);
    }

    #[test]
    fn the_page_names_a_kind_in_lowercase() {
        let kind: TelemetryKind = serde_json::from_value(json!("analytics")).expect("kind parses");
        assert_eq!(kind, TelemetryKind::Analytics);
        assert!(serde_json::from_value::<TelemetryKind>(json!("everything")).is_err());
    }
}

//! Time limits that count only the time the PC is awake. On Windows the clock
//! goes on while the PC sleeps, so a plain limit is over at the wake-up.

use std::future::Future;
use std::time::Duration;

/// The longest piece of time that is waited for at once.
const STEP: Duration = Duration::from_secs(1);
/// A short wait that took this long was a sleep of the PC, not a busy PC.
const SLEPT: Duration = Duration::from_secs(30);

/// Like `tokio::time::timeout`, but a sleep of the PC costs one step at most.
/// None when `limit` is over.
pub(super) async fn awake_timeout<F: Future>(limit: Duration, future: F) -> Option<F::Output> {
    tokio::pin!(future);
    let mut left = limit;
    while !left.is_zero() {
        let step = left.min(STEP);
        if let Ok(output) = tokio::time::timeout(step, future.as_mut()).await {
            return Some(output);
        }
        left -= step;
    }
    None
}

/// True when the PC slept during a wait of less than a second that took `took`.
pub(super) fn slept(took: Duration) -> bool {
    took >= SLEPT
}

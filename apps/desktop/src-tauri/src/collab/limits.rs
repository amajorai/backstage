//! Limits of the collaboration transport. A peer is another person's app:
//! nothing it sends may make this app read, hold or send without end.

use std::time::Duration;

use tokio::time::Instant;

/// Largest message between two apps. `src/collab/limits.ts` has the same
/// number (`MAX_FRAME_BYTES`); keep the two equal.
pub const MAX_FRAME_BYTES: usize = 8 * 1024 * 1024;

/// Largest message of the handshake (`wire::Hello`, `wire::Welcome`). A seat
/// is the largest part of it.
pub const MAX_HANDSHAKE_BYTES: usize = 3072;

/// An app that connects and does not finish the handshake is dropped then.
pub const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);

/// Connections that may be in the handshake at the same time.
pub const MAX_PENDING: usize = 16;

/// Guests in one session.
pub const MAX_GUESTS: usize = 16;

/// Invites of one session, used or not.
pub const MAX_INVITES: usize = 32;

/// Messages waiting for one peer. A peer that reads slower than this is
/// disconnected; it reconnects and gets what it is missing.
pub const MAX_QUEUED_BYTES: usize = 32 * 1024 * 1024;

/// How long a peer may be silent before its connection counts as lost, and
/// how often each side says that it is still there.
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(15);
pub const KEEP_ALIVE: Duration = Duration::from_secs(5);

/// The longest a leaving app waits for its last messages to arrive.
pub const DRAIN_TIMEOUT: Duration = Duration::from_millis(1500);

/// The longest closing the endpoint may take after that.
pub const CLOSE_TIMEOUT: Duration = Duration::from_millis(1500);

/// The longest one attempt to reach the host may take.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(12);

/// Pause before a guest tries the host again; doubles up to the maximum.
pub const RETRY_FIRST: Duration = Duration::from_millis(500);
pub const RETRY_MAX: Duration = Duration::from_secs(10);

/// What one peer may send: a burst first, then a steady rate. The reader
/// waits when the budget is spent, so the sender slows down.
const READ_BURST: f64 = 16.0 * 1024.0 * 1024.0;
const READ_RATE: f64 = 4.0 * 1024.0 * 1024.0;
/// A small message costs at least this much, which also limits their number.
const MIN_FRAME_COST: usize = 1024;

/// The read budget of one connection.
pub struct ReadBudget {
    left: f64,
    at: Instant,
}

impl ReadBudget {
    pub fn new(now: Instant) -> Self {
        Self {
            left: READ_BURST,
            at: now,
        }
    }

    /// Pays for a message of `bytes` and says how long to wait before the
    /// next one is read.
    pub fn spend(&mut self, bytes: usize, now: Instant) -> Duration {
        let passed = now.saturating_duration_since(self.at).as_secs_f64();
        self.at = now;
        self.left = (self.left + passed * READ_RATE).min(READ_BURST);
        self.left -= bytes.max(MIN_FRAME_COST) as f64;
        if self.left >= 0.0 {
            return Duration::ZERO;
        }
        Duration::from_secs_f64(-self.left / READ_RATE)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_burst_is_free_and_the_rest_waits() {
        let start = Instant::now();
        let mut budget = ReadBudget::new(start);
        assert_eq!(budget.spend(MAX_FRAME_BYTES, start), Duration::ZERO);
        assert_eq!(budget.spend(MAX_FRAME_BYTES, start), Duration::ZERO);
        assert_eq!(budget.spend(MAX_FRAME_BYTES, start), Duration::from_secs(2));
        // After the pause the debt is paid and small messages pass again.
        let later = start + Duration::from_secs(3);
        assert_eq!(budget.spend(100, later), Duration::ZERO);
    }

    #[test]
    fn many_empty_messages_cost_too() {
        let start = Instant::now();
        let mut budget = ReadBudget::new(start);
        let mut waited = Duration::ZERO;
        for _ in 0..20_000 {
            waited = budget.spend(0, start);
        }
        assert!(waited > Duration::ZERO);
    }
}

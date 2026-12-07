//! The requests that are on their way or whose body is still being read:
//! how many there may be, who may touch one, and when one is dropped.
//!
//! - At most `MAX_IN_FLIGHT` at a time, counted before a body is decoded.
//! - A request belongs to the webview that sent it. Its id is chosen by that
//!   page (it must be able to cancel while the answer is still awaited), so
//!   the id has to look like a random UUID and is never listed or echoed.
//! - A request ends after `MAX_LIFETIME`, or when nobody read from it for
//!   `STALE_AFTER`, whether or not anyone asks for it again: a sweeper drops
//!   it. A new page in the window drops every request of the old one.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use tokio::sync::watch;

use super::{ERR_BAD_REQUEST, ERR_BUSY, ERR_CANCELLED, ERR_TIMEOUT};
use crate::tools::lock;

pub(crate) const MAX_IN_FLIGHT: usize = 16;
/// The longest one request may live, however lively its body is.
pub(crate) const MAX_LIFETIME: Duration = Duration::from_secs(3600);
/// A response nobody read from for this long belongs to a page that is gone.
pub(crate) const STALE_AFTER: Duration = Duration::from_secs(900);
const SWEEP_EVERY: Duration = Duration::from_secs(15);

/// Why a request has to stop: an error code, or `None` while it may run.
pub(crate) type Stop = Option<&'static str>;

/// A response whose body is being read, and how much of it was handed out.
pub(crate) struct Body {
    pub(crate) response: reqwest::Response,
    pub(crate) received: u64,
}

pub(crate) struct Entry {
    /// Label of the webview that sent the request.
    owner: String,
    stop: watch::Sender<Stop>,
    /// The response once its head arrived. A read holds this lock.
    pub(crate) body: tokio::sync::Mutex<Option<Body>>,
    started: Instant,
    touched: Mutex<Instant>,
}

impl Entry {
    pub(crate) fn touch(&self) {
        *lock(&self.touched) = Instant::now();
    }

    pub(crate) fn age(&self) -> Duration {
        self.started.elapsed()
    }

    fn idle_for(&self) -> Duration {
        lock(&self.touched).elapsed()
    }

    /// A receiver that sees a stop sent before or after this call.
    pub(crate) fn stop_signal(&self) -> watch::Receiver<Stop> {
        self.stop.subscribe()
    }

    fn stop_with(&self, code: &'static str) {
        self.stop.send_replace(Some(code));
    }
}

/// Whether a request of this age, last touched this long ago, is over.
pub(crate) fn is_expired(age: Duration, idle: Duration) -> bool {
    age > MAX_LIFETIME || idle > STALE_AFTER
}

/// Resolves with the code once the request has to stop. Never resolves
/// otherwise.
pub(crate) async fn stopped(mut signal: watch::Receiver<Stop>) -> &'static str {
    loop {
        let stop = *signal.borrow();
        if let Some(code) = stop {
            return code;
        }
        if signal.changed().await.is_err() {
            std::future::pending::<()>().await;
        }
    }
}

type Entries = Mutex<HashMap<String, Arc<Entry>>>;

/// Stops and forgets every request that is over.
fn sweep(entries: &Entries) {
    lock(entries).retain(|_, entry| {
        let expired = is_expired(entry.age(), entry.idle_for());
        if expired {
            entry.stop_with(ERR_TIMEOUT);
        }
        !expired
    });
}

#[derive(Default)]
pub struct ProviderHttpState {
    entries: Arc<Entries>,
    sweeping: AtomicBool,
}

impl ProviderHttpState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Starts the sweeper, once. It ends when this state is dropped.
    pub(crate) fn ensure_sweeper(&self) {
        if self.sweeping.swap(true, Ordering::SeqCst) {
            return;
        }
        let entries: Weak<Entries> = Arc::downgrade(&self.entries);
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(SWEEP_EVERY).await;
                let Some(entries) = entries.upgrade() else {
                    return;
                };
                sweep(&entries);
            }
        });
    }

    /// Takes a slot for a new request of the webview `owner`.
    pub(crate) fn register(
        &self,
        id: &str,
        owner: &str,
    ) -> Result<(Arc<Entry>, watch::Receiver<Stop>), &'static str> {
        sweep(&self.entries);
        let mut entries = lock(&self.entries);
        if entries.contains_key(id) {
            return Err(ERR_BAD_REQUEST);
        }
        if entries.len() >= MAX_IN_FLIGHT {
            return Err(ERR_BUSY);
        }
        let (stop, signal) = watch::channel(None);
        let entry = Arc::new(Entry {
            owner: owner.to_string(),
            stop,
            body: tokio::sync::Mutex::new(None),
            started: Instant::now(),
            touched: Mutex::new(Instant::now()),
        });
        entries.insert(id.to_string(), entry.clone());
        Ok((entry, signal))
    }

    /// The request with this id, when it belongs to the webview `owner`.
    pub(crate) fn get(&self, id: &str, owner: &str) -> Option<Arc<Entry>> {
        lock(&self.entries)
            .get(id)
            .filter(|entry| entry.owner == owner)
            .cloned()
    }

    /// Frees the slot of exactly this request. A newer request that took the
    /// same id in the meantime is left alone.
    pub(crate) fn release(&self, id: &str, entry: &Arc<Entry>) {
        let mut entries = lock(&self.entries);
        if entries.get(id).is_some_and(|held| Arc::ptr_eq(held, entry)) {
            entries.remove(id);
        }
    }

    /// Stops a request of the webview `owner` and frees its slot. False when
    /// there is no such request.
    pub(crate) fn cancel(&self, id: &str, owner: &str) -> bool {
        let Some(entry) = self.get(id, owner) else {
            return false;
        };
        entry.stop_with(ERR_CANCELLED);
        self.release(id, &entry);
        true
    }

    /// Stops every request of the webview `owner`: its page is being replaced.
    pub fn cancel_all(&self, owner: &str) {
        lock(&self.entries).retain(|_, entry| {
            let theirs = entry.owner == owner;
            if theirs {
                entry.stop_with(ERR_CANCELLED);
            }
            !theirs
        });
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        lock(&self.entries).len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN: &str = "main";

    #[test]
    fn requests_are_bounded_and_ids_cannot_be_reused_while_in_flight() {
        let state = ProviderHttpState::new();
        let mut held = Vec::new();
        for n in 0..MAX_IN_FLIGHT {
            held.push(state.register(&format!("id-{n}"), MAIN).expect("slot"));
        }
        assert_eq!(state.register("one-more", MAIN).err(), Some(ERR_BUSY));
        assert_eq!(state.register("id-0", MAIN).err(), Some(ERR_BAD_REQUEST));
        assert!(state.cancel("id-0", MAIN));
        assert!(state.register("one-more", MAIN).is_ok());
        assert!(state.get("id-0", MAIN).is_none());
        assert!(state.get("id-1", MAIN).is_some());
    }

    #[test]
    fn a_request_is_out_of_reach_for_another_webview() {
        let state = ProviderHttpState::new();
        let (_entry, signal) = state.register("a", MAIN).expect("slot");
        assert!(state.get("a", "other").is_none());
        assert!(!state.cancel("a", "other"));
        state.cancel_all("other");
        assert_eq!(*signal.borrow(), None);
        assert!(state.get("a", MAIN).is_some());
        // The id is taken all the same, and the refusal does not say by whom.
        assert_eq!(state.register("a", "other").err(), Some(ERR_BAD_REQUEST));
    }

    #[test]
    fn a_cancel_reaches_a_receiver_that_subscribed_before_or_after() {
        let state = ProviderHttpState::new();
        let (entry, before) = state.register("a", MAIN).expect("slot");
        assert_eq!(*before.borrow(), None);
        assert!(state.cancel("a", MAIN));
        assert_eq!(*before.borrow(), Some(ERR_CANCELLED));
        assert_eq!(*entry.stop_signal().borrow(), Some(ERR_CANCELLED));
        // Gone for reads, and cancelling twice is harmless.
        assert!(state.get("a", MAIN).is_none());
        assert!(!state.cancel("a", MAIN));
    }

    #[test]
    fn releasing_an_old_request_leaves_a_newer_one_with_the_same_id() {
        let state = ProviderHttpState::new();
        let (old, _old_signal) = state.register("a", MAIN).expect("slot");
        assert!(state.cancel("a", MAIN));
        let (new, new_signal) = state.register("a", MAIN).expect("slot");
        // The old send comes back late and cleans up after itself.
        state.release("a", &old);
        assert!(state.get("a", MAIN).is_some_and(|held| Arc::ptr_eq(&held, &new)));
        assert_eq!(*new_signal.borrow(), None);
        state.release("a", &new);
        assert_eq!(state.len(), 0);
    }

    #[test]
    fn a_new_page_drops_every_request_of_the_old_one() {
        let state = ProviderHttpState::new();
        let (_a, a_signal) = state.register("a", MAIN).expect("slot");
        let (_b, b_signal) = state.register("b", MAIN).expect("slot");
        state.cancel_all(MAIN);
        assert_eq!(state.len(), 0);
        assert_eq!(*a_signal.borrow(), Some(ERR_CANCELLED));
        assert_eq!(*b_signal.borrow(), Some(ERR_CANCELLED));
    }

    #[test]
    fn a_request_is_over_after_its_lifetime_or_when_nobody_reads_it() {
        let none = Duration::ZERO;
        let second = Duration::from_secs(1);
        assert!(!is_expired(none, none));
        assert!(!is_expired(MAX_LIFETIME, STALE_AFTER));
        assert!(is_expired(MAX_LIFETIME + second, none));
        assert!(is_expired(STALE_AFTER + second, STALE_AFTER + second));
        // A read may wait for its piece as long as the idle limit allows.
        assert!(STALE_AFTER > super::super::IDLE_TIMEOUT);
        assert!(STALE_AFTER > super::super::HEAD_TIMEOUT);
    }

    #[test]
    fn a_sweep_keeps_what_is_alive() {
        let state = ProviderHttpState::new();
        let (_entry, signal) = state.register("a", MAIN).expect("slot");
        sweep(&state.entries);
        assert_eq!(state.len(), 1);
        assert_eq!(*signal.borrow(), None);
    }
}

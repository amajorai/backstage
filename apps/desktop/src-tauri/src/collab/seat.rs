//! Seats of a Team plan: hosting and editing need one, watching is free.
//!
//! The gateway (`gateway`) signs a seat for one app of the person who holds
//! it. Everybody can check it with the public key that is built into the app,
//! so the host needs no server to know whether a guest may edit. A token is
//! `<payload>.<signature>`, both base64url; the signature (Ed25519) is over
//! the text of the payload.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use iroh::{EndpointId, PublicKey, Signature};
use serde::Deserialize;

/// Longer text is not a seat; it is refused before decoding.
pub const MAX_TOKEN_CHARS: usize = 600;
const TOKEN_VERSION: u32 = 1;
/// The clocks of the gateway and of the host's computer are never quite the
/// same, so a seat counts this much longer.
const CLOCK_LEEWAY: u64 = 5 * 60;
/// A computer that sleeps stops the timer, so the clock is read this often.
const CLOCK_CHECK: Duration = Duration::from_secs(60);

#[derive(Deserialize)]
struct Payload {
    v: u32,
    endpoint: String,
    exp: u64,
}

pub fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |passed| passed.as_secs())
}

fn payload_of(text: &str) -> Option<Payload> {
    serde_json::from_slice(&URL_SAFE_NO_PAD.decode(text).ok()?).ok()
}

/// Whether a seat of this app itself still runs, by what it says.
pub fn still_runs(token: &str) -> bool {
    token
        .split_once('.')
        .and_then(|(payload, _)| payload_of(payload))
        .is_some_and(|payload| unix_now() < payload.exp)
}

/// Waits until the clock says `end` (unix seconds).
pub async fn wait_until(end: u64) {
    loop {
        let left = Duration::from_secs(end.saturating_sub(unix_now()));
        if left.is_zero() {
            return;
        }
        tokio::time::sleep(left.min(CLOCK_CHECK)).await;
    }
}

/// The public key that seats are checked with.
#[derive(Clone)]
pub struct SeatKey(Option<PublicKey>);

impl SeatKey {
    /// The key this app was built with. Without one no seat is valid, so
    /// every guest watches only.
    pub fn built_in() -> Self {
        Self::parse(option_env!("BACKSTAGE_TOGETHER_PUBLIC_KEY").unwrap_or_default())
    }

    fn parse(text: &str) -> Self {
        let bytes: Option<[u8; 32]> = URL_SAFE_NO_PAD
            .decode(text.trim())
            .ok()
            .and_then(|bytes| bytes.try_into().ok());
        Self(bytes.and_then(|bytes| PublicKey::from_bytes(&bytes).ok()))
    }

    #[cfg(test)]
    pub fn of(key: PublicKey) -> Self {
        Self(Some(key))
    }

    /// Until when (unix seconds) `peer` may edit with this seat. `None` when
    /// the seat is not real, is for another app, or has ended.
    pub fn check(&self, token: &str, peer: EndpointId) -> Option<u64> {
        let key = self.0?;
        if token.len() > MAX_TOKEN_CHARS {
            return None;
        }
        let (payload, signature) = token.split_once('.')?;
        let bytes: [u8; 64] = URL_SAFE_NO_PAD.decode(signature).ok()?.try_into().ok()?;
        key.verify(payload.as_bytes(), &Signature::from_bytes(&bytes))
            .ok()?;
        let payload = payload_of(payload)?;
        let end = payload.exp.saturating_add(CLOCK_LEEWAY);
        let counts =
            payload.v == TOKEN_VERSION && payload.endpoint == peer.to_string() && unix_now() < end;
        counts.then_some(end)
    }
}

/// The seat this app holds itself, as host or as guest. It is renewed while a
/// session runs, so everyone who shows it reads the latest one here.
#[derive(Default)]
pub struct OwnSeat {
    token: Mutex<Option<String>>,
    /// Guest: the host let this app only watch, for want of a seat.
    needed: AtomicBool,
}

impl OwnSeat {
    pub fn of(token: Option<String>) -> Self {
        Self {
            token: Mutex::new(token),
            needed: AtomicBool::new(false),
        }
    }

    pub fn token(&self) -> Option<String> {
        self.token
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    pub fn set(&self, token: Option<String>) {
        *self.token.lock().unwrap_or_else(PoisonError::into_inner) = token;
    }

    pub fn is_needed(&self) -> bool {
        self.needed.load(Ordering::Relaxed)
    }

    pub fn set_needed(&self, needed: bool) {
        self.needed.store(needed, Ordering::Relaxed);
    }
}

/// Seats signed by a key that only the tests have.
#[cfg(test)]
pub mod test_seats {
    use super::*;
    use iroh::SecretKey;

    pub fn signer() -> SecretKey {
        SecretKey::from_bytes(&[7; 32])
    }

    pub fn sign(signer: &SecretKey, payload: &str) -> String {
        let payload = URL_SAFE_NO_PAD.encode(payload);
        let signature = signer.sign(payload.as_bytes()).to_bytes();
        format!("{payload}.{}", URL_SAFE_NO_PAD.encode(signature))
    }

    /// A seat for `peer` that ends at `exp`.
    pub fn seat(peer: EndpointId, exp: u64) -> String {
        let team = "ab".repeat(16);
        sign(
            &signer(),
            &format!(
                r#"{{"v":1,"endpoint":"{peer}","team":"{team}","seat":"{team}","exp":{exp}}}"#
            ),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::test_seats::{seat, sign, signer};
    use super::*;
    use iroh::SecretKey;

    fn peer() -> EndpointId {
        SecretKey::generate().public()
    }

    fn key() -> SeatKey {
        SeatKey::of(signer().public())
    }

    #[test]
    fn a_seat_is_good_for_its_own_app_until_it_ends() {
        let peer = peer();
        let exp = unix_now() + 60;
        let token = seat(peer, exp);
        assert_eq!(key().check(&token, peer), Some(exp + CLOCK_LEEWAY));
        assert_eq!(key().check(&token, self::peer()), None);
        assert!(still_runs(&token));
        // Clocks differ a little, but not by more than the leeway.
        let late = seat(peer, unix_now() - 60);
        assert!(key().check(&late, peer).is_some());
        assert!(!still_runs(&late));
        let ended = seat(peer, unix_now() - CLOCK_LEEWAY - 1);
        assert_eq!(key().check(&ended, peer), None);
    }

    #[test]
    fn a_seat_that_was_not_signed_by_the_gateway_is_nothing() {
        let peer = peer();
        let exp = unix_now() + 60;
        let good = seat(peer, exp);
        let payload = format!(r#"{{"v":1,"endpoint":"{peer}","exp":{exp}}}"#);
        assert!(key().check(&sign(&signer(), &payload), peer).is_some());
        assert_eq!(
            key().check(&sign(&SecretKey::generate(), &payload), peer),
            None
        );
        // The signature of one seat under the text of another.
        let (_, signature) = good.split_once('.').unwrap();
        let (longer, _) = seat(peer, exp + 9999)
            .split_once('.')
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .unwrap();
        assert_eq!(key().check(&format!("{longer}.{signature}"), peer), None);
        let newer = format!(r#"{{"v":2,"endpoint":"{peer}","exp":{exp}}}"#);
        assert_eq!(key().check(&sign(&signer(), &newer), peer), None);
        for text in ["", ".", "a.b", &good[..good.len() - 4], &"a".repeat(5000)] {
            assert_eq!(key().check(text, peer), None);
        }
    }

    #[test]
    fn an_app_built_without_the_key_takes_no_seat() {
        let peer = peer();
        let token = seat(peer, unix_now() + 60);
        for text in ["", "short", &"A".repeat(200)] {
            assert_eq!(SeatKey::parse(text).check(&token, peer), None);
        }
        let text = URL_SAFE_NO_PAD.encode(signer().public().as_bytes());
        assert!(SeatKey::parse(&text).check(&token, peer).is_some());
    }
}

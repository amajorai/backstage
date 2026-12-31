//! Asking for a seat, and what a session does with the answer.

use iroh::{RelayUrl, SecretKey};
use serde::Serialize;

use super::gateway::{GatewayError, Licence, Refusal};
use super::CollabState;

/// What became of the question for a seat. The page decides what follows.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "outcome",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SeatAnswer {
    /// `expires_at`: ISO 8601.
    Granted {
        expires_at: String,
    },
    Refused {
        reason: Refusal,
    },
    Unreachable,
}

/// The key and the seat that the next session starts with.
pub(super) struct NextHost {
    pub key: SecretKey,
    pub seat: Option<String>,
    pub relays: Vec<RelayUrl>,
}

impl NextHost {
    /// A new key every time: once the session ends, no link leads here.
    pub fn new() -> Self {
        Self {
            key: SecretKey::generate(),
            seat: None,
            relays: Vec::new(),
        }
    }
}

impl CollabState {
    /// Asks the gateway for a seat. `hosting`: for the session this app
    /// hosts, or for the next one when none is open; otherwise for this app
    /// as a guest.
    pub(super) async fn seat(&self, hosting: bool, licence: &Licence) -> SeatAnswer {
        let open = self
            .current()
            .filter(|active| hosting && active.hosting.is_some());
        let next = NextHost::new();
        let endpoint = match &open {
            Some(active) => active.endpoint.id(),
            None if hosting => next.key.public(),
            None => self.guest_key().public(),
        };
        let grant = match self.gateway.seat(licence, endpoint).await {
            Ok(grant) => grant,
            Err(GatewayError::Refused(reason)) => return SeatAnswer::Refused { reason },
            Err(GatewayError::Unreachable) => return SeatAnswer::Unreachable,
        };
        if let Some(active) = open {
            // The guests come back at once and get the new pass.
            active.seat.set(Some(grant.seat));
            active.hub.cut_connections();
        } else if hosting {
            *self.next_host() = Some(NextHost {
                seat: Some(grant.seat),
                relays: grant.relays,
                ..next
            });
        } else {
            self.guest_seat.set(Some(grant.seat));
            // The host drops an editor when the old seat ends, and then hears
            // of the new one. Who only watches for want of a seat need not
            // wait for that.
            let watching = self
                .current()
                .filter(|active| active.hosting.is_none() && active.seat.is_needed());
            if let Some(active) = watching {
                active.hub.cut_connections();
            }
        }
        SeatAnswer::Granted {
            expires_at: grant.expires_at,
        }
    }
}

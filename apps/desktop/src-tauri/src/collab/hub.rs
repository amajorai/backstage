//! The peers this app is connected to right now, with a queue to each, and
//! the invites of a session this app hosts. Everything that changes who may
//! talk happens under one lock, so an invite that is taken back can never
//! race with a guest that is just coming in with it.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use iroh::endpoint::Connection;
use iroh::EndpointId;
use serde::Serialize;
use tokio::sync::{mpsc, watch};
use tokio::time::timeout;

use super::invites::{Access, InviteError, Invites};
use super::limits::{DRAIN_TIMEOUT, MAX_GUESTS, MAX_QUEUED_BYTES};
use super::ticket::Secret;
use super::wire::CloseCode;

/// Why a guest's session is over for good.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EndReason {
    HostClosed,
    Removed,
    NotInvited,
    InviteUsed,
    WrongVersion,
}

impl EndReason {
    /// `None` for a code after which the guest should try again.
    pub fn of(code: CloseCode) -> Option<Self> {
        match code {
            CloseCode::HostClosed => Some(Self::HostClosed),
            CloseCode::Removed => Some(Self::Removed),
            CloseCode::NotInvited => Some(Self::NotInvited),
            CloseCode::InviteUsed => Some(Self::InviteUsed),
            CloseCode::WrongVersion => Some(Self::WrongVersion),
            CloseCode::Done
            | CloseCode::Left
            | CloseCode::Full
            | CloseCode::Replaced
            | CloseCode::Dropped => None,
        }
    }
}

/// What the page is told (`src/collab/iroh-transport.ts`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Connected {
        peer_id: String,
        access: Access,
        invite_id: Option<String>,
        /// Host: the invite allows editing, the guest has no seat for it.
        seat_needed: bool,
    },
    /// Guest: what this app may do has changed since it joined. Comes before
    /// the `Connected` of the host that said so.
    Access {
        access: Access,
        seat_needed: bool,
    },
    Disconnected {
        peer_id: String,
    },
    Ended {
        reason: EndReason,
    },
}

pub enum Output {
    Event(Event),
    Message { peer: EndpointId, bytes: Vec<u8> },
}

/// Where events and messages go. It is called under the hub's lock, so it
/// must not wait and must not call the hub.
pub type Sink = Arc<dyn Fn(Output) + Send + Sync>;

pub enum Outgoing {
    Message(Vec<u8>),
    Goodbye(CloseCode),
}

/// What a guest may do, as the host lets it in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Admission {
    pub access: Access,
    pub seat_needed: bool,
}

struct Peer {
    generation: u64,
    connection: Connection,
    queue: mpsc::UnboundedSender<Outgoing>,
    queued: Arc<AtomicUsize>,
    invite: Option<String>,
}

/// The running side of a peer: `link::run` empties its queue.
pub struct Link {
    pub peer: EndpointId,
    pub generation: u64,
    /// Whether changes of the project from this peer count.
    pub may_change: bool,
    pub outgoing: mpsc::UnboundedReceiver<Outgoing>,
    pub queued: Arc<AtomicUsize>,
}

#[derive(Default)]
struct Inner {
    peers: HashMap<EndpointId, Peer>,
    invites: Invites,
    /// Set once this app leaves; nobody comes in and nothing is told after.
    closing: Option<CloseCode>,
    generation: u64,
}

pub struct Hub {
    sink: Sink,
    inner: Mutex<Inner>,
    /// Links that have not ended yet.
    running: watch::Sender<usize>,
}

impl Hub {
    pub fn new(sink: Sink) -> Self {
        Self {
            sink,
            inner: Mutex::new(Inner::default()),
            running: watch::Sender::new(0),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn tell(&self, inner: &Inner, event: Event) {
        if inner.closing.is_none() {
            (self.sink)(Output::Event(event));
        }
    }

    /// Adds a peer. An older connection of the same app ends first.
    fn insert(
        &self,
        inner: &mut Inner,
        peer: EndpointId,
        connection: &Connection,
        Admission {
            access,
            seat_needed,
        }: Admission,
        invite: Option<String>,
    ) -> Link {
        if let Some(old) = inner.peers.remove(&peer) {
            CloseCode::Replaced.close(&old.connection);
            self.tell(
                inner,
                Event::Disconnected {
                    peer_id: peer.to_string(),
                },
            );
        }
        inner.generation += 1;
        let generation = inner.generation;
        let (queue, outgoing) = mpsc::unbounded_channel();
        let queued = Arc::new(AtomicUsize::new(0));
        inner.peers.insert(
            peer,
            Peer {
                generation,
                connection: connection.clone(),
                queue,
                queued: queued.clone(),
                invite: invite.clone(),
            },
        );
        self.running.send_modify(|count| *count += 1);
        self.tell(
            inner,
            Event::Connected {
                peer_id: peer.to_string(),
                access,
                invite_id: invite,
                seat_needed,
            },
        );
        Link {
            peer,
            generation,
            may_change: access == Access::Editor,
            outgoing,
            queued,
        }
    }

    /// Host: lets an app in when its secret is an invite of this session. It
    /// edits only with an invite for it and a seat; without the seat it
    /// watches, and `link` stops its changes before the page sees them.
    pub fn admit_guest(
        &self,
        peer: EndpointId,
        secret: &Secret,
        has_seat: bool,
        connection: &Connection,
    ) -> Result<(Link, Admission), CloseCode> {
        let mut inner = self.lock();
        if let Some(code) = inner.closing {
            return Err(code);
        }
        let (invite, access) = inner
            .invites
            .redeem(secret, peer)
            .map_err(|error| match error {
                InviteError::Unknown => CloseCode::NotInvited,
                InviteError::UsedByOther => CloseCode::InviteUsed,
            })?;
        if !inner.peers.contains_key(&peer) && inner.peers.len() >= MAX_GUESTS {
            return Err(CloseCode::Full);
        }
        let seat_needed = access == Access::Editor && !has_seat;
        let admission = Admission {
            access: if seat_needed { Access::Viewer } else { access },
            seat_needed,
        };
        let link = self.insert(&mut inner, peer, connection, admission, Some(invite));
        Ok((link, admission))
    }

    /// Guest: the host answered. `None` when this app has left meanwhile.
    pub fn admit_host(&self, host: EndpointId, connection: &Connection) -> Option<Link> {
        let mut inner = self.lock();
        if let Some(code) = inner.closing {
            code.close(connection);
            return None;
        }
        let host_may = Admission {
            access: Access::Editor,
            seat_needed: false,
        };
        Some(self.insert(&mut inner, host, connection, host_may, None))
    }

    /// A link ended. Tells the page unless a newer connection took its place.
    pub fn remove(&self, peer: EndpointId, generation: u64) {
        let mut inner = self.lock();
        let current = inner
            .peers
            .get(&peer)
            .is_some_and(|entry| entry.generation == generation);
        if current {
            inner.peers.remove(&peer);
            self.tell(
                &inner,
                Event::Disconnected {
                    peer_id: peer.to_string(),
                },
            );
        }
        self.running
            .send_modify(|count| *count = count.saturating_sub(1));
    }

    /// Guest: the host now says something else about what this app may do.
    pub fn access_changed(&self, now: Admission) {
        let inner = self.lock();
        self.tell(
            &inner,
            Event::Access {
                access: now.access,
                seat_needed: now.seat_needed,
            },
        );
    }

    /// Guest: the session is over and will not come back.
    pub fn ended(&self, reason: EndReason) {
        let inner = self.lock();
        self.tell(&inner, Event::Ended { reason });
    }

    /// Hands a message to the page, unless its connection was replaced or
    /// this app is leaving.
    pub fn deliver(&self, peer: EndpointId, generation: u64, bytes: Vec<u8>) {
        let inner = self.lock();
        let current = inner
            .peers
            .get(&peer)
            .is_some_and(|entry| entry.generation == generation);
        if current && inner.closing.is_none() {
            (self.sink)(Output::Message { peer, bytes });
        }
    }

    /// Queues a message; dropped when the peer is not connected. Never waits.
    pub fn send(&self, peer: &EndpointId, bytes: Vec<u8>) {
        let inner = self.lock();
        let Some(entry) = inner.peers.get(peer) else {
            return;
        };
        let length = bytes.len();
        if entry.queued.fetch_add(length, Ordering::Relaxed) + length > MAX_QUEUED_BYTES {
            CloseCode::Dropped.close(&entry.connection);
            return;
        }
        // A link that has just ended no longer reads its queue.
        let _ = entry.queue.send(Outgoing::Message(bytes));
    }

    pub fn create_invite(&self, access: Access) -> Option<(String, Secret)> {
        self.lock().invites.create(access)
    }

    /// Takes an invite back and disconnects the guest that came in with it.
    pub fn revoke_invite(&self, id: &str) -> bool {
        let mut inner = self.lock();
        for entry in inner.peers.values() {
            if entry.invite.as_deref() == Some(id) {
                CloseCode::Removed.close(&entry.connection);
            }
        }
        inner.invites.revoke(id)
    }

    /// Starts to leave: what is queued still goes out, then the goodbye.
    pub fn close(&self, code: CloseCode) {
        let mut inner = self.lock();
        inner.closing = Some(code);
        for entry in inner.peers.values() {
            let _ = entry.queue.send(Outgoing::Goodbye(code));
        }
    }

    /// Cuts every connection the way a lost network would. The guests come
    /// back at once and shake hands again, which is how a renewed seat or
    /// pass gets to the other side.
    pub fn cut_connections(&self) {
        for entry in self.lock().peers.values() {
            CloseCode::Dropped.close(&entry.connection);
        }
    }

    /// Waits for every link to end, but not for long.
    pub async fn drained(&self) {
        let mut running = self.running.subscribe();
        let _ = timeout(DRAIN_TIMEOUT, running.wait_for(|count| *count == 0)).await;
    }

    /// Whether the packets of every connection go directly, for the tests.
    #[cfg(test)]
    pub fn is_direct(&self) -> bool {
        self.lock().peers.values().all(|entry| {
            let paths = entry.connection.paths();
            let direct = paths.iter().any(|path| path.is_selected() && path.is_ip());
            direct
        })
    }
}

//! Editing one project together: the connection between the apps.
//!
//! The app of the person who starts the session is the host; the others
//! connect to it over iroh (QUIC, encrypted end to end, both sides known by
//! their public key): directly when there is a way, through our own relay when
//! there is none (`net`). The host makes an invite link per person, and only
//! an app with a valid invite gets in (`invites`). Hosting and editing need a
//! seat of a Team plan (`seat`, `gateway`). This side moves bytes
//! between the apps, knows who may do what and stops the changes of a guest
//! who may only watch (`changes`); the document itself, its limits and its
//! rules are in `src/collab` of the page.
//!
//! No socket is open and no server is asked until the page calls `collab_seat`,
//! `collab_host` or `collab_join`, and the page does that only with the
//! collaboration switch on (`src/collab/feature.ts`).

mod ask_seat;
mod changes;
mod gateway;
mod guest;
mod host;
mod hub;
mod invites;
mod limits;
mod link;
mod net;
mod seat;
#[cfg(test)]
mod tests;
mod ticket;
mod wire;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use iroh::{Endpoint, EndpointId, SecretKey};
use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{Manager, State};
use tokio::sync::watch;
use tokio::time::timeout;

use ask_seat::{NextHost, SeatAnswer};
use gateway::{Gateway, Licence};
use guest::RelayUse;
use hub::{Hub, Output, Sink};
use invites::Access;
use net::Reach;
use seat::{OwnSeat, SeatKey};
use ticket::Ticket;
use wire::CloseCode;

const CANCELLED: &str = "Cancelled";
const NO_SESSION: &str = "No session is open.";

/// The session this app is in, as host or as guest.
struct Active {
    endpoint: Endpoint,
    hub: Arc<Hub>,
    stop: watch::Sender<bool>,
    /// Host: the project the invites are for.
    hosting: Option<Arc<str>>,
    /// The seat this app is in the session with.
    seat: Arc<OwnSeat>,
    /// Whether there is a relay to fall back on.
    has_relay: bool,
}

impl Active {
    fn new(
        endpoint: Endpoint,
        sink: Sink,
        hosting: Option<Arc<str>>,
        seat: Arc<OwnSeat>,
        has_relay: bool,
    ) -> Arc<Self> {
        Arc::new(Self {
            endpoint,
            hub: Arc::new(Hub::new(sink)),
            stop: watch::Sender::new(false),
            hosting,
            seat,
            has_relay,
        })
    }

    /// Sends what is still queued, says goodbye and closes the socket.
    async fn close(&self) {
        self.hub.close(if self.hosting.is_some() {
            CloseCode::HostClosed
        } else {
            CloseCode::Left
        });
        self.stop.send_replace(true);
        self.hub.drained().await;
        let _ = timeout(limits::CLOSE_TIMEOUT, self.endpoint.close()).await;
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Joined {
    peer_id: String,
    host_peer_id: String,
    access: Access,
    /// The invite allows editing, but this app showed no valid seat.
    seat_needed: bool,
}

#[derive(Debug, Serialize)]
pub struct InviteLink {
    id: String,
    link: String,
}

/// One session at a time: a new one ends the one before.
pub struct CollabState {
    reach: Reach,
    active: Mutex<Option<Arc<Active>>>,
    /// Counts starts and leaves, so a start that was overtaken gives up.
    turn: AtomicU64,
    /// This app's key as a guest, one per run: an invite belongs to the app
    /// that used it, and leaving and joining again must work.
    guest_key: OnceLock<SecretKey>,
    /// The seat for that key.
    guest_seat: Arc<OwnSeat>,
    next_host: Mutex<Option<NextHost>>,
    seat_key: SeatKey,
    gateway: Gateway,
}

impl Default for CollabState {
    fn default() -> Self {
        Self::new(Reach::Network, SeatKey::built_in(), Gateway::default())
    }
}

impl CollabState {
    fn new(reach: Reach, seat_key: SeatKey, gateway: Gateway) -> Self {
        Self {
            reach,
            active: Mutex::new(None),
            turn: AtomicU64::new(0),
            guest_key: OnceLock::new(),
            guest_seat: Arc::default(),
            next_host: Mutex::new(None),
            seat_key,
            gateway,
        }
    }

    fn guest_key(&self) -> SecretKey {
        self.guest_key.get_or_init(SecretKey::generate).clone()
    }

    fn next_host(&self) -> MutexGuard<'_, Option<NextHost>> {
        self.next_host
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn lock(&self) -> MutexGuard<'_, Option<Arc<Active>>> {
        self.active.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn current(&self) -> Option<Arc<Active>> {
        self.lock().clone()
    }

    /// Ends the open session, if any, and returns the number of this turn.
    async fn leave(&self) -> u64 {
        let turn = self.turn.fetch_add(1, Ordering::SeqCst) + 1;
        let open = self.lock().take();
        if let Some(open) = open {
            open.close().await;
        }
        turn
    }

    /// Makes `next` the open session, unless something else began meanwhile.
    async fn install(&self, turn: u64, next: &Arc<Active>) -> Result<(), String> {
        let installed = {
            let mut active = self.lock();
            let mine = self.turn.load(Ordering::SeqCst) == turn;
            if mine {
                *active = Some(next.clone());
            }
            mine
        };
        if installed {
            return Ok(());
        }
        next.close().await;
        Err(CANCELLED.into())
    }

    /// Ends `failed` if it is still the open session.
    async fn discard(&self, failed: &Arc<Active>) {
        {
            let mut active = self.lock();
            if active
                .as_ref()
                .is_some_and(|open| Arc::ptr_eq(open, failed))
            {
                *active = None;
            }
        }
        failed.close().await;
    }

    /// Opens a session for `project`. Returns this app's peer id.
    async fn host(&self, project: &str, sink: Sink) -> Result<String, String> {
        if !ticket::is_project_id(project) {
            return Err("This project cannot be shared.".into());
        }
        let turn = self.leave().await;
        // Without a seat (`src/collab/gateway.ts` says when that is allowed)
        // there is no relay and no pass.
        let next = self.next_host().take();
        let NextHost { key, seat, relays } = next.unwrap_or_else(NextHost::new);
        let endpoint = net::bind(key, self.reach, true, &relays).await?;
        let project: Arc<str> = project.into();
        let seat = Arc::new(OwnSeat::of(seat));
        let active = Active::new(
            endpoint.clone(),
            sink,
            Some(project.clone()),
            seat.clone(),
            !relays.is_empty(),
        );
        if let Err(message) = net::addressable(&endpoint).await {
            active.close().await;
            return Err(message);
        }
        self.install(turn, &active).await?;
        let peer_id = endpoint.id().to_string();
        let door = host::Door {
            hub: active.hub.clone(),
            project,
            seat_key: self.seat_key.clone(),
            seat,
            has_relay: active.has_relay,
        };
        tokio::spawn(host::accept(endpoint, Arc::new(door)));
        Ok(peer_id)
    }

    async fn invite(&self, access: Access) -> Result<InviteLink, String> {
        let active = self.current().ok_or(NO_SESSION)?;
        let project = active.hosting.as_ref().ok_or(NO_SESSION)?;
        // The relay lets a guest in only with a pass that still runs.
        let pass = active.seat.token().filter(|token| seat::still_runs(token));
        let relay = if active.has_relay && pass.is_some() {
            net::home_relay(&active.endpoint).await
        } else {
            None
        };
        let (id, secret) = active
            .hub
            .create_invite(access)
            .ok_or("This session has the most invites it can have. Remove one first.")?;
        let ticket = Ticket {
            host: active.endpoint.id(),
            addresses: active.endpoint.addr().ip_addrs().copied().collect(),
            secret,
            project: project.to_string(),
            pass: pass.filter(|_| relay.is_some()),
            relay,
        };
        Ok(InviteLink {
            id,
            link: ticket.link()?,
        })
    }

    fn revoke(&self, invite: &str) -> bool {
        self.current()
            .is_some_and(|active| active.hub.revoke_invite(invite))
    }

    async fn join(&self, link: &str, project: &str, sink: Sink) -> Result<Joined, String> {
        let mut ticket = Ticket::parse(link)?;
        if ticket.project != project {
            return Err(
                "This invite is for a different recording. Open your copy of that recording first."
                    .into(),
            );
        }
        let turn = self.leave().await;
        let key = self.guest_key();
        let (relay_use, relays) = guest::open_relay(&self.gateway, &ticket, key.public()).await;
        if relay_use != RelayUse::Ready {
            ticket.relay = None;
        }
        let endpoint = net::bind(key, self.reach, false, &relays).await?;
        let seat = self.guest_seat.clone();
        let active = Active::new(
            endpoint.clone(),
            sink,
            None,
            seat.clone(),
            !relays.is_empty(),
        );
        self.install(turn, &active).await?;
        let mut stop = active.stop.subscribe();
        let answer = tokio::select! {
            () = guest::stopped(&mut stop) => return Err(CANCELLED.into()),
            answer = guest::knock(&endpoint, &ticket, seat.token()) => answer,
        };
        let reached = match answer {
            Ok(reached) => reached,
            Err(error) => {
                self.discard(&active).await;
                return Err(error.message(relay_use).into());
            }
        };
        let joined = Joined {
            peer_id: endpoint.id().to_string(),
            host_peer_id: ticket.host.to_string(),
            access: reached.admission.access,
            seat_needed: reached.admission.seat_needed,
        };
        seat.set_needed(joined.seat_needed);
        let visit = guest::Visit {
            endpoint,
            hub: active.hub.clone(),
            ticket,
            seat,
            gateway: self.gateway.clone(),
        };
        tokio::spawn(guest::stay(visit, reached, stop));
        Ok(joined)
    }

    fn send(&self, peer: &str, bytes: Vec<u8>) -> Result<(), String> {
        if bytes.is_empty() || bytes.len() > limits::MAX_FRAME_BYTES {
            return Err("The message is empty or too large.".into());
        }
        let peer: EndpointId = peer.parse().map_err(|_| "Unknown peer.")?;
        if let Some(active) = self.current() {
            active.hub.send(&peer, bytes);
        }
        Ok(())
    }
}

/// A message as the page gets it: the length of the peer id, the peer id, and
/// the bytes. Events are JSON on the same channel, so their order is kept.
fn message_body(peer: &EndpointId, bytes: &[u8]) -> Vec<u8> {
    let peer = peer.to_string();
    let mut body = Vec::with_capacity(1 + peer.len() + bytes.len());
    // The hex form of a 32 byte key: always 64 characters.
    body.push(peer.len() as u8);
    body.extend_from_slice(peer.as_bytes());
    body.extend_from_slice(bytes);
    body
}

fn sink_of(events: Channel<InvokeResponseBody>) -> Sink {
    Arc::new(move |output| {
        let body = match output {
            Output::Event(event) => match serde_json::to_string(&event) {
                Ok(json) => InvokeResponseBody::Json(json),
                Err(_) => return,
            },
            Output::Message { peer, bytes } => InvokeResponseBody::Raw(message_body(&peer, &bytes)),
        };
        // Fails only when the page is gone, and with it the session.
        let _ = events.send(body);
    })
}

/// Asks for a seat with the licence of this computer, for the session this app
/// hosts (or is about to host), or for this app as a guest. The page asks
/// again before the seat ends.
#[tauri::command]
pub async fn collab_seat(
    state: State<'_, CollabState>,
    hosting: bool,
    license_key: String,
    activation_id: String,
) -> Result<SeatAnswer, String> {
    let licence = Licence {
        license_key,
        activation_id,
    };
    Ok(state.seat(hosting, &licence).await)
}

/// Starts a session as its host and returns this app's peer id.
#[tauri::command]
pub async fn collab_host(
    state: State<'_, CollabState>,
    project_id: String,
    events: Channel<InvokeResponseBody>,
) -> Result<String, String> {
    state.host(&project_id, sink_of(events)).await
}

/// Host: makes an invite link for one person.
#[tauri::command]
pub async fn collab_invite(
    state: State<'_, CollabState>,
    access: Access,
) -> Result<InviteLink, String> {
    state.invite(access).await
}

/// Host: takes an invite back and disconnects whoever came in with it.
#[tauri::command]
pub async fn collab_revoke(
    state: State<'_, CollabState>,
    invite_id: String,
) -> Result<bool, String> {
    Ok(state.revoke(&invite_id))
}

/// Joins a session through an invite link. Resolves once the host let this
/// app in; `collab_leave` cancels it.
#[tauri::command]
pub async fn collab_join(
    state: State<'_, CollabState>,
    link: String,
    project_id: String,
    events: Channel<InvokeResponseBody>,
) -> Result<Joined, String> {
    state.join(&link, &project_id, sink_of(events)).await
}

/// Sends the raw request body to the peer in the header `x-peer-id`. Not
/// async, so messages are queued in the order they come in.
#[tauri::command]
pub fn collab_send(
    request: tauri::ipc::Request<'_>,
    state: State<'_, CollabState>,
) -> Result<(), String> {
    let peer =
        crate::studio::header_value(&request, "x-peer-id").map_err(|error| error.to_string())?;
    let bytes = crate::studio::body_bytes(&request).map_err(|error| error.to_string())?;
    state.send(&peer, bytes)
}

/// Leaves the session; as its host, ends it for everyone.
#[tauri::command]
pub async fn collab_leave(state: State<'_, CollabState>) -> Result<(), String> {
    // The page asks for a seat again when the next session needs one.
    state.guest_seat.set(None);
    state.leave().await;
    Ok(())
}

/// The app closes: says goodbye to the other apps. Takes a few seconds at
/// most, and no time without a session.
pub fn shutdown_blocking(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<CollabState>() {
        if state.current().is_some() {
            tauri::async_runtime::block_on(state.leave());
        }
    }
}

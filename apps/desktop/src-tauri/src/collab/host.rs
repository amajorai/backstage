//! The host's side: waits for guests and lets in only those with an invite.

use std::sync::Arc;

use iroh::endpoint::{Connection, Incoming, RecvStream, SendStream};
use iroh::Endpoint;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::timeout;

use super::hub::{Admission, Hub, Link};
use super::invites::Access;
use super::limits::{HANDSHAKE_TIMEOUT, MAX_HANDSHAKE_BYTES, MAX_PENDING};
use super::link;
use super::seat::{wait_until, OwnSeat, SeatKey};
use super::ticket::decode_secret;
use super::wire::{read_frame, CloseCode, Frame, Hello, Welcome, WIRE_VERSION};

/// What a guest is let in by.
pub struct Door {
    pub hub: Arc<Hub>,
    pub project: Arc<str>,
    pub seat_key: SeatKey,
    /// The host's own seat: the guests' pass for the relay.
    pub seat: Arc<OwnSeat>,
    pub has_relay: bool,
}

/// A guest that was let in.
struct Admitted {
    link: Link,
    welcome: Vec<u8>,
    /// When the seat it edits with ends (unix seconds).
    seat_ends: Option<u64>,
}

/// Runs until the endpoint is closed.
pub async fn accept(endpoint: Endpoint, door: Arc<Door>) {
    let pending = Arc::new(Semaphore::new(MAX_PENDING));
    while let Some(incoming) = endpoint.accept().await {
        let Ok(permit) = pending.clone().try_acquire_owned() else {
            incoming.refuse();
            continue;
        };
        // Many strangers at once: each has to show first that its address is
        // its own.
        if pending.available_permits() < MAX_PENDING / 2 && !incoming.remote_addr_validated() {
            let _ = incoming.retry();
            continue;
        }
        tokio::spawn(serve(incoming, door.clone(), permit));
    }
}

async fn serve(incoming: Incoming, door: Arc<Door>, permit: OwnedSemaphorePermit) {
    let greeting = timeout(HANDSHAKE_TIMEOUT, greet(incoming)).await;
    let Ok(Some((connection, send, recv, hello))) = greeting else {
        return;
    };
    let admitted = admit(&door, &hello, &connection);
    drop(permit);
    let Admitted {
        link,
        welcome,
        seat_ends,
    } = match admitted {
        Ok(admitted) => admitted,
        Err(code) => return code.close(&connection),
    };
    // A seat that ends takes the right to edit with it, however long the
    // connection lasts. The guest comes back at once: with its renewed seat
    // as an editor, without one to watch.
    let seat_ended = async {
        if let Some(end) = seat_ends {
            wait_until(end).await;
            CloseCode::Dropped.close(&connection);
        }
        std::future::pending::<()>().await;
    };
    tokio::select! {
        _ = link::run(&door.hub, link, &connection, send, recv, Some(welcome)) => {}
        () = seat_ended => {}
    }
}

/// Reads the guest's first message; nothing is answered yet.
async fn greet(incoming: Incoming) -> Option<(Connection, SendStream, RecvStream, Vec<u8>)> {
    let connection = incoming.await.ok()?;
    let (send, mut recv) = connection.accept_bi().await.ok()?;
    match read_frame(&mut recv, MAX_HANDSHAKE_BYTES).await.ok()? {
        Frame::Message(hello) => Some((connection, send, recv, hello)),
        Frame::Goodbye(_) => None,
    }
}

fn admit(door: &Door, hello: &[u8], connection: &Connection) -> Result<Admitted, CloseCode> {
    let hello: Hello = serde_json::from_slice(hello).map_err(|_| CloseCode::WrongVersion)?;
    if hello.v != WIRE_VERSION {
        return Err(CloseCode::WrongVersion);
    }
    let secret = decode_secret(&hello.secret).ok_or(CloseCode::NotInvited)?;
    if hello.project != *door.project {
        return Err(CloseCode::NotInvited);
    }
    let peer = connection.remote_id();
    let seat_ends = hello
        .seat
        .as_deref()
        .and_then(|seat| door.seat_key.check(seat, peer));
    let (link, admission) = door
        .hub
        .admit_guest(peer, &secret, seat_ends.is_some(), connection)?;
    let Admission {
        access,
        seat_needed,
    } = admission;
    let welcome = serde_json::json!(Welcome {
        v: WIRE_VERSION,
        access,
        seat_needed,
        pass: door.seat.token().filter(|_| door.has_relay),
    });
    Ok(Admitted {
        link,
        welcome: welcome.to_string().into_bytes(),
        // Who only watches does not need the seat to stay.
        seat_ends: seat_ends.filter(|_| access == Access::Editor),
    })
}

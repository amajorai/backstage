//! The host's side: waits for guests and lets in only those with an invite.

use std::sync::Arc;

use iroh::endpoint::{Connection, Incoming, RecvStream, SendStream};
use iroh::Endpoint;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::timeout;

use super::hub::{Hub, Link};
use super::limits::{HANDSHAKE_TIMEOUT, MAX_HANDSHAKE_BYTES, MAX_PENDING};
use super::link;
use super::ticket::decode_secret;
use super::wire::{read_frame, CloseCode, Frame, Hello, Welcome, WIRE_VERSION};

/// Runs until the endpoint is closed.
pub async fn accept(endpoint: Endpoint, hub: Arc<Hub>, project: Arc<str>) {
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
        tokio::spawn(serve(incoming, hub.clone(), project.clone(), permit));
    }
}

async fn serve(
    incoming: Incoming,
    hub: Arc<Hub>,
    project: Arc<str>,
    permit: OwnedSemaphorePermit,
) {
    let greeting = timeout(HANDSHAKE_TIMEOUT, greet(incoming)).await;
    let Ok(Some((connection, send, recv, hello))) = greeting else {
        return;
    };
    let admitted = admit(&hub, &project, &hello, &connection);
    drop(permit);
    match admitted {
        Ok((link, welcome)) => {
            link::run(&hub, link, &connection, send, recv, Some(welcome)).await;
        }
        Err(code) => code.close(&connection),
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

fn admit(
    hub: &Hub,
    project: &str,
    hello: &[u8],
    connection: &Connection,
) -> Result<(Link, Vec<u8>), CloseCode> {
    let hello: Hello = serde_json::from_slice(hello).map_err(|_| CloseCode::WrongVersion)?;
    if hello.v != WIRE_VERSION {
        return Err(CloseCode::WrongVersion);
    }
    let secret = decode_secret(&hello.secret).ok_or(CloseCode::NotInvited)?;
    if hello.project != project {
        return Err(CloseCode::NotInvited);
    }
    let (link, access) = hub.admit_guest(connection.remote_id(), &secret, connection)?;
    let welcome = serde_json::json!(Welcome {
        v: WIRE_VERSION,
        access,
    });
    Ok((link, welcome.to_string().into_bytes()))
}

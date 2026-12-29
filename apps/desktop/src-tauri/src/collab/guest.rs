//! The guest's side: finds the host through the ticket, shows the invite, and
//! comes back after a lost connection until the user leaves or the host says
//! that it is over.

use std::sync::Arc;

use iroh::endpoint::{Connection, RecvStream, SendStream};
use iroh::Endpoint;
use tokio::sync::watch;
use tokio::time::{sleep, timeout};

use super::hub::{EndReason, Hub};
use super::invites::Access;
use super::limits::{CONNECT_TIMEOUT, MAX_HANDSHAKE_BYTES, RETRY_FIRST, RETRY_MAX};
use super::link;
use super::ticket::{encode_secret, Ticket};
use super::wire::{
    read_frame, remote_close_code, write_frame, CloseCode, Frame, Hello, Welcome, ALPN,
    WIRE_VERSION,
};

/// A host that let this app in.
pub struct Reached {
    pub access: Access,
    connection: Connection,
    send: SendStream,
    recv: RecvStream,
}

#[derive(Debug)]
pub enum KnockError {
    Unreachable,
    Refused(CloseCode),
}

impl KnockError {
    /// The sentence shown to the person who tried to join.
    pub fn message(&self) -> &'static str {
        match self {
            Self::Refused(CloseCode::InviteUsed) => {
                "Someone else already joined with this invite. Ask the host for a new one."
            }
            Self::Refused(CloseCode::WrongVersion) => {
                "The host has a different version of Backstage. Update both apps and try again."
            }
            Self::Refused(CloseCode::Full) => "This session is full.",
            Self::Refused(CloseCode::HostClosed) => "The host has ended this session.",
            Self::Refused(CloseCode::NotInvited | CloseCode::Removed) => {
                "This invite is no longer valid. Ask the host for a new one."
            }
            Self::Refused(_) | Self::Unreachable => {
                "The host cannot be reached. The session must be open on the host's computer, and both computers must be on the same network or VPN."
            }
        }
    }
}

/// One attempt to reach the host and be let in.
pub async fn knock(endpoint: &Endpoint, ticket: &Ticket) -> Result<Reached, KnockError> {
    timeout(CONNECT_TIMEOUT, try_knock(endpoint, ticket))
        .await
        .unwrap_or(Err(KnockError::Unreachable))
}

async fn try_knock(endpoint: &Endpoint, ticket: &Ticket) -> Result<Reached, KnockError> {
    // iroh checks that the other side holds the key named in the ticket, so
    // the secret below only ever goes to the host that made the invite.
    let connection = endpoint
        .connect(ticket.host_addr(), ALPN)
        .await
        .map_err(|_| KnockError::Unreachable)?;
    let refused = |connection: &Connection| {
        remote_close_code(connection).map_or(KnockError::Unreachable, KnockError::Refused)
    };
    let (mut send, mut recv) = connection
        .open_bi()
        .await
        .map_err(|_| refused(&connection))?;
    let hello = serde_json::json!(Hello {
        v: WIRE_VERSION,
        project: ticket.project.clone(),
        secret: encode_secret(&ticket.secret),
    });
    write_frame(&mut send, hello.to_string().as_bytes())
        .await
        .map_err(|_| refused(&connection))?;
    let Ok(Frame::Message(answer)) = read_frame(&mut recv, MAX_HANDSHAKE_BYTES).await else {
        return Err(refused(&connection));
    };
    let welcome: Welcome = serde_json::from_slice(&answer)
        .map_err(|_| KnockError::Refused(CloseCode::WrongVersion))?;
    if welcome.v != WIRE_VERSION {
        return Err(KnockError::Refused(CloseCode::WrongVersion));
    }
    Ok(Reached {
        access: welcome.access,
        connection,
        send,
        recv,
    })
}

/// Resolves when this app leaves.
pub async fn stopped(stop: &mut watch::Receiver<bool>) {
    let _ = stop.wait_for(|stop| *stop).await;
}

/// Stays in the session after the first `knock`.
pub async fn stay(
    endpoint: Endpoint,
    hub: Arc<Hub>,
    ticket: Ticket,
    first: Reached,
    mut stop: watch::Receiver<bool>,
) {
    let mut reached = first;
    loop {
        let Reached {
            connection,
            send,
            recv,
            ..
        } = reached;
        let Some(link) = hub.admit_host(ticket.host, &connection) else {
            return;
        };
        let code = link::run(&hub, link, &connection, send, recv, None).await;
        if let Some(reason) = code.and_then(EndReason::of) {
            hub.ended(reason);
            return;
        }
        let mut pause = RETRY_FIRST;
        reached = loop {
            tokio::select! {
                () = stopped(&mut stop) => return,
                () = sleep(pause) => {}
            }
            pause = (pause * 2).min(RETRY_MAX);
            let answer = tokio::select! {
                () = stopped(&mut stop) => return,
                answer = knock(&endpoint, &ticket) => answer,
            };
            match answer {
                Ok(again) => break again,
                Err(KnockError::Unreachable) => {}
                Err(KnockError::Refused(code)) => {
                    if let Some(reason) = EndReason::of(code) {
                        hub.ended(reason);
                        return;
                    }
                }
            }
        };
    }
}

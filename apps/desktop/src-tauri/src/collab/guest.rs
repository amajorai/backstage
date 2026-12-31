//! The guest's side: finds the host through the ticket, shows the invite, and
//! comes back after a lost connection until the user leaves or the host says
//! that it is over.

use std::sync::Arc;

use iroh::endpoint::{Connection, RecvStream, SendStream};
use iroh::{Endpoint, EndpointId, RelayUrl};
use tokio::sync::watch;
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};

use super::gateway::{Gateway, GatewayError, Refusal};
use super::hub::{Admission, EndReason, Hub};
use super::limits::{CONNECT_TIMEOUT, MAX_HANDSHAKE_BYTES, RETRY_FIRST, RETRY_MAX};
use super::link;
use super::seat::OwnSeat;
use super::ticket::{encode_secret, Ticket};
use super::wire::{
    read_frame, remote_close_code, write_frame, CloseCode, Frame, Hello, Welcome, ALPN,
    WIRE_VERSION,
};

/// A host that let this app in.
pub struct Reached {
    pub admission: Admission,
    /// The host's pass for the relay as it is now.
    pass: Option<String>,
    connection: Connection,
    send: SendStream,
    recv: RecvStream,
}

#[derive(Debug)]
pub enum KnockError {
    Unreachable,
    Refused(CloseCode),
}

/// What became of the relay in the invite.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RelayUse {
    /// The invite names none.
    NotOffered,
    /// Our relay lets this app in.
    Ready,
    /// The pass in the invite is over.
    PassEnded,
    /// It has no place left for this session.
    Full,
    /// The gateway did not answer, or does not know this relay.
    NoAnswer,
}

/// Registers this app for the relay in the invite. Returns the relays to use,
/// which are none unless the gateway says that the one in the invite is ours:
/// a link must not be able to send this app to a server of somebody else.
pub async fn open_relay(
    gateway: &Gateway,
    ticket: &Ticket,
    own_id: EndpointId,
) -> (RelayUse, Vec<RelayUrl>) {
    let (Some(relay), Some(pass)) = (&ticket.relay, &ticket.pass) else {
        return (RelayUse::NotOffered, Vec::new());
    };
    let unused = match gateway.guest(pass, own_id).await {
        Ok(relays) if relays.contains(relay) => return (RelayUse::Ready, relays),
        Err(GatewayError::Refused(Refusal::PassEnded)) => RelayUse::PassEnded,
        Err(GatewayError::Refused(Refusal::SessionFull)) => RelayUse::Full,
        Ok(_) | Err(_) => RelayUse::NoAnswer,
    };
    (unused, Vec::new())
}

impl KnockError {
    /// The sentence shown to the person who tried to join.
    pub fn message(&self, relay: RelayUse) -> &'static str {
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
            Self::Refused(_) | Self::Unreachable => match relay {
                RelayUse::NotOffered => {
                    "The host cannot be reached. The session must be open on the host's computer, and both computers must be on the same network or VPN."
                }
                RelayUse::Ready => {
                    "The host cannot be reached. The session must be open on the host's computer, and that computer must be online."
                }
                RelayUse::PassEnded => {
                    "The host cannot be reached directly, and this invite is too old for our relay. Ask the host for a new one."
                }
                RelayUse::Full => {
                    "The host cannot be reached directly, and our relay has no place left for this session."
                }
                RelayUse::NoAnswer => {
                    "The host cannot be reached directly, and our server for the relay does not answer. Check your internet connection and try again."
                }
            },
        }
    }
}

/// One attempt to reach the host and be let in.
pub async fn knock(
    endpoint: &Endpoint,
    ticket: &Ticket,
    seat: Option<String>,
) -> Result<Reached, KnockError> {
    timeout(CONNECT_TIMEOUT, try_knock(endpoint, ticket, seat))
        .await
        .unwrap_or(Err(KnockError::Unreachable))
}

async fn try_knock(
    endpoint: &Endpoint,
    ticket: &Ticket,
    seat: Option<String>,
) -> Result<Reached, KnockError> {
    // iroh checks that the other side holds the key named in the ticket, so
    // the secret and the seat below only ever go to the host that made the
    // invite.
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
        seat,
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
        admission: Admission {
            access: welcome.access,
            seat_needed: welcome.seat_needed,
        },
        pass: welcome.pass,
        connection,
        send,
        recv,
    })
}

/// Resolves when this app leaves.
pub async fn stopped(stop: &mut watch::Receiver<bool>) {
    let _ = stop.wait_for(|stop| *stop).await;
}

/// What a guest needs to come back to a session.
pub struct Visit {
    pub endpoint: Endpoint,
    pub hub: Arc<Hub>,
    pub ticket: Ticket,
    pub seat: Arc<OwnSeat>,
    pub gateway: Gateway,
}

/// Stays in the session after the first `knock`.
pub async fn stay(visit: Visit, first: Reached, mut stop: watch::Receiver<bool>) {
    let Visit {
        endpoint,
        hub,
        ticket,
        seat,
        gateway,
    } = visit;
    let mut may = first.admission;
    let mut pass = ticket.pass.clone();
    // Dropped, and with it ended, when this app leaves.
    let mut registering = JoinSet::new();
    let mut reached = first;
    loop {
        if reached.admission != may {
            may = reached.admission;
            hub.access_changed(may);
        }
        seat.set_needed(may.seat_needed);
        // The way through the relay has to stay open for longer than the pass
        // in the invite.
        if ticket.relay.is_some() && reached.pass.is_some() && reached.pass != pass {
            pass.clone_from(&reached.pass);
            registering.abort_all();
            let newest = reached.pass.take().unwrap_or_default();
            registering.spawn(gateway.clone().register(newest, endpoint.id()));
        }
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
                answer = knock(&endpoint, &ticket, seat.token()) => answer,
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

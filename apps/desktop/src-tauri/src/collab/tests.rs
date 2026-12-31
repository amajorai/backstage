//! Two apps on this computer, each with its own endpoint on 127.0.0.1. No
//! lookup service and no other computer takes part, and a relay only in
//! `relay`, which runs one of its own.

mod relay;
mod seats;

use std::sync::Arc;
use std::time::Duration;

use iroh::SecretKey;
use tokio::sync::mpsc;
use tokio::time::timeout;

use super::ask_seat::SeatAnswer;
use super::gateway::{Gateway, Refusal};
use super::guest::{knock, KnockError, RelayUse};
use super::hub::{EndReason, Event, Output, Sink};
use super::invites::Access;
use super::limits::MAX_FRAME_BYTES;
use super::net::{bind, Reach};
use super::seat::test_seats::{seat, signer};
use super::seat::{unix_now, SeatKey};
use super::ticket::Ticket;
use super::wire::{read_frame, write_frame, CloseCode, ALPN};
use super::{message_body, CollabState};

const PROJECT: &str = "rec-1";
const WAIT: Duration = Duration::from_secs(20);

/// One app: its state and everything its page was told.
struct App {
    state: CollabState,
    sink: Sink,
    told: mpsc::UnboundedReceiver<Output>,
}

impl App {
    /// An app with a seat, so what an invite allows is what a guest may do.
    fn new() -> Self {
        let app = Self::with(Reach::ThisComputer, "http://127.0.0.1:1");
        app.hold_seat(unix_now() + 3600);
        app
    }

    /// An app without a seat that asks the gateway at `gateway`.
    fn with(reach: Reach, gateway: &str) -> Self {
        let (sender, told) = mpsc::unbounded_channel();
        let key = SeatKey::of(signer().public());
        Self {
            state: CollabState::new(reach, key, Gateway::at(gateway)),
            sink: Arc::new(move |output| {
                let _ = sender.send(output);
            }),
            told,
        }
    }

    async fn host() -> (Self, String) {
        let app = Self::new();
        let peer_id = app.open().await;
        (app, peer_id)
    }

    async fn open(&self) -> String {
        self.state.host(PROJECT, self.sink.clone()).await.unwrap()
    }

    /// Gives this app a seat as a guest that ends at `exp`.
    fn hold_seat(&self, exp: u64) {
        let peer = self.state.guest_key().public();
        self.state.guest_seat.set(Some(seat(peer, exp)));
    }

    async fn join(&self, link: &str) -> Result<super::Joined, String> {
        self.state.join(link, PROJECT, self.sink.clone()).await
    }

    async fn next(&mut self) -> Output {
        timeout(WAIT, self.told.recv())
            .await
            .expect("nothing happened in time")
            .expect("the sink is gone")
    }

    async fn event(&mut self) -> Event {
        match self.next().await {
            Output::Event(event) => event,
            Output::Message { .. } => panic!("expected an event, got a message"),
        }
    }

    async fn message(&mut self) -> (String, Vec<u8>) {
        match self.next().await {
            Output::Message { peer, bytes } => (peer.to_string(), bytes),
            Output::Event(event) => panic!("expected a message, got {event:?}"),
        }
    }

    async fn invite(&self, access: Access) -> super::InviteLink {
        self.state.invite(access).await.unwrap()
    }
}

fn connected(peer: &str, access: Access, invite: Option<&str>) -> Event {
    Event::Connected {
        peer_id: peer.into(),
        access,
        invite_id: invite.map(Into::into),
        seat_needed: false,
    }
}

fn disconnected(peer: &str) -> Event {
    Event::Disconnected {
        peer_id: peer.into(),
    }
}

/// A host and a guest that has joined; returns their peer ids too.
async fn session(access: Access) -> (App, String, App, String, super::InviteLink) {
    let (mut host, host_id) = App::host().await;
    let invite = host.invite(access).await;
    let mut guest = App::new();
    let joined = guest.join(&invite.link).await.unwrap();
    assert_eq!(joined.host_peer_id, host_id);
    assert_eq!(joined.access, access);
    let guest_id = joined.peer_id;
    assert_eq!(
        host.event().await,
        connected(&guest_id, access, Some(&invite.id))
    );
    assert_eq!(
        guest.event().await,
        connected(&host_id, Access::Editor, None)
    );
    (host, host_id, guest, guest_id, invite)
}

#[tokio::test(flavor = "multi_thread")]
async fn messages_go_both_ways_in_order() {
    let (mut host, host_id, mut guest, guest_id, _) = session(Access::Editor).await;
    for number in 0..50u8 {
        guest.state.send(&host_id, vec![number]).unwrap();
        host.state.send(&guest_id, vec![number, number]).unwrap();
    }
    for number in 0..50u8 {
        assert_eq!(host.message().await, (guest_id.clone(), vec![number]));
        assert_eq!(
            guest.message().await,
            (host_id.clone(), vec![number, number])
        );
    }
    let largest = vec![9; MAX_FRAME_BYTES];
    host.state.send(&guest_id, largest.clone()).unwrap();
    assert!(guest.message().await.1 == largest);
    assert!(host
        .state
        .send(&guest_id, vec![0; MAX_FRAME_BYTES + 1])
        .is_err());
    assert!(host.state.send(&guest_id, Vec::new()).is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn only_an_invite_of_this_session_opens_it() {
    let (host, _) = App::host().await;
    let invite = host.invite(Access::Viewer).await;

    // Somebody who knows the address but not the secret.
    let mut forged = Ticket::parse(&invite.link).unwrap();
    forged.secret = [0; 32];
    let stranger = App::new();
    let error = stranger.join(&forged.link().unwrap()).await.unwrap_err();
    assert!(error.contains("no longer valid"), "{error}");

    // Another project never even connects.
    let error = stranger
        .state
        .join(&invite.link, "rec-2", stranger.sink.clone())
        .await
        .unwrap_err();
    assert!(error.contains("different recording"), "{error}");

    // The first app that uses the invite keeps it.
    let guest = App::new();
    assert_eq!(
        guest.join(&invite.link).await.unwrap().access,
        Access::Viewer
    );
    let error = stranger.join(&invite.link).await.unwrap_err();
    assert!(error.contains("already joined"), "{error}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_host_drops_an_app_that_does_not_greet_properly() {
    let (mut host, _) = App::host().await;
    let ticket = Ticket::parse(&host.invite(Access::Editor).await.link).unwrap();
    let endpoint = bind(SecretKey::generate(), Reach::ThisComputer, false, &[])
        .await
        .unwrap();
    for hello in [&b"not json"[..], &[b' '; 4096][..]] {
        let connection = endpoint.connect(ticket.host_addr(), ALPN).await.unwrap();
        let (mut send, mut recv) = connection.open_bi().await.unwrap();
        let _ = write_frame(&mut send, hello).await;
        let answer = timeout(WAIT, read_frame(&mut recv, MAX_FRAME_BYTES))
            .await
            .expect("the host kept the connection");
        assert!(answer.is_err());
    }
    // The page never heard of any of it, and real guests still get in.
    assert!(host.told.try_recv().is_err());
    assert!(knock(&endpoint, &ticket, None).await.is_ok());
    assert!(matches!(host.event().await, Event::Connected { .. }));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_guest_comes_back_after_a_lost_connection() {
    let (mut host, host_id, mut guest, guest_id, invite) = session(Access::Editor).await;
    host.state.current().unwrap().hub.cut_connections();
    assert_eq!(host.event().await, disconnected(&guest_id));
    assert_eq!(guest.event().await, disconnected(&host_id));
    assert_eq!(
        host.event().await,
        connected(&guest_id, Access::Editor, Some(&invite.id))
    );
    assert_eq!(
        guest.event().await,
        connected(&host_id, Access::Editor, None)
    );
    guest.state.send(&host_id, b"back".to_vec()).unwrap();
    assert_eq!(host.message().await, (guest_id, b"back".to_vec()));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_leaving_guest_delivers_its_last_message_and_may_come_back() {
    let (mut host, host_id, guest, guest_id, invite) = session(Access::Editor).await;
    let last = vec![5; 2 * 1024 * 1024];
    guest.state.send(&host_id, last.clone()).unwrap();
    guest.state.leave().await;
    assert!(host.message().await == (guest_id.clone(), last));
    assert_eq!(host.event().await, disconnected(&guest_id));
    assert!(guest.state.current().is_none());

    assert_eq!(guest.join(&invite.link).await.unwrap().peer_id, guest_id);
    assert_eq!(
        host.event().await,
        connected(&guest_id, Access::Editor, Some(&invite.id))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_session_ends_for_everyone_when_the_host_closes() {
    let (host, host_id, mut guest, guest_id, invite) = session(Access::Editor).await;
    host.state.send(&guest_id, b"last".to_vec()).unwrap();
    host.state.leave().await;
    assert_eq!(guest.message().await, (host_id.clone(), b"last".to_vec()));
    assert_eq!(guest.event().await, disconnected(&host_id));
    assert_eq!(
        guest.event().await,
        Event::Ended {
            reason: EndReason::HostClosed
        }
    );

    // The next session of the same host has another key: old links are dead.
    let next_id = host.state.host(PROJECT, host.sink.clone()).await.unwrap();
    assert_ne!(next_id, host_id);
    let late = App::new();
    assert!(late.join(&invite.link).await.is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_removed_guest_is_out_and_stays_out() {
    let (mut host, host_id, mut guest, guest_id, invite) = session(Access::Editor).await;
    assert!(host.state.revoke(&invite.id));
    assert_eq!(host.event().await, disconnected(&guest_id));
    assert_eq!(guest.event().await, disconnected(&host_id));
    assert_eq!(
        guest.event().await,
        Event::Ended {
            reason: EndReason::Removed
        }
    );
    let error = guest.join(&invite.link).await.unwrap_err();
    assert!(error.contains("no longer valid"), "{error}");
}

#[tokio::test(flavor = "multi_thread")]
async fn leaving_stops_a_join_that_still_waits() {
    let (host, _) = App::host().await;
    let mut ticket = Ticket::parse(&host.invite(Access::Editor).await.link).unwrap();
    // Nobody has this key, so nobody answers.
    ticket.host = SecretKey::generate().public();
    let link = ticket.link().unwrap();
    let guest = Arc::new(App::new());
    let joining = tokio::spawn({
        let guest = guest.clone();
        async move { guest.join(&link).await.map(|_| ()) }
    });
    timeout(WAIT, async {
        while guest.state.current().is_none() && !joining.is_finished() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    })
    .await
    .unwrap();
    guest.state.leave().await;
    assert!(timeout(WAIT, joining).await.unwrap().unwrap().is_err());
    assert!(guest.state.current().is_none());
}

#[test]
fn every_refusal_has_a_sentence() {
    for error in [
        KnockError::Unreachable,
        KnockError::Refused(CloseCode::InviteUsed),
        KnockError::Refused(CloseCode::NotInvited),
        KnockError::Refused(CloseCode::WrongVersion),
        KnockError::Refused(CloseCode::Full),
        KnockError::Refused(CloseCode::HostClosed),
    ] {
        for relay in [
            RelayUse::NotOffered,
            RelayUse::Ready,
            RelayUse::PassEnded,
            RelayUse::Full,
            RelayUse::NoAnswer,
        ] {
            assert!(error.message(relay).ends_with('.'));
        }
    }
}

#[test]
fn the_page_reads_events_and_messages_in_this_form() {
    let event = connected("ab", Access::Viewer, Some("i1"));
    assert_eq!(
        serde_json::to_string(&event).unwrap(),
        r#"{"type":"connected","peerId":"ab","access":"viewer","inviteId":"i1","seatNeeded":false}"#
    );
    let access = Event::Access {
        access: Access::Viewer,
        seat_needed: true,
    };
    assert_eq!(
        serde_json::to_string(&access).unwrap(),
        r#"{"type":"access","access":"viewer","seatNeeded":true}"#
    );
    let answer = |answer: SeatAnswer| serde_json::to_string(&answer).unwrap();
    assert_eq!(
        answer(SeatAnswer::Granted {
            expires_at: "2027-01-01T00:00:00Z".into()
        }),
        r#"{"outcome":"granted","expiresAt":"2027-01-01T00:00:00Z"}"#
    );
    assert_eq!(
        answer(SeatAnswer::Refused {
            reason: Refusal::NoTeamPlan
        }),
        r#"{"outcome":"refused","reason":"noTeamPlan"}"#
    );
    assert_eq!(
        answer(SeatAnswer::Unreachable),
        r#"{"outcome":"unreachable"}"#
    );
    let ended = Event::Ended {
        reason: EndReason::HostClosed,
    };
    assert_eq!(
        serde_json::to_string(&ended).unwrap(),
        r#"{"type":"ended","reason":"hostClosed"}"#
    );
    let peer = SecretKey::generate().public();
    let body = message_body(&peer, b"xyz");
    assert_eq!(body[0], 64);
    assert_eq!(&body[1..65], peer.to_string().as_bytes());
    assert_eq!(&body[65..], b"xyz");
}

//! The relay as a fallback: a real iroh relay and a small gateway, both on
//! this computer. The relay lets in only the apps the gateway registered.

use std::collections::HashSet;
use std::sync::Mutex;

use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use iroh::test_utils::run_relay_server_with_access;
use iroh_relay::server::{Access as RelayAccess, AccessControl, ClientRequest, Server};
use serde_json::{json, Value};

use super::*;
use crate::collab::gateway::Licence;

#[derive(Debug, Default)]
struct Registered(Mutex<HashSet<String>>);

impl AccessControl for Registered {
    async fn on_connect(&self, request: &ClientRequest) -> RelayAccess {
        let peer = request.endpoint_id().to_string();
        if self.0.lock().unwrap().contains(&peer) {
            RelayAccess::Allow
        } else {
            RelayAccess::Deny { reason: None }
        }
    }
}

struct Servers {
    gateway: String,
    registered: Arc<Registered>,
    /// The passes a guest came with.
    passes: Arc<Mutex<Vec<String>>>,
    /// Seats the gateway gives out end this many seconds from now.
    lasting: Arc<Mutex<u64>>,
    _relay: Server,
}

/// `guests`: whether the gateway registers guests with the relay.
async fn servers(guests: bool) -> Servers {
    let registered = Arc::new(Registered::default());
    let (_, url, relay) = run_relay_server_with_access(false, registered.clone())
        .await
        .unwrap();
    let relays = json!([{"region": "here", "url": url.to_string()}]);
    let passes: Arc<Mutex<Vec<String>>> = Arc::default();
    let lasting = Arc::new(Mutex::new(3600));

    let on_seat = {
        let (registered, relays, lasting) = (registered.clone(), relays.clone(), lasting.clone());
        move |Json(body): Json<Value>| async move {
            let id = body["endpointId"].as_str().unwrap().to_string();
            registered.0.lock().unwrap().insert(id.clone());
            let exp = unix_now() + *lasting.lock().unwrap();
            Json(json!({
                "seat": seat(id.parse().unwrap(), exp), "plan": "team", "seats": 2,
                "expiresAt": "2027-01-01T00:00:00Z", "relays": relays,
            }))
        }
    };
    let on_guest = {
        let (registered, passes) = (registered.clone(), passes.clone());
        move |Json(body): Json<Value>| async move {
            let pass = body["pass"].as_str().unwrap().to_string();
            passes.lock().unwrap().push(pass);
            if !guests {
                let no = json!({"error": "Over", "reason": "pass_ended"});
                return (StatusCode::FORBIDDEN, Json(no));
            }
            let id = body["endpointId"].as_str().unwrap().to_string();
            registered.0.lock().unwrap().insert(id);
            (StatusCode::OK, Json(json!({"relays": relays})))
        }
    };
    let router = Router::new()
        .route("/seat", post(on_seat))
        .route("/guest", post(on_guest));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let gateway = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await });
    Servers {
        gateway,
        registered,
        passes,
        lasting,
        _relay: relay,
    }
}

fn licence() -> Licence {
    Licence {
        license_key: "key".into(),
        activation_id: "activation".into(),
    }
}

async fn hosting(servers: &Servers, reach: Reach) -> (App, String) {
    let host = App::with(reach, &servers.gateway);
    let answer = host.state.seat(true, &licence()).await;
    assert!(matches!(answer, SeatAnswer::Granted { .. }));
    let peer_id = host.open().await;
    (host, peer_id)
}

#[tokio::test(flavor = "multi_thread")]
async fn two_apps_without_a_direct_way_meet_through_the_relay() {
    let servers = servers(true).await;
    let (mut host, host_id) = hosting(&servers, Reach::RelayOnly).await;
    let invite = host.invite(Access::Editor).await;
    let ticket = Ticket::parse(&invite.link).unwrap();
    assert!(ticket.addresses.is_empty() && ticket.relay.is_some());

    let mut guest = App::with(Reach::RelayOnly, &servers.gateway);
    let answer = guest.state.seat(false, &licence()).await;
    assert!(matches!(answer, SeatAnswer::Granted { .. }));
    let joined = guest.join(&invite.link).await.unwrap();
    assert_eq!((joined.access, joined.seat_needed), (Access::Editor, false));
    assert_eq!(*servers.passes.lock().unwrap(), [ticket.pass.unwrap()]);

    assert!(matches!(host.event().await, Event::Connected { .. }));
    assert!(matches!(guest.event().await, Event::Connected { .. }));
    assert!(!host.state.current().unwrap().hub.is_direct());
    let bytes = vec![7; 1024 * 1024];
    guest.state.send(&host_id, bytes.clone()).unwrap();
    assert!(host.message().await.1 == bytes);
    host.state.send(&joined.peer_id, b"hello".to_vec()).unwrap();
    assert_eq!(guest.message().await.1, b"hello");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_direct_way_is_taken_when_there_is_one() {
    let servers = servers(true).await;
    let (mut host, _) = hosting(&servers, Reach::ThisComputer).await;
    let invite = host.invite(Access::Viewer).await;
    let ticket = Ticket::parse(&invite.link).unwrap();
    assert!(!ticket.addresses.is_empty() && ticket.relay.is_some());
    let guest = App::with(Reach::ThisComputer, &servers.gateway);
    guest.join(&invite.link).await.unwrap();
    host.event().await;
    let hub = host.state.current().unwrap().hub.clone();
    timeout(WAIT, async {
        while !hub.is_direct() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("the packets still go through the relay");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_guest_the_gateway_refuses_goes_directly_or_not_at_all() {
    let servers = servers(false).await;
    let (host, _) = hosting(&servers, Reach::RelayOnly).await;
    let link = host.invite(Access::Viewer).await.link;
    let guest = App::with(Reach::ThisComputer, &servers.gateway);
    let error = guest.join(&link).await.unwrap_err();
    assert!(error.contains("too old for our relay"), "{error}");
    let guest_id = guest.state.guest_key().public().to_string();
    assert!(!servers.registered.0.lock().unwrap().contains(&guest_id));

    // On the same network the relay is not missed.
    let (host, _) = hosting(&servers, Reach::ThisComputer).await;
    let link = host.invite(Access::Viewer).await.link;
    assert!(guest.join(&link).await.is_ok());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_relay_that_the_gateway_does_not_name_is_never_used() {
    let ours = servers(true).await;
    let theirs = servers(true).await;
    let (host, _) = hosting(&theirs, Reach::RelayOnly).await;
    let link = host.invite(Access::Viewer).await.link;
    let guest = App::with(Reach::RelayOnly, &ours.gateway);
    assert!(guest.join(&link).await.is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_renewed_pass_reaches_the_guests_and_new_invites() {
    let servers = servers(true).await;
    let (mut host, host_id) = hosting(&servers, Reach::ThisComputer).await;
    let invite = host.invite(Access::Viewer).await;
    let mut guest = App::with(Reach::ThisComputer, &servers.gateway);
    guest.join(&invite.link).await.unwrap();
    guest.event().await;
    host.event().await;

    *servers.lasting.lock().unwrap() = 7200;
    let answer = host.state.seat(true, &licence()).await;
    assert!(matches!(answer, SeatAnswer::Granted { .. }));
    // One short break, and both are back.
    assert_eq!(guest.event().await, disconnected(&host_id));
    assert_eq!(
        guest.event().await,
        connected(&host_id, Access::Editor, None)
    );
    let ticket = Ticket::parse(&host.invite(Access::Viewer).await.link).unwrap();
    let newest = ticket.pass.unwrap();
    assert_ne!(
        Some(&newest),
        Ticket::parse(&invite.link).unwrap().pass.as_ref()
    );
    timeout(WAIT, async {
        while servers.passes.lock().unwrap().last() != Some(&newest) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("the guest did not register again");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_seat_that_comes_during_the_session_makes_an_editor() {
    let servers = servers(true).await;
    let (mut host, host_id) = hosting(&servers, Reach::ThisComputer).await;
    let invite = host.invite(Access::Editor).await;
    let mut guest = App::with(Reach::ThisComputer, &servers.gateway);
    assert!(guest.join(&invite.link).await.unwrap().seat_needed);
    assert_eq!(
        guest.event().await,
        connected(&host_id, Access::Editor, None)
    );
    host.event().await;
    guest.state.seat(false, &licence()).await;
    assert_eq!(guest.event().await, disconnected(&host_id));
    assert_eq!(
        guest.event().await,
        Event::Access {
            access: Access::Editor,
            seat_needed: false
        }
    );
    // An invite without a seat of its own: an ended pass is not handed on.
    *servers.lasting.lock().unwrap() = 0;
    host.state.seat(true, &licence()).await;
    let ticket = Ticket::parse(&host.invite(Access::Editor).await.link).unwrap();
    assert!(ticket.relay.is_none() && ticket.pass.is_none());
}

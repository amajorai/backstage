//! Who may edit: an editor invite counts only together with a seat.

use super::*;
use crate::collab::changes::frame_of;
use crate::collab::seat::test_seats::sign;

/// Joins with an editor invite and says what the host made of it.
async fn joined_as(host: &mut App, guest: &App) -> (Access, bool) {
    let invite = host.invite(Access::Editor).await;
    let joined = guest.join(&invite.link).await.unwrap();
    assert_eq!(
        host.event().await,
        Event::Connected {
            peer_id: joined.peer_id,
            access: joined.access,
            invite_id: Some(invite.id),
            seat_needed: joined.seat_needed,
        }
    );
    (joined.access, joined.seat_needed)
}

const WATCHES: (Access, bool) = (Access::Viewer, true);
const EDITS: (Access, bool) = (Access::Editor, false);

#[tokio::test(flavor = "multi_thread")]
async fn an_editor_without_a_valid_seat_only_watches() {
    let (mut host, _) = App::host().await;
    let hour = unix_now() + 3600;

    let guest = App::new();
    assert_eq!(joined_as(&mut host, &guest).await, EDITS);

    let stranger = SecretKey::generate().public();
    let own_text = |app: &App| {
        let peer = app.state.guest_key().public();
        sign(
            &SecretKey::generate(),
            &format!(r#"{{"v":1,"endpoint":"{peer}","exp":{hour}}}"#),
        )
    };
    for case in ["none", "of another app", "ended", "self made", "no seat"] {
        let guest = App::new();
        let token = match case {
            "none" => None,
            "of another app" => Some(seat(stranger, hour)),
            "ended" => Some(seat(guest.state.guest_key().public(), unix_now() - 3600)),
            "self made" => Some(own_text(&guest)),
            _ => Some("no.seat".into()),
        };
        guest.state.guest_seat.set(token);
        assert_eq!(joined_as(&mut host, &guest).await, WATCHES, "{case}");
        guest.state.leave().await;
        assert!(matches!(host.event().await, Event::Disconnected { .. }));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn watching_needs_no_seat() {
    let (host, _) = App::host().await;
    let invite = host.invite(Access::Viewer).await;
    let guest = App::with(Reach::ThisComputer, "http://127.0.0.1:1");
    let joined = guest.join(&invite.link).await.unwrap();
    assert_eq!((joined.access, joined.seat_needed), (Access::Viewer, false));
}

#[tokio::test(flavor = "multi_thread")]
async fn changes_of_a_watching_guest_never_reach_the_page_of_the_host() {
    let update = frame_of(r#"{"type":"update","origin":"a"}"#);
    let presence = frame_of(r#"{"type":"presence","peerId":"a"}"#);

    let (mut host, host_id) = App::host().await;
    let guest = App::with(Reach::ThisComputer, "http://127.0.0.1:1");
    assert_eq!(joined_as(&mut host, &guest).await, WATCHES);
    guest.state.send(&host_id, update.clone()).unwrap();
    guest
        .state
        .send(&host_id, b"not a message".to_vec())
        .unwrap();
    guest.state.send(&host_id, presence.clone()).unwrap();
    assert!(host.message().await.1 == presence);
    guest.state.leave().await;
    host.event().await;

    // An editor's changes do, and the guest gets everything of the host.
    let mut guest = App::new();
    assert_eq!(joined_as(&mut host, &guest).await, EDITS);
    guest.state.send(&host_id, update.clone()).unwrap();
    let (guest_id, bytes) = host.message().await;
    assert!(bytes == update);
    host.state.send(&guest_id, update.clone()).unwrap();
    guest.event().await;
    assert!(guest.message().await.1 == update);
}

/// How a session goes on for a guest whose seat ends in it: `later` is the
/// seat it has by then.
async fn after_the_seat_ended(renewed: bool) -> (App, App, String, String) {
    // The host counts a seat five minutes longer.
    let ends_soon = unix_now() - 5 * 60 + 3;
    let (mut host, host_id) = App::host().await;
    let mut guest = App::new();
    guest.hold_seat(ends_soon);
    assert_eq!(joined_as(&mut host, &guest).await, EDITS);
    let guest_id = guest.state.guest_key().public().to_string();
    assert!(matches!(guest.event().await, Event::Connected { .. }));
    if renewed {
        guest.hold_seat(unix_now() + 3600);
    }
    assert_eq!(host.event().await, disconnected(&guest_id));
    assert_eq!(guest.event().await, disconnected(&host_id));
    (host, guest, host_id, guest_id)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_seat_that_ends_in_a_session_leaves_the_guest_watching() {
    let (mut host, mut guest, host_id, _) = after_the_seat_ended(false).await;
    assert!(matches!(
        host.event().await,
        Event::Connected {
            access: Access::Viewer,
            seat_needed: true,
            ..
        }
    ));
    // The guest hears it before it is connected again.
    assert_eq!(
        guest.event().await,
        Event::Access {
            access: Access::Viewer,
            seat_needed: true
        }
    );
    assert_eq!(
        guest.event().await,
        connected(&host_id, Access::Editor, None)
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_renewed_seat_keeps_the_guest_an_editor() {
    let (mut host, mut guest, host_id, _) = after_the_seat_ended(true).await;
    assert!(matches!(
        host.event().await,
        Event::Connected {
            access: Access::Editor,
            seat_needed: false,
            ..
        }
    ));
    assert_eq!(
        guest.event().await,
        connected(&host_id, Access::Editor, None)
    );
}

//! The sign-in flow: start it, wait for Google's redirect on the loopback
//! listener, trade the code for tokens, check the channel, store the
//! sign-in, and tell the web view how it ended.
//!
//! The web view gets Google's consent page URL from `youtube_oauth_initiate`
//! and opens it in the browser. When the flow ends it receives the
//! `yt_oauth_complete` event with the outcome and the channel's public
//! details only; tokens stay in secure storage.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::Emitter;
use tokio::net::TcpStream;

use super::google::{self, Pkce};
use super::loopback::{self, Loopback, Redirect};
use super::session::REFRESHING;
use super::vault::{self, Channel, Client};
use super::{http_client, Failure};

const COMPLETE_EVENT: &str = "yt_oauth_complete";

/// The latest sign-in, if any. Starting a new one or cancelling ends it.
/// While it waits for the redirect its task is stopped, which closes the
/// listener, so a stale sign-in cannot report later. Once Google's code has
/// arrived a grant may exist, so it is only marked cancelled: it then
/// revokes the grant instead of storing it (`save_unless_cancelled`).
///
/// Lock order: `REFRESHING` (when needed) before `PENDING`, never the other
/// way, and `PENDING` is never held across an await.
static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

struct Pending {
    waiting: tokio::task::AbortHandle,
    ticket: Arc<Ticket>,
}

/// How one sign-in stands, shared by its task and `PENDING`.
#[derive(Default)]
struct Ticket {
    /// Set by a cancel or a newer sign-in: the grant must not be stored.
    cancelled: AtomicBool,
    /// Set once the sign-in is stored, so a cancel that lands after it can
    /// tell the web view the channel is signed in.
    saved: AtomicBool,
}

/// What the web view learns when a sign-in ends. No token, no secret.
#[derive(serde::Serialize, Clone, Default)]
struct Outcome {
    success: bool,
    error: Option<&'static str>,
    channel_id: Option<String>,
    channel_name: Option<String>,
    channel_thumbnail: Option<String>,
}

impl Outcome {
    fn signed_in(channel: Channel) -> Self {
        Self {
            success: true,
            error: None,
            channel_id: Some(channel.id),
            channel_name: Some(channel.title),
            channel_thumbnail: Some(channel.thumbnail),
        }
    }

    fn failed(failure: Failure) -> Self {
        Self {
            error: Some(failure.code()),
            ..Self::default()
        }
    }
}

/// Starts a sign-in with the OAuth client saved in Settings and returns
/// Google's consent page URL for the browser. The URL carries the PKCE
/// challenge and the state, never the client secret or the verifier.
#[tauri::command]
pub async fn youtube_oauth_initiate(app: tauri::AppHandle) -> Result<String, String> {
    let client = vault::client()?.ok_or(Failure::ClientMissing)?;
    let http = http_client()?;
    let loopback = Loopback::bind().await?;
    let redirect_uri = loopback.redirect_uri();
    let pkce = Pkce::new();
    let state = google::random_token(32);
    let url = google::authorize_url(&client.id, &redirect_uri, &pkce.challenge, &state);

    let ticket = Arc::new(Ticket::default());
    let flow = Flow {
        http,
        client,
        loopback,
        redirect_uri,
        verifier: pkce.verifier,
        state,
        ticket: Arc::clone(&ticket),
    };
    let waiting = tokio::spawn(flow.wait(app));
    replace_pending(Some(Pending {
        waiting: waiting.abort_handle(),
        ticket,
    }));
    Ok(url)
}

/// Ends the latest sign-in, if any (see `PENDING`). No event follows: the
/// web view already knows it cancelled. Returns true when that sign-in was
/// stored before the cancel landed, so the channel is signed in after all.
// `async`: it may wait on `PENDING` while a sign-in is being stored, so it
// runs off the main thread.
#[tauri::command(async)]
pub fn youtube_oauth_cancel() -> bool {
    replace_pending(None)
}

fn lock_pending() -> std::sync::MutexGuard<'static, Option<Pending>> {
    PENDING.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Puts `next` in place of the latest sign-in and ends that one. Returns
/// whether the ended sign-in had already been stored.
fn replace_pending(next: Option<Pending>) -> bool {
    let mut pending = lock_pending();
    match std::mem::replace(&mut *pending, next) {
        Some(old) => {
            old.ticket.cancelled.store(true, Ordering::SeqCst);
            old.waiting.abort();
            old.ticket.saved.load(Ordering::SeqCst)
        }
        None => false,
    }
}

/// Stores the sign-in through `save` unless it was cancelled; `Ok(false)`
/// when it was. The check and the save hold `PENDING`, as a cancel does, so
/// a cancel lands either before (nothing is stored) or after the save (and
/// then sees `saved`).
fn save_unless_cancelled(
    ticket: &Ticket,
    save: impl FnOnce() -> Result<(), Failure>,
) -> Result<bool, Failure> {
    let _no_cancel_meanwhile = lock_pending();
    if ticket.cancelled.load(Ordering::SeqCst) {
        return Ok(false);
    }
    save()?;
    ticket.saved.store(true, Ordering::SeqCst);
    Ok(true)
}

fn report(app: &tauri::AppHandle, outcome: Outcome) {
    let _ = app.emit_to(crate::security::MAIN_WINDOW_LABEL, COMPLETE_EVENT, outcome);
}

/// One sign-in. Owns its secrets and drops them when it ends.
struct Flow {
    http: reqwest::Client,
    client: Client,
    loopback: Loopback,
    redirect_uri: String,
    verifier: String,
    state: String,
    ticket: Arc<Ticket>,
}

impl Flow {
    /// Waits for Google's redirect. This task may be stopped at any point
    /// (`replace_pending`): no grant exists yet. Once the code is in, the
    /// rest runs in a task of its own that a cancel cannot stop halfway.
    async fn wait(self, app: tauri::AppHandle) {
        let Flow {
            http,
            client,
            loopback,
            redirect_uri,
            verifier,
            state,
            ticket,
        } = self;
        let failure = match loopback.wait(&state).await {
            Ok((Redirect::Code(code), stream)) => {
                let finish = Finish {
                    http,
                    client,
                    code,
                    verifier,
                    redirect_uri,
                    ticket,
                };
                tokio::spawn(finish.run(app, stream));
                return;
            }
            Ok((Redirect::Denied, mut stream)) => {
                loopback::finish(&mut stream, false).await;
                Failure::Cancelled
            }
            Err(failure) => failure,
        };
        report(&app, Outcome::failed(failure));
    }
}

/// The part of a sign-in after Google's code arrived.
struct Finish {
    http: reqwest::Client,
    client: Client,
    code: String,
    verifier: String,
    redirect_uri: String,
    ticket: Arc<Ticket>,
}

impl Finish {
    async fn run(self, app: tauri::AppHandle, mut stream: TcpStream) {
        let result = self.complete().await;
        loopback::finish(&mut stream, result.is_ok()).await;
        match result {
            Ok(channel) => report(&app, Outcome::signed_in(channel)),
            // The web view cancelled or started another sign-in: it is not
            // waiting for this one.
            Err(_) if self.ticket.cancelled.load(Ordering::SeqCst) => {}
            Err(failure) => report(&app, Outcome::failed(failure)),
        }
    }

    /// Trades the code for tokens, checks the grant and the channel, and
    /// stores the sign-in. A grant that cannot be used or kept, or that a
    /// cancel overtook, is revoked right away.
    async fn complete(&self) -> Result<Channel, Failure> {
        let http = &self.http;
        if self.ticket.cancelled.load(Ordering::SeqCst) {
            return Err(Failure::Cancelled);
        }
        let grant = google::exchange_code(
            http,
            &self.client,
            &self.code,
            &self.verifier,
            &self.redirect_uri,
        )
        .await?;
        if !google::has_scope(&grant.scope, google::SCOPE_READONLY) {
            google::revoke_quietly(http, &grant.refresh_token).await;
            return Err(Failure::ScopeMissing);
        }
        let channel = match google::fetch_channel(http, &grant.access_token).await {
            Ok(channel) => channel,
            Err(failure) => {
                google::revoke_quietly(http, &grant.refresh_token).await;
                return Err(failure);
            }
        };
        let saved = {
            // A refresh of the old sign-in that is still under way would
            // store its token over this one: wait for it, and keep new ones
            // out until the save is done.
            let _no_refresh_meanwhile = REFRESHING.lock().await;
            save_unless_cancelled(&self.ticket, || {
                vault::save_session(&grant.access_token, &grant.refresh_token, grant.expires_at, &channel)
            })
        };
        match saved {
            Ok(true) => Ok(channel),
            Ok(false) => {
                google::revoke_quietly(http, &grant.refresh_token).await;
                Err(Failure::Cancelled)
            }
            Err(failure) => {
                google::revoke_quietly(http, &grant.refresh_token).await;
                Err(failure)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_outcome_carries_no_token() {
        let signed_in = Outcome::signed_in(Channel {
            id: "UC1".into(),
            title: "Mine".into(),
            thumbnail: String::new(),
        });
        let json = serde_json::to_value(&signed_in).expect("json");
        let keys: Vec<&str> = json.as_object().expect("object").keys().map(String::as_str).collect();
        assert_eq!(keys.len(), 5);
        for key in keys {
            assert!(!key.contains("token") && !key.contains("secret"), "{key}");
        }
        let failed = serde_json::to_value(Outcome::failed(Failure::ScopeMissing)).expect("json");
        assert_eq!(failed["success"], false);
        assert_eq!(failed["error"], "scope_missing");
    }

    /// A sign-in waiting in `PENDING`, as `youtube_oauth_initiate` leaves it.
    fn start_pending() -> (tokio::task::JoinHandle<()>, Arc<Ticket>) {
        let waiting = tokio::spawn(std::future::pending::<()>());
        let ticket = Arc::new(Ticket::default());
        replace_pending(Some(Pending {
            waiting: waiting.abort_handle(),
            ticket: Arc::clone(&ticket),
        }));
        (waiting, ticket)
    }

    #[tokio::test]
    async fn a_cancel_lands_before_the_save_or_after_it() {
        let mut saves = 0;

        // Not cancelled: the save runs, and a cancel that lands after it
        // says the sign-in is stored, so the web view shows it.
        let (_done, stored) = start_pending();
        let first = save_unless_cancelled(&stored, || {
            saves += 1;
            Ok(())
        });
        assert_eq!(first.ok(), Some(true));
        assert!(replace_pending(None));

        // The person cancels first: the waiting task stops, the cancel says
        // nothing is stored, and a later save is refused, so the caller
        // revokes the grant instead.
        let (waiting, ticket) = start_pending();
        assert!(!replace_pending(None));
        assert!(ticket.cancelled.load(Ordering::SeqCst));
        assert!(waiting.await.expect_err("stopped").is_cancelled());
        let second = save_unless_cancelled(&ticket, || {
            saves += 1;
            Ok(())
        });
        assert_eq!(second.ok(), Some(false));
        assert!(!ticket.saved.load(Ordering::SeqCst));
        assert_eq!(saves, 1);

        // A save that fails is not reported as stored.
        let (_failed, unsaved) = start_pending();
        let third = save_unless_cancelled(&unsaved, || Err(Failure::StoreFailed));
        assert_eq!(third.err(), Some(Failure::StoreFailed));
        assert!(!replace_pending(None));

        // No sign-in waiting: a cancel has nothing stored to report.
        assert!(!replace_pending(None));
    }
}

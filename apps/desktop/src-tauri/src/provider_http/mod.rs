//! The one way AI provider requests leave Backstage.
//!
//! The window cannot call provider APIs itself (browser CORS), so it hands
//! each request to `provider_http_send` and reads the answer piece by piece
//! with `provider_http_read` (`src/lib/ai-providers/provider-fetch.ts`).
//!
//! What this module guarantees, whatever the window sends:
//! - Requests go only to the hosts of `hosts.rs`: the official API hosts of
//!   the provider catalog over https on the default port, Ollama and LM
//!   Studio on this computer, and the one custom endpoint whose origin the
//!   user allowed in a native dialog (`custom_endpoint.rs`). The list is
//!   compiled in and checked on every request. `localhost` is never looked
//!   up: it is pinned to 127.0.0.1 and ::1, and an answer from any other
//!   address is refused.
//! - Redirects are never followed: a redirect to another host would carry
//!   `x-api-key` style headers along.
//! - No `Origin`, `Referer` or cookie is sent. The caller cannot choose a
//!   proxy, and certificate checks cannot be turned off. Requests to this
//!   computer never go through a proxy; every other request must be https
//!   with TLS 1.2 or newer.
//! - Size and time are bounded: request body, response body, time to
//!   connect, time to the first byte, time between two pieces, the lifetime
//!   of one request, and the number of requests in flight (`table.rs`).
//!   What this module cannot bound is the size of the message the window
//!   hands to Tauri: it is in memory before any command runs.
//! - Only the app's own page in the main window may call these commands
//!   (`security::app_page_only` for the page, `caller` for the window), and a
//!   response can be read or cancelled only by the webview that asked.
//! - Errors are fixed codes. No URL, header or body ever reaches an error
//!   message or a log, because headers carry API keys.

pub mod custom_endpoint;
pub(crate) mod hosts;
pub(crate) mod request;
mod table;

use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::OnceLock;
use std::time::Duration;

use reqwest::Url;
use serde::Serialize;
use tauri::{State, Webview};

use request::ProviderRequest;
pub use table::ProviderHttpState;
use table::{stopped, Body, Stop, MAX_LIFETIME};

/// A generated image comes back as base64 inside JSON, tens of megabytes at most.
const MAX_RESPONSE_BYTES: u64 = 256 * 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// Until the response headers arrive. Image models can take minutes.
pub(crate) const HEAD_TIMEOUT: Duration = Duration::from_secs(300);
/// Between two pieces of a response body.
pub(crate) const IDLE_TIMEOUT: Duration = Duration::from_secs(300);

const MORE_FOLLOWS: u8 = 0;
const END_OF_BODY: u8 = 1;

pub(crate) const ERR_REFUSED: &str = "provider_http:refused";
pub(crate) const ERR_BAD_REQUEST: &str = "provider_http:bad_request";
pub(crate) const ERR_TOO_LARGE: &str = "provider_http:too_large";
pub(crate) const ERR_BUSY: &str = "provider_http:busy";
pub(crate) const ERR_TIMEOUT: &str = "provider_http:timeout";
pub(crate) const ERR_NETWORK: &str = "provider_http:network";
pub(crate) const ERR_CANCELLED: &str = "provider_http:cancelled";
pub(crate) const ERR_GONE: &str = "provider_http:gone";
pub(crate) const ERR_NOT_ALLOWED: &str = "provider_http:not_allowed";
pub(crate) const ERR_STORAGE: &str = "provider_http:storage";
pub(crate) const ERR_FORBIDDEN: &str = "provider_http:forbidden";

/// Every code a command of this module can answer with.
#[cfg(test)]
pub(crate) const ERROR_CODES: &[&str] = &[
    ERR_REFUSED,
    ERR_BAD_REQUEST,
    ERR_TOO_LARGE,
    ERR_BUSY,
    ERR_TIMEOUT,
    ERR_NETWORK,
    ERR_CANCELLED,
    ERR_GONE,
    ERR_NOT_ALLOWED,
    ERR_STORAGE,
    ERR_FORBIDDEN,
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderResponseHead {
    status: u16,
    status_text: String,
    headers: Vec<(String, String)>,
}

/// The label of the calling webview, when it is the main window. That it
/// shows the app's own page is checked for every command before it runs
/// (`security::app_page_only`). Requests are kept under this label.
pub(crate) fn caller(webview: &Webview) -> Result<String, &'static str> {
    crate::security::require_main_window(webview.label()).map_err(|_| ERR_FORBIDDEN)?;
    Ok(webview.label().to_string())
}

fn build_client(to_this_computer: bool) -> Option<reqwest::Client> {
    let builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .referer(false)
        .connect_timeout(CONNECT_TIMEOUT)
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .user_agent(concat!("Backstage/", env!("CARGO_PKG_VERSION")));
    let builder = if to_this_computer {
        // Ollama, LM Studio, a local custom endpoint: never through a proxy,
        // and `localhost` is this computer whatever a resolver would say.
        builder.no_proxy().resolve_to_addrs(
            hosts::LOCALHOST,
            &[
                SocketAddr::from((Ipv4Addr::LOCALHOST, 0)),
                SocketAddr::from((Ipv6Addr::LOCALHOST, 0)),
            ],
        )
    } else {
        // The system's proxy settings apply. The caller cannot set another.
        builder.https_only(true)
    };
    builder.build().ok()
}

/// The client for a URL that passed the allow list: one for this computer,
/// one for everything else (https only).
fn client_for(to_this_computer: bool) -> Result<&'static reqwest::Client, &'static str> {
    static LOCAL: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    static REMOTE: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    let slot = if to_this_computer { &LOCAL } else { &REMOTE };
    slot.get_or_init(|| build_client(to_this_computer))
        .as_ref()
        .ok_or(ERR_NETWORK)
}

/// The URL when a request may go there.
fn checked_url(raw: &str) -> Result<Url, &'static str> {
    let url = hosts::parse_url(raw).ok_or(ERR_BAD_REQUEST)?;
    if hosts::classify(&url, None).is_some() {
        return Ok(url);
    }
    // Secure storage is read only for a URL that is not on the fixed list.
    let approved = custom_endpoint::approved_origin();
    if hosts::classify(&url, approved.as_deref()).is_some() {
        return Ok(url);
    }
    Err(ERR_REFUSED)
}

/// A request meant for this computer must have been answered by it.
fn answered_from_the_right_place(to_this_computer: bool, peer: Option<SocketAddr>) -> bool {
    !to_this_computer || peer.is_none_or(|address| address.ip().is_loopback())
}

fn response_head(response: &reqwest::Response) -> ProviderResponseHead {
    let status = response.status();
    ProviderResponseHead {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers: response
            .headers()
            .iter()
            .map(|(name, value)| {
                (
                    name.as_str().to_string(),
                    String::from_utf8_lossy(value.as_bytes()).into_owned(),
                )
            })
            .collect(),
    }
}

/// Everything of a request that passed its checks, short of the body.
struct Checked {
    client: &'static reqwest::Client,
    to_this_computer: bool,
    method: reqwest::Method,
    url: Url,
    headers: reqwest::header::HeaderMap,
}

fn checked(request: &ProviderRequest) -> Result<Checked, &'static str> {
    if !request::is_valid_id(&request.id) {
        return Err(ERR_BAD_REQUEST);
    }
    let url = checked_url(&request.url)?;
    let to_this_computer = hosts::is_loopback(&url);
    Ok(Checked {
        client: client_for(to_this_computer)?,
        to_this_computer,
        method: request::checked_method(&request.method)?,
        headers: request::checked_headers(&request.headers)?,
        url,
    })
}

/// Sends a checked request and waits for the head of the answer.
async fn exchange(
    checked: Checked,
    request: &mut ProviderRequest,
    stop: tokio::sync::watch::Receiver<Stop>,
) -> Result<reqwest::Response, &'static str> {
    let to_this_computer = checked.to_this_computer;
    let mut builder = checked
        .client
        .request(checked.method, checked.url)
        .headers(checked.headers);
    if let Some(bytes) = request::checked_body(request)? {
        builder = builder.body(bytes);
    }
    let response = tokio::select! {
        code = stopped(stop) => Err(code),
        sent = tokio::time::timeout(HEAD_TIMEOUT, builder.send()) => match sent {
            Err(_) => Err(ERR_TIMEOUT),
            Ok(Err(error)) if error.is_timeout() => Err(ERR_TIMEOUT),
            Ok(Err(_)) => Err(ERR_NETWORK),
            Ok(Ok(response)) => Ok(response),
        },
    }?;
    if !answered_from_the_right_place(to_this_computer, response.remote_addr()) {
        return Err(ERR_REFUSED);
    }
    Ok(response)
}

/// Sends one request and returns the status and headers of the answer. The
/// body is read with `provider_http_read`.
#[tauri::command]
pub async fn provider_http_send(
    webview: Webview,
    state: State<'_, ProviderHttpState>,
    request: ProviderRequest,
) -> Result<ProviderResponseHead, String> {
    let owner = caller(&webview)?;
    let mut request = request;
    let checked = checked(&request)?;
    // The slot is taken before the body is decoded, so the bodies in memory
    // are bounded by the number of slots.
    state.ensure_sweeper();
    let id = request.id.clone();
    let (entry, stop) = state.register(&id, &owner)?;
    match exchange(checked, &mut request, stop).await {
        Ok(response) => {
            let head = response_head(&response);
            *entry.body.lock().await = Some(Body {
                response,
                received: 0,
            });
            entry.touch();
            Ok(head)
        }
        Err(code) => {
            state.release(&id, &entry);
            Err(code.to_string())
        }
    }
}

/// What a body that has handed out `received` bytes after `age` may still do:
/// how long the next piece may take, or the code that ends it.
fn body_limit(received: u64, age: Duration) -> Result<Duration, &'static str> {
    if received > MAX_RESPONSE_BYTES {
        Err(ERR_TOO_LARGE)
    } else if age >= MAX_LIFETIME {
        Err(ERR_TIMEOUT)
    } else {
        Ok(IDLE_TIMEOUT.min(MAX_LIFETIME - age))
    }
}

/// The next piece of a body, or `None` at its end.
async fn next_piece(
    body: &mut Body,
    age: Duration,
    stop: tokio::sync::watch::Receiver<Stop>,
) -> Result<Option<Vec<u8>>, &'static str> {
    let wait = body_limit(body.received, age)?;
    let chunk = tokio::select! {
        code = stopped(stop) => Err(code),
        read = tokio::time::timeout(wait, body.response.chunk()) => match read {
            Err(_) => Err(ERR_TIMEOUT),
            Ok(Err(_)) => Err(ERR_NETWORK),
            Ok(Ok(chunk)) => Ok(chunk),
        },
    }?;
    let Some(chunk) = chunk else {
        return Ok(None);
    };
    body.received = body.received.saturating_add(chunk.len() as u64);
    body_limit(body.received, age)?;
    let mut out = Vec::with_capacity(chunk.len() + 1);
    out.extend_from_slice(&chunk);
    out.push(MORE_FOLLOWS);
    Ok(Some(out))
}

/// The next piece of a response body. The last byte of the answer is
/// `MORE_FOLLOWS` or `END_OF_BODY`; the bytes before it are the data.
#[tauri::command]
pub async fn provider_http_read(
    webview: Webview,
    state: State<'_, ProviderHttpState>,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    let owner = caller(&webview)?;
    let Some(entry) = state.get(&id, &owner) else {
        return Err(ERR_GONE.to_string());
    };
    entry.touch();
    let stop = entry.stop_signal();
    let mut guard = entry.body.lock().await;
    let Some(body) = guard.as_mut() else {
        return Err(ERR_GONE.to_string());
    };
    let next = next_piece(body, entry.age(), stop).await;
    if let Ok(Some(piece)) = next {
        return Ok(tauri::ipc::Response::new(piece));
    }
    // The body ended or failed: the response is dropped, the slot is free.
    *guard = None;
    drop(guard);
    state.release(&id, &entry);
    match next {
        Err(code) => Err(code.to_string()),
        _ => Ok(tauri::ipc::Response::new(vec![END_OF_BODY])),
    }
}

/// Stops a request, whether it still waits for its answer or its body is
/// being read. Not an error when the request is already over.
#[tauri::command]
pub async fn provider_http_cancel(
    webview: Webview,
    state: State<'_, ProviderHttpState>,
    id: String,
) -> Result<(), String> {
    let owner = caller(&webview)?;
    state.cancel(&id, &owner);
    Ok(())
}

#[cfg(test)]
#[path = "mod_tests.rs"]
mod tests;

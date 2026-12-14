//! The check every request passes before any handler runs: the bridge is
//! on, `Host` is loopback with the port, no browser `Origin`, and a bearer
//! token that authenticates. See the security model in `mod.rs`.

use std::sync::atomic::Ordering;

use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::Next;
use axum::response::Response;

use super::reply::reject;
use super::Shared;

const MAX_PRESENTED_TOKEN_CHARS: usize = 256;

/// Origins that may call the bridge from a browser context. Empty on purpose:
/// the Backstage webview talks to Rust through Tauri commands, never through
/// this port, and MCP clients send no `Origin`. Every Tauri app shares the
/// origin `tauri://localhost`, so listing it would admit other apps' webviews.
const ALLOWED_ORIGINS: &[&str] = &[];

pub(super) fn host_allowed(host: &str, port: u16) -> bool {
    let host = host.trim().to_ascii_lowercase();
    host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}")
}

pub(super) fn origin_allowed(origin: &str) -> bool {
    let origin = origin.trim();
    ALLOWED_ORIGINS
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(origin))
}

/// The token of a single well-formed `Authorization: Bearer` header.
pub(super) fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let first = values.next()?;
    if values.next().is_some() {
        return None;
    }
    let raw = first.to_str().ok()?;
    let (scheme, rest) = raw.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = rest.trim();
    if token.is_empty() || token.len() > MAX_PRESENTED_TOKEN_CHARS {
        return None;
    }
    Some(token)
}

/// Runs before every route and before the fallback. Order matters: the cheap
/// structural checks come first so an unauthenticated caller learns nothing
/// about the token.
pub(super) async fn guard(State(shared): State<Shared>, mut request: Request, next: Next) -> Response {
    if !shared.enabled.load(Ordering::SeqCst) {
        return reject(StatusCode::SERVICE_UNAVAILABLE, "The Backstage bridge is off");
    }

    let host_ok = {
        let mut hosts = request.headers().get_all(header::HOST).iter();
        match (hosts.next(), hosts.next()) {
            (Some(host), None) => host
                .to_str()
                .map(|h| host_allowed(h, shared.port))
                .unwrap_or(false),
            _ => false,
        }
    };
    if !host_ok {
        return reject(StatusCode::FORBIDDEN, "Host not allowed");
    }

    for origin in request.headers().get_all(header::ORIGIN).iter() {
        let allowed = origin.to_str().map(origin_allowed).unwrap_or(false);
        if !allowed {
            return reject(StatusCode::FORBIDDEN, "Origin not allowed");
        }
    }

    let caller = bearer_token(request.headers()).and_then(|token| shared.manager.authenticate(token));
    let Some(caller) = caller else {
        let mut response = reject(StatusCode::UNAUTHORIZED, "Missing or wrong bearer token");
        response.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            HeaderValue::from_static("Bearer realm=\"backstage\""),
        );
        return response;
    };

    request.extensions_mut().insert(caller);
    next.run(request).await
}

//! The listener: binds loopback, serves the one route behind the guard, and
//! stops when the manager says so.

use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::DefaultBodyLimit;
use axum::http::StatusCode;
use axum::middleware;
use axum::response::Response;
use axum::routing::post;
use axum::Router;
use tauri::AppHandle;

use super::guard::guard;
use super::reply::reject;
use super::rpc::handle_mcp;
use super::{BridgeManager, Shared};

const MAX_BODY_BYTES: usize = 8 * 1024 * 1024;
const BIND_ATTEMPTS: u32 = 6;
const BIND_RETRY_MS: u64 = 300;
const STOP_POLL_MS: u64 = 200;

async fn not_found() -> Response {
    reject(StatusCode::NOT_FOUND, "Not found")
}

fn build_router(shared: Shared) -> Router {
    // `GET /mcp` and `DELETE /mcp` get 405 from the method router: the bridge
    // offers no server-to-client stream and keeps no session.
    Router::new()
        .route("/mcp", post(handle_mcp))
        .fallback(not_found)
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(middleware::from_fn_with_state(shared.clone(), guard))
        .with_state(shared)
}

async fn wait_for_stop(stop: Arc<AtomicBool>) {
    while !stop.load(Ordering::SeqCst) {
        tokio::time::sleep(Duration::from_millis(STOP_POLL_MS)).await;
    }
}

/// Loopback only. Never bind 0.0.0.0 or `::` here.
pub(super) fn listen_addr(port: u16) -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], port))
}

pub(super) async fn serve(
    manager: BridgeManager,
    app: AppHandle,
    port: u16,
    generation: u64,
    stop: Arc<AtomicBool>,
    enabled: Arc<AtomicBool>,
) {
    let addr = listen_addr(port);
    let mut attempt = 0u32;
    let listener = loop {
        match tokio::net::TcpListener::bind(addr).await {
            Ok(listener) => break listener,
            Err(err) => {
                attempt += 1;
                // A listener that was just told to stop may hold the port for
                // a moment; anything else is reported at once.
                let retry = err.kind() == std::io::ErrorKind::AddrInUse
                    && attempt < BIND_ATTEMPTS
                    && !stop.load(Ordering::SeqCst);
                if !retry {
                    enabled.store(false, Ordering::SeqCst);
                    manager.clear_running(generation);
                    manager.set_status(
                        &app,
                        generation,
                        "error",
                        port,
                        Some(format!("Could not listen on 127.0.0.1:{port}: {err}")),
                    );
                    return;
                }
                tokio::time::sleep(Duration::from_millis(BIND_RETRY_MS)).await;
            }
        }
    };
    if stop.load(Ordering::SeqCst) {
        return;
    }
    manager.set_status(&app, generation, "running", port, None);

    let shared = Shared {
        manager: manager.clone(),
        app: app.clone(),
        port,
        enabled: enabled.clone(),
    };
    let served = axum::serve(listener, build_router(shared))
        .with_graceful_shutdown(wait_for_stop(stop))
        .await;
    enabled.store(false, Ordering::SeqCst);
    if let Err(err) = served {
        manager.clear_running(generation);
        manager.set_status(
            &app,
            generation,
            "error",
            port,
            Some(format!("The bridge stopped: {err}")),
        );
    }
}

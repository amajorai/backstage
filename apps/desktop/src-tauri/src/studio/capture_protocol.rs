//! The `bscap` custom protocol (registered in `lib.rs`): the frozen frame of
//! the current screenshot overlay session, served from memory as an
//! uncompressed BMP so the overlay shows it without any encode or disk.
//!
//! `GET bscap://localhost/frame/<sessionId>` (Windows form
//! `http://bscap.localhost/frame/<sessionId>`) from the overlay webview gets
//! the frame of that session while it is the current one. Every other
//! request (another path, another id, an ended session, another method or
//! another webview) gets 404.

use tauri::http::{header, Method, Request, Response, StatusCode};
use tauri::AppHandle;

use super::capture_image::bmp_file;
use super::capture_windows::OVERLAY_LABEL;
use super::screenshot::current_frame;

pub const FRAME_SCHEME: &str = "bscap";

/// URL of a session's frozen frame. Windows serves custom protocols as
/// `http://<scheme>.localhost`.
pub fn frame_url(session_id: &str) -> String {
    if cfg!(any(target_os = "windows", target_os = "android")) {
        format!("http://{FRAME_SCHEME}.localhost/frame/{session_id}")
    } else {
        format!("{FRAME_SCHEME}://localhost/frame/{session_id}")
    }
}

/// The session id of a frame request path (`/frame/<id>`), when it has the
/// shape of the ids sessions get (`uuid_v4`).
pub fn frame_id_from_path(path: &str) -> Option<&str> {
    let id = path.strip_prefix("/frame/")?;
    let ok = id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    ok.then_some(id)
}

fn not_found() -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CACHE_CONTROL, "no-store")
        .body(Vec::new())
        .unwrap_or_default()
}

/// Origins of the app's own pages, which may read the frame's pixels (the
/// loupe draws it on a canvas). The dev server's origin is one of them in
/// development.
fn allowed_origin(app: &AppHandle, origin: &str) -> bool {
    let fixed = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];
    if fixed.contains(&origin) {
        return true;
    }
    app.config()
        .build
        .dev_url
        .as_ref()
        .map(|url| url.origin().ascii_serialization() == origin)
        .unwrap_or(false)
}

/// The response to one request. Blocking (it copies the frame into the
/// BMP): `lib.rs` calls it on a blocking thread.
pub fn frame_response(app: &AppHandle, webview_label: &str, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    if webview_label != OVERLAY_LABEL || request.method() != Method::GET {
        return not_found();
    }
    let Some(frame) = frame_id_from_path(request.uri().path()).and_then(|id| current_frame(app, id)) else {
        return not_found();
    };
    let mut response = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "image/bmp")
        .header(header::CACHE_CONTROL, "no-store");
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
        .filter(|origin| allowed_origin(app, origin));
    if let Some(origin) = origin {
        response = response
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin)
            .header(header::VARY, "Origin");
    }
    response.body(bmp_file(&frame)).unwrap_or_else(|_| not_found())
}

#[cfg(test)]
#[path = "capture_protocol_tests.rs"]
mod tests;

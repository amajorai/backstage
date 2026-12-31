//! Analytics (PostHog) and app logs (Axiom) leave the app through Rust.
//!
//! The window has neither host in its CSP, so a script injected into the
//! page cannot send data there under a key of its own. The page hands over
//! events and log entries of a fixed shape; Rust checks them, adds the
//! project key, dataset and token from the build (`build.rs` reads
//! `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `VITE_AXIOM_TOKEN` and
//! `VITE_AXIOM_DATASET`) and sends them to the fixed hosts. Without those
//! values the commands do nothing.
//!
//! An opted-out page sends nothing here, and Rust holds it to that too
//! (`gate.rs`): the page reports each switch (`telemetry_set_enabled`), and
//! until it has, the switch saved in `settings.json` decides. Each kind also
//! has a per-minute limit, besides the cap on requests in flight.
//!
//! Errors, panics and crashes go to our own site instead (`problem_report.rs`).

mod axiom;
mod gate;
mod native_crash;
mod os_name;
mod panic_note;
mod posthog;
pub mod problem_report;
mod report_files;
pub mod web_process;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use reqwest::Url;
use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

pub use axiom::LogEntry;
pub use gate::TelemetryKind;
pub use posthog::CaptureEvent;

const DEFAULT_POSTHOG_HOST: &str = "https://us.i.posthog.com";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
/// Requests in flight; more are dropped (telemetry is never worth a queue).
const MAX_IN_FLIGHT: usize = 16;

/// Longest timestamp accepted from the page (ISO 8601 is 24 to 29 bytes).
const MAX_TIMESTAMP_BYTES: usize = 40;
/// The page's settings file, as named in `use-app-settings-store.ts`.
const SETTINGS_STORE: &str = "settings.json";

const ERR_INVALID: &str = "telemetry:invalid";
const ERR_BUSY: &str = "telemetry:busy";
const ERR_RATE: &str = "telemetry:rate_limited";
const ERR_NETWORK: &str = "telemetry:network";

/// An ISO 8601 time as the page writes it: digits and `-:.TZ+` only.
pub(super) fn is_timestamp(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= MAX_TIMESTAMP_BYTES
        && text
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'-' | b':' | b'.' | b'T' | b'Z' | b'+'))
}

/// Whether the user's switch for this kind of telemetry is on.
fn is_switched_on(app: &AppHandle, kind: TelemetryKind) -> bool {
    let saved = |key: &str| app.store(SETTINGS_STORE).ok()?.get(key);
    gate::switch(kind).is_on(saved)
}

/// Whether the user lets this kind of telemetry leave, and it is within its
/// per-minute limit. `Ok(false)` means it is off: nothing is sent.
fn may_send(app: &AppHandle, kind: TelemetryKind) -> Result<bool, &'static str> {
    if !is_switched_on(app, kind) {
        return Ok(false);
    }
    if !gate::rate(kind).allow(Instant::now()) {
        return Err(ERR_RATE);
    }
    Ok(true)
}

/// A value from the build, when it is set and not blank.
fn build_value(value: Option<&'static str>) -> Option<&'static str> {
    value.map(str::trim).filter(|text| !text.is_empty())
}

/// The PostHog project key and capture endpoint, when the build has a key.
fn analytics_target() -> Option<(&'static str, Url)> {
    let key = build_value(option_env!("BACKSTAGE_POSTHOG_KEY"))?;
    let host = build_value(option_env!("BACKSTAGE_POSTHOG_HOST")).unwrap_or(DEFAULT_POSTHOG_HOST);
    Some((key, posthog::capture_endpoint(host)?))
}

/// The Axiom token and ingest endpoint, when the build has both values.
fn logging_target() -> Option<(&'static str, Url)> {
    let token = build_value(option_env!("BACKSTAGE_AXIOM_TOKEN"))?;
    let dataset = build_value(option_env!("BACKSTAGE_AXIOM_DATASET"))?;
    Some((token, axiom::ingest_endpoint(dataset)?))
}

fn client() -> Result<&'static reqwest::Client, &'static str> {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .https_only(true)
                .referer(false)
                .timeout(REQUEST_TIMEOUT)
                .min_tls_version(reqwest::tls::Version::TLS_1_2)
                .user_agent(concat!("Backstage/", env!("CARGO_PKG_VERSION")))
                .build()
                .ok()
        })
        .as_ref()
        .ok_or(ERR_NETWORK)
}

static IN_FLIGHT: AtomicUsize = AtomicUsize::new(0);

/// One request in flight, counted until it is dropped.
struct Slot;

impl Slot {
    fn take() -> Result<Self, &'static str> {
        let taken = IN_FLIGHT.fetch_add(1, Ordering::SeqCst);
        if taken >= MAX_IN_FLIGHT {
            IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
            return Err(ERR_BUSY);
        }
        Ok(Slot)
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Posts a JSON body. The answer is not read: it carries nothing we use.
async fn post(endpoint: Url, bearer: Option<&str>, body: &[u8]) -> Result<(), String> {
    let _slot = Slot::take()?;
    let mut request = client()?
        .post(endpoint)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body.to_vec());
    if let Some(token) = bearer {
        request = request.bearer_auth(token);
    }
    request.send().await.map_err(|_| ERR_NETWORK)?;
    Ok(())
}

/// Which kinds of telemetry this build can send.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct TelemetryStatus {
    pub analytics: bool,
    pub logging: bool,
}

#[tauri::command]
pub async fn telemetry_status() -> Result<TelemetryStatus, String> {
    Ok(TelemetryStatus {
        analytics: analytics_target().is_some(),
        logging: logging_target().is_some(),
    })
}

/// The page reports that the user turned a kind of telemetry on or off.
#[tauri::command]
pub async fn telemetry_set_enabled(kind: TelemetryKind, enabled: bool) -> Result<(), String> {
    gate::switch(kind).set(enabled);
    Ok(())
}

/// Sends one analytics event to PostHog under the build's project key.
#[tauri::command]
pub async fn analytics_capture(app: AppHandle, event: CaptureEvent) -> Result<(), String> {
    if !event.is_valid() {
        return Err(ERR_INVALID.to_string());
    }
    let Some((key, endpoint)) = analytics_target() else {
        return Ok(());
    };
    if !may_send(&app, TelemetryKind::Analytics)? {
        return Ok(());
    }
    let body = serde_json::to_vec(&event.into_body(key)).map_err(|_| ERR_INVALID)?;
    if body.len() > posthog::MAX_EVENT_BYTES {
        return Err(ERR_INVALID.to_string());
    }
    post(endpoint, None, &body).await
}

/// Sends a batch of log entries to the build's Axiom dataset.
#[tauri::command]
pub async fn log_ingest(app: AppHandle, entries: Vec<LogEntry>) -> Result<(), String> {
    if entries.is_empty() {
        return Ok(());
    }
    if entries.len() > axiom::MAX_ENTRIES || !entries.iter().all(LogEntry::is_valid) {
        return Err(ERR_INVALID.to_string());
    }
    let Some((token, endpoint)) = logging_target() else {
        return Ok(());
    };
    if !may_send(&app, TelemetryKind::Logging)? {
        return Ok(());
    }
    let events: Vec<serde_json::Value> = entries.into_iter().map(LogEntry::into_event).collect();
    let body = serde_json::to_vec(&events).map_err(|_| ERR_INVALID)?;
    post(endpoint, Some(token), &body).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_timestamp_check_takes_iso_times_only() {
        for time in ["2026-12-10T08:00:00.000Z", "2026-12-10T08:00:00+01:00", "+275760-09-13T00:00:00.000Z"] {
            assert!(is_timestamp(time), "{time}");
        }
        let too_long = "1".repeat(MAX_TIMESTAMP_BYTES + 1);
        for time in ["", "now()", "2026-12-10 08:00", too_long.as_str()] {
            assert!(!is_timestamp(time), "{time}");
        }
    }
}

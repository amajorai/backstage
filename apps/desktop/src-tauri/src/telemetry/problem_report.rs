//! Reports of what went wrong, sent to our own site
//! (`apps/web/src/app/api/client-errors`), which keeps them for 30 days.
//!
//! Two sorts leave here. A report the app makes by itself (an error the page
//! did not catch, a panic in Rust, a crash) goes only while the user's Diagnostic
//! Logging switch is on. A problem the user describes goes because they
//! pressed Send, and is the only one that can carry the app log.
//!
//! The page has taken secrets and paths out (`src/lib/redact.ts`) and the
//! site does it again. Rust holds a report to a fixed shape and size, adds
//! the app version and the system, and sends it to one fixed address the
//! window itself cannot reach. A report the app made is written to disk
//! first and removed when it has arrived, so one from just before an exit,
//! or without a connection, goes out at a later start.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::gate::{self, RateLimit};
use super::os_name::os_name;
use super::report_files::{ReportFiles, WaitingReport};
use super::{
    client, is_switched_on, is_timestamp, native_crash, panic_note, web_process, Slot,
    TelemetryKind, ERR_INVALID, ERR_NETWORK, ERR_RATE,
};

const ENDPOINT: &str = "https://backstage.amajor.ai/api/client-errors";
/// The form of the files in `report_files`.
const SCHEMA_VERSION: u32 = 1;
/// Reports from an earlier run wait until the start is over.
const START_WAIT: Duration = Duration::from_secs(20);

/// Reports per minute the app may make by itself: an error that repeats must
/// not become a stream.
static OWN_RATE: RateLimit = RateLimit::new(6);
static ASKED_RATE: RateLimit = RateLimit::new(5);

// The limits of the site (`apps/web/src/lib/desktop-report.ts`), in characters.
const MAX_BODY: usize = 100_000;
const MAX_LOG: usize = 64_000;
const MAX_MESSAGE: usize = 4_000;
const MAX_STACK: usize = 8_000;
const MAX_STEPS: usize = 30;
const MAX_STEP: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReportKind {
    /// An error the page did not catch.
    Error,
    /// A promise the page did not catch.
    Rejection,
    /// The page could not be drawn.
    Render,
    /// A panic in Rust.
    Panic,
    /// The app's own process or the one of a window's page ended by itself.
    Crash,
    /// A problem the user described.
    Problem,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProblemReport {
    pub(super) error_id: String,
    pub(super) kind: ReportKind,
    /// The app log, when the user attached it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) log: Option<String>,
    pub(super) message: String,
    pub(super) occurred_at: String,
    /// The page of the app it happened on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) page: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) stack: Option<String>,
    /// The last things the app did before, oldest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(super) steps: Vec<String>,
}

fn at_most(text: &str, max: usize) -> bool {
    text.len() <= max || text.chars().count() <= max
}

/// The error id is also part of a file name, so it is letters, digits, `-`
/// and `_` only.
fn is_error_id(text: &str) -> bool {
    (4..=64).contains(&text.len())
        && text.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn is_page(text: &str) -> bool {
    (1..=40).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

impl ProblemReport {
    /// Panics and crashes are Rust's to tell.
    fn is_from_page(&self) -> bool {
        !matches!(self.kind, ReportKind::Panic | ReportKind::Crash)
    }

    pub(super) fn is_valid(&self) -> bool {
        is_error_id(&self.error_id)
            && !self.message.is_empty()
            && at_most(&self.message, MAX_MESSAGE)
            && is_timestamp(&self.occurred_at)
            && self.page.as_deref().is_none_or(is_page)
            && self.stack.as_deref().is_none_or(|stack| at_most(stack, MAX_STACK))
            && self.steps.len() <= MAX_STEPS
            && self.steps.iter().all(|step| at_most(step, MAX_STEP))
            // The log leaves only with a report the user sends.
            && self.log.as_deref().is_none_or(|log| {
                self.kind == ReportKind::Problem && at_most(log, MAX_LOG)
            })
    }
}

/// A report with the app and system it happened on, as it is written to disk.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct KeptReport {
    schema_version: u32,
    app_version: String,
    os: String,
    pub(super) report: ProblemReport,
}

/// What the site gets.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Body<'a> {
    source: &'static str,
    app_version: &'a str,
    os: &'a str,
    #[serde(flatten)]
    report: &'a ProblemReport,
}

impl KeptReport {
    pub(super) fn new(report: ProblemReport) -> Self {
        Self::of_run(env!("CARGO_PKG_VERSION").into(), os_name().into(), report)
    }

    /// A report of an earlier run, with the version and system of then.
    pub(super) fn of_run(app_version: String, os: String, report: ProblemReport) -> Self {
        Self { schema_version: SCHEMA_VERSION, app_version, os, report }
    }

    /// Whether a report read from disk is one this version can send.
    pub(super) fn is_valid(&self) -> bool {
        self.schema_version == SCHEMA_VERSION
            && at_most(&self.app_version, 40)
            && at_most(&self.os, 120)
            && self.report.is_valid()
    }

    fn body(&self) -> Option<String> {
        let body = Body {
            source: "desktop",
            app_version: &self.app_version,
            os: &self.os,
            report: &self.report,
        };
        serde_json::to_string(&body).ok().filter(|text| at_most(text, MAX_BODY))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Delivery {
    /// The site has it; `kept` says whether it is in the database as a whole.
    Taken { kept: bool },
    /// The site will never take it.
    Refused,
    /// No connection, or the site is busy: worth another try later.
    Later,
}

/// What an answer other than a success means for the report.
fn not_taken(status: u16) -> Delivery {
    match status {
        400..=499 if !matches!(status, 408 | 429) => Delivery::Refused,
        _ => Delivery::Later,
    }
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    kept: bool,
}

async fn deliver(report: &KeptReport) -> Delivery {
    let Some(body) = report.body() else {
        return Delivery::Refused;
    };
    let (Ok(_slot), Ok(client)) = (Slot::take(), client()) else {
        return Delivery::Later;
    };
    let request = client
        .post(ENDPOINT)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body);
    let Ok(response) = request.send().await else {
        return Delivery::Later;
    };
    if !response.status().is_success() {
        return not_taken(response.status().as_u16());
    }
    let answer = response.json::<Answer>().await;
    Delivery::Taken { kept: answer.is_ok_and(|answer| answer.kept) }
}

/// Whether the app may report by itself. Never from a development build.
fn may_report(app: &AppHandle) -> bool {
    !cfg!(debug_assertions) && is_switched_on(app, TelemetryKind::Logging)
}

/// What the page hears back.
#[derive(Debug, Serialize)]
pub struct Receipt {
    sent: bool,
    kept: bool,
}

const NOT_SENT: Receipt = Receipt { sent: false, kept: false };

/// Sends a report of the page. One the app made by itself is never an error
/// to the page; one the user sends says when it did not arrive.
#[tauri::command]
pub async fn problem_report_send(app: AppHandle, report: ProblemReport) -> Result<Receipt, String> {
    if !report.is_from_page() || !report.is_valid() {
        return Err(ERR_INVALID.to_string());
    }
    let asked = report.kind == ReportKind::Problem;
    if !asked && !may_report(&app) {
        return Ok(NOT_SENT);
    }
    let rate = if asked { &ASKED_RATE } else { &OWN_RATE };
    if !rate.allow(Instant::now()) {
        return Err(ERR_RATE.to_string());
    }
    let report = KeptReport::new(report);
    if asked {
        return match deliver(&report).await {
            Delivery::Taken { kept } => Ok(Receipt { sent: true, kept }),
            Delivery::Refused => Err(ERR_INVALID.to_string()),
            Delivery::Later => Err(ERR_NETWORK.to_string()),
        };
    }
    let files = app.path().app_data_dir().ok().map(|folder| ReportFiles::new(&folder));
    let file = files.as_ref().and_then(|files| files.keep(&report));
    let delivery = deliver(&report).await;
    if let (Some(file), true) = (file, delivery != Delivery::Later) {
        let _ = std::fs::remove_file(file);
    }
    Ok(match delivery {
        Delivery::Taken { kept } => Receipt { sent: true, kept },
        Delivery::Refused | Delivery::Later => NOT_SENT,
    })
}

/// Starts to keep panics and crashes, and sends what an earlier run left behind.
pub fn start(app: &AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    let Ok(folder) = app.path().app_data_dir() else {
        return;
    };
    let files = ReportFiles::new(&folder);
    for crash in native_crash::take(&folder) {
        let _ = files.keep(&crash);
    }
    native_crash::install(&folder, || gate::switch(TelemetryKind::Logging).is_known_off());
    web_process::keep_in(files.clone());
    // Read before the page runs, so a report of this run is not sent twice.
    let waiting = files.waiting();
    panic_note::install(files);
    if waiting.is_empty() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(START_WAIT).await;
        send_waiting(&app, waiting).await;
    });
}

async fn send_waiting(app: &AppHandle, waiting: Vec<WaitingReport>) {
    let allowed = may_report(app);
    for WaitingReport { file, report } in waiting {
        // Switched off since: what waited is deleted, not sent.
        if allowed && deliver(&report).await == Delivery::Later {
            return;
        }
        let _ = std::fs::remove_file(file);
    }
}

#[cfg(test)]
pub(super) fn example(kind: ReportKind) -> ProblemReport {
    ProblemReport {
        error_id: "a1b2c3d4".into(),
        kind,
        log: None,
        message: "The list is not iterable".into(),
        occurred_at: "2026-12-30T08:00:00.000Z".into(),
        page: Some("video-editor".into()),
        stack: Some("at list (index.js:1:2)".into()),
        steps: vec!["Opened gallery".into()],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn the_site_gets_the_fields_it_knows() {
        let mut report = example(ReportKind::Problem);
        report.log = Some("08:00 info started".into());
        let body = KeptReport::new(report).body().expect("a body");
        let body: Value = serde_json::from_str(&body).expect("JSON");
        assert_eq!(body["source"], "desktop");
        assert_eq!(body["kind"], "problem");
        assert_eq!(body["errorId"], "a1b2c3d4");
        assert_eq!(body["appVersion"], env!("CARGO_PKG_VERSION"));
        assert_eq!(body["occurredAt"], "2026-12-30T08:00:00.000Z");
        assert_eq!(body["page"], "video-editor");
        assert_eq!(body["log"], "08:00 info started");
        assert_eq!(body["steps"], json!(["Opened gallery"]));
        assert!(body["os"].as_str().is_some_and(|os| !os.is_empty()));
        assert!(body.get("schemaVersion").is_none());
    }

    #[test]
    fn a_report_outside_the_shape_is_refused() {
        assert!(example(ReportKind::Error).is_valid());
        let broken: [fn(&mut ProblemReport); 9] = [
            |r| r.error_id = "../secrets".into(),
            |r| r.error_id = "abc".into(),
            |r| r.message = String::new(),
            |r| r.message = "m".repeat(MAX_MESSAGE + 1),
            |r| r.occurred_at = "yesterday".into(),
            |r| r.page = Some("C:\\Users".into()),
            |r| r.stack = Some("s".repeat(MAX_STACK + 1)),
            |r| r.steps = vec!["step".into(); MAX_STEPS + 1],
            |r| r.steps = vec!["s".repeat(MAX_STEP + 1)],
        ];
        for (index, change) in broken.iter().enumerate() {
            let mut report = example(ReportKind::Error);
            change(&mut report);
            assert!(!report.is_valid(), "case {index}");
        }
    }

    #[test]
    fn limits_count_characters_like_the_page() {
        let mut report = example(ReportKind::Error);
        report.message = "é".repeat(MAX_MESSAGE);
        assert!(report.is_valid());
    }

    #[test]
    fn only_a_report_the_user_sends_carries_the_log() {
        for (kind, valid) in [
            (ReportKind::Problem, true),
            (ReportKind::Error, false),
            (ReportKind::Rejection, false),
            (ReportKind::Render, false),
            (ReportKind::Panic, false),
            (ReportKind::Crash, false),
        ] {
            let mut report = example(kind);
            report.log = Some("line".into());
            assert_eq!(report.is_valid(), valid, "{kind:?}");
        }
        let mut report = example(ReportKind::Problem);
        report.log = Some("l".repeat(MAX_LOG + 1));
        assert!(!report.is_valid());
    }

    #[test]
    fn the_page_cannot_tell_of_a_panic_or_a_crash() {
        for kind in [ReportKind::Panic, ReportKind::Crash] {
            assert!(!example(kind).is_from_page());
        }
        for kind in [ReportKind::Error, ReportKind::Rejection, ReportKind::Problem] {
            assert!(example(kind).is_from_page());
        }
    }

    #[test]
    fn the_page_cannot_add_fields() {
        let known = json!({
            "errorId": "a1b2c3d4", "kind": "error", "message": "m",
            "occurredAt": "2026-12-30T08:00:00.000Z",
        });
        assert!(serde_json::from_value::<ProblemReport>(known.clone()).is_ok());
        let mut extra = known;
        extra["project"] = json!("My video");
        assert!(serde_json::from_value::<ProblemReport>(extra).is_err());
    }

    #[test]
    fn a_report_waits_only_when_another_try_can_help() {
        for status in [301, 408, 429, 500, 503] {
            assert_eq!(not_taken(status), Delivery::Later, "{status}");
        }
        for status in [400, 403, 404, 413] {
            assert_eq!(not_taken(status), Delivery::Refused, "{status}");
        }
    }

    #[test]
    fn reports_go_to_our_site_over_https() {
        let address = reqwest::Url::parse(ENDPOINT).expect("an address");
        assert_eq!(address.scheme(), "https");
        assert_eq!(address.host_str(), Some("backstage.amajor.ai"));
    }
}

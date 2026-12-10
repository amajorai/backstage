//! App logs for Axiom, checked and addressed by Rust. The page's logger
//! batches entries and hands them to `log_ingest`; this file checks them and
//! builds the ingest request with the dataset and token from the build. The
//! page never sees the token and cannot choose the host or the dataset.

use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::is_timestamp;

/// Entries one call may carry.
pub(crate) const MAX_ENTRIES: usize = 100;
/// Longer messages are cut to this many bytes.
const MAX_MESSAGE_BYTES: usize = 8 * 1024;
/// Larger `fields` are replaced by a note that they were dropped.
const MAX_FIELDS_BYTES: usize = 16 * 1024;
const MAX_DATASET_BYTES: usize = 128;

const INGEST_HOST: &str = "https://api.axiom.co";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Debug,
    Info,
    Warn,
    Error,
}

/// One log entry from the page's logger (`src/lib/logger.ts`).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LogEntry {
    level: Level,
    message: String,
    #[serde(default)]
    fields: Map<String, Value>,
    time: String,
}

/// The ingest URL of a dataset from the build.
pub(crate) fn ingest_endpoint(dataset: &str) -> Option<Url> {
    let dataset = dataset.trim();
    let plain = !dataset.is_empty()
        && dataset.len() <= MAX_DATASET_BYTES
        && dataset
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        && !dataset.starts_with('.');
    if !plain {
        return None;
    }
    Url::parse(&format!("{INGEST_HOST}/v1/datasets/{dataset}/ingest")).ok()
}

/// `text` cut to at most `max` bytes on a character boundary.
fn cut(text: &str, max: usize) -> &str {
    if text.len() <= max {
        return text;
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

impl LogEntry {
    pub(crate) fn is_valid(&self) -> bool {
        is_timestamp(&self.time)
    }

    /// The event Axiom stores, in the shape the browser logger used before
    /// (`_time`, `level`, `message`, `fields`, `source`).
    pub(crate) fn into_event(self) -> Value {
        let fields_bytes = serde_json::to_string(&self.fields).map_or(usize::MAX, |text| text.len());
        let fields = if fields_bytes <= MAX_FIELDS_BYTES {
            Value::Object(self.fields)
        } else {
            json!({ "dropped": "fields too large" })
        };
        json!({
            "_time": self.time,
            "level": self.level,
            "message": cut(&self.message, MAX_MESSAGE_BYTES),
            "fields": fields,
            "source": "browser-log",
            "@app": { "name": "backstage-desktop", "version": env!("CARGO_PKG_VERSION") },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(value: Value) -> Result<LogEntry, serde_json::Error> {
        serde_json::from_value(value)
    }

    #[test]
    fn an_entry_becomes_the_event_axiom_stored_before() {
        let parsed = entry(json!({
            "level": "warn",
            "message": "Slow export",
            "fields": { "ms": 900 },
            "time": "2026-12-10T08:00:00.000Z"
        }))
        .expect("entry parses");
        assert!(parsed.is_valid());
        let event = parsed.into_event();
        assert_eq!(event["level"], "warn");
        assert_eq!(event["message"], "Slow export");
        assert_eq!(event["fields"]["ms"], 900);
        assert_eq!(event["_time"], "2026-12-10T08:00:00.000Z");
        assert_eq!(event["source"], "browser-log");
    }

    #[test]
    fn the_page_cannot_add_a_token_dataset_or_host() {
        for extra in ["token", "dataset", "url"] {
            let mut value = json!({ "level": "info", "message": "m", "time": "2026-12-10T08:00:00Z" });
            value[extra] = json!("x");
            assert!(entry(value).is_err(), "{extra}");
        }
        assert!(entry(json!({ "level": "fatal", "message": "m", "time": "2026-12-10T08:00:00Z" })).is_err());
    }

    #[test]
    fn a_bad_time_is_refused_and_big_parts_are_cut() {
        let bad_time = entry(json!({ "level": "info", "message": "m", "time": "yesterday" }))
            .expect("entry parses");
        assert!(!bad_time.is_valid());
        let long = "\u{e9}".repeat(MAX_MESSAGE_BYTES);
        let big = entry(json!({
            "level": "info",
            "message": long,
            "fields": { "blob": "x".repeat(MAX_FIELDS_BYTES) },
            "time": "2026-12-10T08:00:00Z"
        }))
        .expect("entry parses")
        .into_event();
        let message = big["message"].as_str().expect("message is text");
        assert!(message.len() <= MAX_MESSAGE_BYTES);
        assert_eq!(big["fields"]["dropped"], "fields too large");
    }

    #[test]
    fn the_ingest_endpoint_is_axiom_with_a_plain_dataset() {
        assert_eq!(
            ingest_endpoint("backstage-logs").map(String::from),
            Some("https://api.axiom.co/v1/datasets/backstage-logs/ingest".to_string())
        );
        for dataset in ["", "a/b", "../x", ".x", "a b", "a?b"] {
            assert!(ingest_endpoint(dataset).is_none(), "{dataset}");
        }
    }
}

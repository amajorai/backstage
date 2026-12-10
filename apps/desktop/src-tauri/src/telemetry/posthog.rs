//! Product analytics events, checked and addressed by Rust. The page's
//! posthog-js hands each event it would send (its `before_send` hook) to
//! `analytics_capture`; this file checks its shape and builds the request to
//! PostHog's capture endpoint with the project key from the build. The page
//! never sees the key and cannot choose the host.

use reqwest::Url;
use serde::Deserialize;
use serde_json::{Map, Value};

use super::is_timestamp;

/// Largest event, as sent (autocapture clicks carry their element chain).
pub(crate) const MAX_EVENT_BYTES: usize = 128 * 1024;
const MAX_UUID_BYTES: usize = 64;
const MAX_NAME_BYTES: usize = 200;

/// PostHog's capture path, under the project host.
const CAPTURE_PATH: &str = "/i/v0/e/";

/// One event as posthog-js builds it (`CaptureResult`). Nothing else is
/// accepted.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureEvent {
    uuid: String,
    event: String,
    properties: Map<String, Value>,
    #[serde(rename = "$set", default)]
    set: Option<Map<String, Value>>,
    #[serde(rename = "$set_once", default)]
    set_once: Option<Map<String, Value>>,
    #[serde(default)]
    timestamp: Option<String>,
}

fn is_plain_text(text: &str, max: usize) -> bool {
    !text.is_empty() && text.len() <= max && !text.chars().any(char::is_control)
}

fn is_uuid(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= MAX_UUID_BYTES
        && text.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

/// The capture endpoint under a project host from the build: https, no
/// user name or password, no path of its own.
pub(crate) fn capture_endpoint(host: &str) -> Option<Url> {
    let host = Url::parse(host.trim()).ok()?;
    let plain = host.scheme() == "https"
        && host.domain().is_some()
        && host.username().is_empty()
        && host.password().is_none()
        && host.query().is_none()
        && matches!(host.path(), "" | "/");
    if !plain {
        return None;
    }
    host.join(CAPTURE_PATH).ok()
}

impl CaptureEvent {
    /// Whether the event has the shape posthog-js gives it.
    pub(crate) fn is_valid(&self) -> bool {
        let distinct_id = self.properties.get("distinct_id");
        let id_ok = match distinct_id {
            Some(Value::String(id)) => is_plain_text(id, MAX_NAME_BYTES),
            _ => false,
        };
        is_uuid(&self.uuid)
            && is_plain_text(&self.event, MAX_NAME_BYTES)
            && id_ok
            && self.timestamp.as_deref().is_none_or(is_timestamp)
    }

    /// The request body for PostHog, with the build's project key in place
    /// of whatever token the page put in.
    pub(crate) fn into_body(self, key: &str) -> Value {
        let mut properties = self.properties;
        properties.insert("token".to_string(), Value::String(key.to_string()));
        let mut body = Map::new();
        body.insert("api_key".to_string(), Value::String(key.to_string()));
        body.insert("uuid".to_string(), Value::String(self.uuid));
        body.insert("event".to_string(), Value::String(self.event));
        body.insert("properties".to_string(), Value::Object(properties));
        if let Some(set) = self.set {
            body.insert("$set".to_string(), Value::Object(set));
        }
        if let Some(set_once) = self.set_once {
            body.insert("$set_once".to_string(), Value::Object(set_once));
        }
        if let Some(timestamp) = self.timestamp {
            body.insert("timestamp".to_string(), Value::String(timestamp));
        }
        Value::Object(body)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn event(value: Value) -> Result<CaptureEvent, serde_json::Error> {
        serde_json::from_value(value)
    }

    fn pageview() -> Value {
        json!({
            "uuid": "01933c5e-7b1a-7c3e-9f00-1234567890ab",
            "event": "$pageview",
            "properties": { "distinct_id": "0193abcd", "page": "home", "token": "page-label" },
            "timestamp": "2026-12-10T08:00:00.000Z"
        })
    }

    #[test]
    fn an_event_from_posthog_js_is_accepted() {
        let parsed = event(pageview()).expect("pageview parses");
        assert!(parsed.is_valid());
    }

    #[test]
    fn the_build_key_replaces_any_token_from_the_page() {
        let body = event(pageview()).expect("pageview parses").into_body("phc_build");
        assert_eq!(body["api_key"], "phc_build");
        assert_eq!(body["properties"]["token"], "phc_build");
        assert_eq!(body["properties"]["page"], "home");
        assert_eq!(body["event"], "$pageview");
    }

    #[test]
    fn the_page_cannot_add_fields_such_as_a_key_or_a_host() {
        for extra in ["api_key", "api_host", "url", "headers"] {
            let mut value = pageview();
            value[extra] = json!("https://evil.example");
            assert!(event(value).is_err(), "{extra}");
        }
    }

    #[test]
    fn a_malformed_event_is_refused() {
        let cases = [
            json!({ "uuid": "x y", "event": "e", "properties": { "distinct_id": "d" } }),
            json!({ "uuid": "ab", "event": "", "properties": { "distinct_id": "d" } }),
            json!({ "uuid": "ab", "event": "e\n", "properties": { "distinct_id": "d" } }),
            json!({ "uuid": "ab", "event": "e", "properties": {} }),
            json!({ "uuid": "ab", "event": "e", "properties": { "distinct_id": 7 } }),
            json!({ "uuid": "ab", "event": "e", "properties": { "distinct_id": "d" }, "timestamp": "now()" }),
        ];
        for value in cases {
            let valid = event(value.clone()).map(|parsed| parsed.is_valid()).unwrap_or(false);
            assert!(!valid, "{value}");
        }
        assert!(event(json!({ "uuid": "ab", "event": "e", "properties": [] })).is_err());
    }

    #[test]
    fn the_capture_endpoint_needs_a_plain_https_host() {
        assert_eq!(
            capture_endpoint("https://us.i.posthog.com").map(String::from),
            Some("https://us.i.posthog.com/i/v0/e/".to_string())
        );
        assert!(capture_endpoint("https://eu.i.posthog.com/").is_some());
        for host in [
            "http://us.i.posthog.com",
            "https://user:pass@us.i.posthog.com",
            "https://us.i.posthog.com/proxy",
            "https://1.2.3.4",
            "",
            "us.i.posthog.com",
        ] {
            assert!(capture_endpoint(host).is_none(), "{host}");
        }
    }
}

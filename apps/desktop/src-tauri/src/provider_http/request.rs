//! One request as the window hands it over, and the checks every part of it
//! passes before anything is sent: id, method, headers, body.

use base64::Engine as _;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::Deserialize;

use super::{ERR_BAD_REQUEST, ERR_TOO_LARGE};

pub(crate) const ALLOWED_METHODS: &[&str] = &["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];

/// Headers the window may not set: the transport's own, and the ones a
/// browser would add (a provider call carries no origin and no cookie).
pub(crate) const BLOCKED_HEADERS: &[&str] = &[
    "accept-encoding",
    "connection",
    "content-length",
    "cookie",
    "host",
    "keep-alive",
    "origin",
    "proxy-authorization",
    "proxy-connection",
    "referer",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];

const MAX_ID_BYTES: usize = 64;
pub(crate) const MAX_HEADERS: usize = 64;
const MAX_HEADER_VALUE_BYTES: usize = 16 * 1024;
/// Images travel as base64 inside JSON, so a request can be large.
pub(crate) const MAX_REQUEST_BYTES: usize = 64 * 1024 * 1024;

/// One request from the window. No `Debug` on purpose: the headers carry keys.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRequest {
    pub(crate) id: String,
    pub(crate) method: String,
    pub(crate) url: String,
    pub(crate) headers: Vec<(String, String)>,
    #[serde(default)]
    pub(crate) body_text: Option<String>,
    #[serde(default)]
    pub(crate) body_base64: Option<String>,
}

pub(crate) fn is_valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_BYTES
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

pub(crate) fn checked_method(raw: &str) -> Result<reqwest::Method, &'static str> {
    if !ALLOWED_METHODS.contains(&raw) {
        return Err(ERR_BAD_REQUEST);
    }
    reqwest::Method::from_bytes(raw.as_bytes()).map_err(|_| ERR_BAD_REQUEST)
}

/// The headers to send. Blocked ones are dropped; a malformed name or value
/// (a line break, for example) refuses the whole request.
pub(crate) fn checked_headers(pairs: &[(String, String)]) -> Result<HeaderMap, &'static str> {
    if pairs.len() > MAX_HEADERS {
        return Err(ERR_BAD_REQUEST);
    }
    let mut headers = HeaderMap::new();
    for (name, value) in pairs {
        let lower = name.to_ascii_lowercase();
        if BLOCKED_HEADERS.contains(&lower.as_str()) {
            continue;
        }
        if value.len() > MAX_HEADER_VALUE_BYTES {
            return Err(ERR_BAD_REQUEST);
        }
        let name = HeaderName::from_bytes(lower.as_bytes()).map_err(|_| ERR_BAD_REQUEST)?;
        let mut value = HeaderValue::from_str(value).map_err(|_| ERR_BAD_REQUEST)?;
        // Keeps the value out of `Debug` output of the header map.
        value.set_sensitive(true);
        headers.append(name, value);
    }
    Ok(headers)
}

/// The body to send: text, or bytes that came as base64, never both.
pub(crate) fn checked_body(request: &mut ProviderRequest) -> Result<Option<Vec<u8>>, &'static str> {
    let body = match (request.body_text.take(), request.body_base64.take()) {
        (Some(_), Some(_)) => return Err(ERR_BAD_REQUEST),
        (Some(text), None) => Some(text.into_bytes()),
        (None, Some(encoded)) => {
            // Checked before decoding, so an oversized body is not decoded first.
            if encoded.len() / 4 * 3 > MAX_REQUEST_BYTES + 3 {
                return Err(ERR_TOO_LARGE);
            }
            Some(
                base64::engine::general_purpose::STANDARD
                    .decode(encoded.as_bytes())
                    .map_err(|_| ERR_BAD_REQUEST)?,
            )
        }
        (None, None) => None,
    };
    if body.as_ref().is_some_and(|bytes| bytes.len() > MAX_REQUEST_BYTES) {
        return Err(ERR_TOO_LARGE);
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pairs(list: &[(&str, &str)]) -> Vec<(String, String)> {
        list.iter()
            .map(|(name, value)| (name.to_string(), value.to_string()))
            .collect()
    }

    fn request(text: Option<&str>, encoded: Option<&str>) -> ProviderRequest {
        ProviderRequest {
            id: "a".to_string(),
            method: "POST".to_string(),
            url: "https://api.openai.com/v1/models".to_string(),
            headers: Vec::new(),
            body_text: text.map(str::to_string),
            body_base64: encoded.map(str::to_string),
        }
    }

    #[test]
    fn headers_that_belong_to_the_transport_or_a_browser_are_dropped() {
        let headers = checked_headers(&pairs(&[
            ("Authorization", "Bearer test"),
            ("Origin", "http://tauri.localhost"),
            ("Cookie", "a=b"),
            ("Host", "evil.example"),
            ("Accept-Encoding", "gzip"),
            ("Referer", "http://tauri.localhost/settings"),
            ("Proxy-Authorization", "Basic x"),
            ("x-api-key", "test"),
        ]))
        .expect("headers");
        assert_eq!(headers.len(), 2);
        assert_eq!(headers.get("authorization").unwrap(), "Bearer test");
        assert_eq!(headers.get("x-api-key").unwrap(), "test");
        for blocked in BLOCKED_HEADERS {
            let one = checked_headers(&pairs(&[(*blocked, "v")])).expect("dropped, not refused");
            assert!(one.is_empty(), "{blocked}");
        }
    }

    #[test]
    fn a_header_that_would_smuggle_a_second_one_refuses_the_request() {
        for (name, value) in [
            ("x-api-key", "k\r\nX-Other: 1"),
            ("x-api-key", "k\nHost: evil.example"),
            ("x-api-key", "k\0"),
            ("bad name", "v"),
            ("x-h\r\n", "v"),
            ("", "v"),
        ] {
            let got = checked_headers(&pairs(&[(name, value)]));
            assert_eq!(got.err(), Some(ERR_BAD_REQUEST), "{name:?} {value:?}");
        }
    }

    #[test]
    fn the_number_and_the_size_of_headers_are_bounded() {
        let too_many: Vec<(String, String)> = (0..=MAX_HEADERS)
            .map(|n| (format!("x-h{n}"), "v".to_string()))
            .collect();
        assert_eq!(checked_headers(&too_many).err(), Some(ERR_BAD_REQUEST));
        assert!(checked_headers(&too_many[..MAX_HEADERS]).is_ok());
        let long = "v".repeat(MAX_HEADER_VALUE_BYTES + 1);
        assert_eq!(
            checked_headers(&pairs(&[("x-long", long.as_str())])).err(),
            Some(ERR_BAD_REQUEST)
        );
    }

    #[test]
    fn a_key_in_a_header_does_not_show_in_debug_output() {
        let headers = checked_headers(&pairs(&[("x-api-key", "sk-test-not-a-real-key")])).unwrap();
        assert!(!format!("{headers:?}").contains("sk-test-not-a-real-key"));
    }

    #[test]
    fn only_plain_methods_and_well_formed_ids_pass() {
        for method in ALLOWED_METHODS {
            assert!(checked_method(method).is_ok(), "{method}");
        }
        for method in ["CONNECT", "TRACE", "OPTIONS", "get", "", "GET /x", "GET\r\n"] {
            assert!(checked_method(method).is_err(), "{method:?}");
        }
        assert!(is_valid_id("3f2b6c1e-8a51-4c0e-9d57-0f6a5f0a9b11"));
        let too_long = "a".repeat(MAX_ID_BYTES + 1);
        for id in ["", "a b", "../x", "a\n", too_long.as_str()] {
            assert!(!is_valid_id(id), "{id:?}");
        }
    }

    #[test]
    fn a_body_is_text_or_base64_never_both() {
        assert_eq!(checked_body(&mut request(None, None)), Ok(None));
        assert_eq!(
            checked_body(&mut request(Some("{}"), None)),
            Ok(Some(b"{}".to_vec()))
        );
        assert_eq!(
            checked_body(&mut request(None, Some("AAEC"))),
            Ok(Some(vec![0, 1, 2]))
        );
        assert_eq!(
            checked_body(&mut request(Some("{}"), Some("AAEC"))),
            Err(ERR_BAD_REQUEST)
        );
        assert_eq!(
            checked_body(&mut request(None, Some("not base64!"))),
            Err(ERR_BAD_REQUEST)
        );
    }

    #[test]
    fn a_body_over_the_limit_is_refused_as_text_and_as_base64() {
        let text = "a".repeat(MAX_REQUEST_BYTES + 1);
        assert_eq!(checked_body(&mut request(Some(text.as_str()), None)), Err(ERR_TOO_LARGE));
        // Refused by its length alone: this is not even valid base64.
        let encoded = "!".repeat((MAX_REQUEST_BYTES / 3 + 2) * 4);
        assert_eq!(checked_body(&mut request(None, Some(encoded.as_str()))), Err(ERR_TOO_LARGE));
    }

    #[test]
    fn the_request_is_read_from_the_shape_the_window_sends() {
        let request: ProviderRequest = serde_json::from_value(serde_json::json!({
            "id": "req-1",
            "method": "POST",
            "url": "https://api.openai.com/v1/chat/completions",
            "headers": [["authorization", "Bearer test"]],
            "bodyText": "{}",
            "bodyBase64": null
        }))
        .expect("the window's shape");
        assert_eq!(request.headers.len(), 1);
        assert_eq!(request.body_text.as_deref(), Some("{}"));
        assert!(request.body_base64.is_none());
    }
}

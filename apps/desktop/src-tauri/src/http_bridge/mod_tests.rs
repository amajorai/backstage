//! Unit tests of the bridge's pure parts: the switch, the listen address,
//! the guard's header checks, tokens and the protocol version. Nothing here
//! opens a port or touches secure storage.

use axum::http::{header, HeaderMap, HeaderValue};
use serde_json::{json, Value};

use super::guard::{bearer_token, host_allowed, origin_allowed};
use super::rpc::{is_json_content_type, negotiate_protocol_version};
use super::server::listen_addr;
use super::token::{constant_time_eq, generate_token, is_well_formed_token, sha256, TOKEN_CHARS};
use super::{switch_is_on, BridgeManager, Caller, DEFAULT_PORT, FEATURE_FLAG_FIELD};

#[test]
fn only_a_stored_true_turns_the_bridge_on() {
    assert!(switch_is_on(Some(&json!(true))));
    assert!(!switch_is_on(None));
    assert!(!switch_is_on(Some(&json!(false))));
    assert!(!switch_is_on(Some(&json!("true"))));
    assert!(!switch_is_on(Some(&json!(1))));
    assert!(!switch_is_on(Some(&Value::Null)));
}

#[test]
fn the_bridge_has_its_own_switch() {
    // The retired "experimental features" switch must never open the port.
    assert_eq!(FEATURE_FLAG_FIELD, "mcp_bridge_enabled");
    assert_ne!(FEATURE_FLAG_FIELD, "experimental_features_enabled");
}

#[test]
fn the_listener_binds_127_0_0_1_only() {
    for port in [DEFAULT_PORT, 1024, 65535] {
        let addr = listen_addr(port);
        assert_eq!(addr.ip().to_string(), "127.0.0.1");
        assert_eq!(addr.port(), port);
    }
}

#[test]
fn host_must_be_loopback_name_with_the_port() {
    assert!(host_allowed("127.0.0.1:37842", 37842));
    assert!(host_allowed("localhost:37842", 37842));
    assert!(host_allowed("LOCALHOST:37842", 37842));
    assert!(!host_allowed("127.0.0.1", 37842));
    assert!(!host_allowed("127.0.0.1:37843", 37842));
    assert!(!host_allowed("attacker.example:37842", 37842));
    assert!(!host_allowed("127.0.0.1.attacker.example:37842", 37842));
    assert!(!host_allowed("[::1]:37842", 37842));
    assert!(!host_allowed("", 37842));
}

#[test]
fn no_browser_origin_is_allowed_by_default() {
    assert!(!origin_allowed("https://attacker.example"));
    assert!(!origin_allowed("http://localhost:37842"));
    assert!(!origin_allowed("tauri://localhost"));
    assert!(!origin_allowed("null"));
}

#[test]
fn bearer_token_needs_one_well_formed_header() {
    let mut headers = HeaderMap::new();
    assert_eq!(bearer_token(&headers), None);
    headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer abc"));
    assert_eq!(bearer_token(&headers), Some("abc"));
    headers.insert(header::AUTHORIZATION, HeaderValue::from_static("bearer abc"));
    assert_eq!(bearer_token(&headers), Some("abc"));
    headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Basic abc"));
    assert_eq!(bearer_token(&headers), None);
    headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer "));
    assert_eq!(bearer_token(&headers), None);
    headers.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer abc"));
    headers.append(header::AUTHORIZATION, HeaderValue::from_static("Bearer def"));
    assert_eq!(bearer_token(&headers), None);
}

#[test]
fn generated_tokens_are_well_formed_and_differ() {
    let a = generate_token();
    let b = generate_token();
    assert!(is_well_formed_token(&a));
    assert!(is_well_formed_token(&b));
    assert_ne!(a, b);
    assert!(!is_well_formed_token("short"));
    assert!(!is_well_formed_token(&"=".repeat(TOKEN_CHARS)));
}

#[test]
fn digest_comparison_matches_only_equal_input() {
    assert!(constant_time_eq(&sha256(b"token"), &sha256(b"token")));
    assert!(!constant_time_eq(&sha256(b"token"), &sha256(b"tokem")));
    assert!(!constant_time_eq(&sha256(b"token"), &sha256(b"")));
}

#[test]
fn session_tokens_authenticate_until_revoked() {
    let manager = BridgeManager::new();
    // Pin a known install token so the test never touches secure storage.
    *manager.inner.token.write().unwrap() = Some("install-token".to_string());
    assert_eq!(manager.authenticate("install-token"), Some(Caller::External));
    assert_eq!(manager.authenticate("wrong"), None);
    let session = manager.mint_session_token("chat");
    assert_eq!(
        manager.authenticate(&session),
        Some(Caller::InApp {
            label: "chat".to_string()
        })
    );
    manager.revoke_session_token(&session);
    assert_eq!(manager.authenticate(&session), None);
}

#[test]
fn protocol_version_is_ours_not_an_echo() {
    assert_eq!(negotiate_protocol_version(Some("2024-11-05")), "2024-11-05");
    assert_eq!(negotiate_protocol_version(Some("2025-06-18")), "2025-06-18");
    assert_eq!(negotiate_protocol_version(Some("1999-01-01")), "2025-06-18");
    assert_eq!(negotiate_protocol_version(None), "2025-06-18");
}

#[test]
fn content_type_must_be_json() {
    let mut headers = HeaderMap::new();
    assert!(!is_json_content_type(&headers));
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain"));
    assert!(!is_json_content_type(&headers));
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    assert!(is_json_content_type(&headers));
}

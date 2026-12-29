//! The window's Content Security Policy (`tauri.conf.json`).
//!
//! Analytics, logs, problem reports and Hugging Face downloads go through
//! Rust (`telemetry`, `hf`), so the window must not reach those hosts itself: an injected
//! script could send data there under a key of its own. And the page runs
//! no `eval`, since zod is set to jitless at start (`src/lib/zod-no-eval.ts`).

use serde_json::Value;

const CONFIG: &str = include_str!("../tauri.conf.json");

/// Hosts the window must not reach: Rust talks to the first five, and
/// license.desertant.com is no longer used at all since 2.0.11.
const RUST_ONLY_HOSTS: &[&str] = &[
    "posthog",
    "huggingface",
    "hf.co",
    "axiom",
    "backstage.amajor.ai",
    "license.desertant.com",
];

fn directive(name: &str) -> Vec<String> {
    let config: Value = serde_json::from_str(CONFIG).expect("tauri.conf.json is JSON");
    let value = config
        .pointer("/app/security/csp")
        .and_then(|csp| csp.get(name))
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("the CSP has a {name} directive"));
    value.split_whitespace().map(str::to_ascii_lowercase).collect()
}

#[test]
fn connect_src_has_no_host_that_only_rust_talks_to() {
    let sources = directive("connect-src");
    let reachable: Vec<&String> = sources
        .iter()
        .filter(|source| RUST_ONLY_HOSTS.iter().any(|host| source.contains(host)))
        .collect();
    assert!(reachable.is_empty(), "connect-src lets the window reach {reachable:?}");
}

#[test]
fn connect_src_has_no_wildcard_source() {
    let sources = directive("connect-src");
    for open in ["https:", "http:", "wss:", "ws:"] {
        assert!(!sources.iter().any(|source| source == open), "connect-src allows {open}");
    }
    // A bare `*` or a host pattern such as `https://*.example.com`.
    let wild: Vec<&String> = sources.iter().filter(|source| source.contains('*')).collect();
    assert!(wild.is_empty(), "connect-src has wildcard sources {wild:?}");
}

#[test]
fn script_src_does_not_allow_eval() {
    let sources = directive("script-src");
    assert!(!sources.iter().any(|source| source == "'unsafe-eval'"));
    assert!(!sources.iter().any(|source| source == "'unsafe-inline'"));
}

#[test]
fn script_src_still_allows_webassembly() {
    assert!(directive("script-src").iter().any(|source| source == "'wasm-unsafe-eval'"));
}

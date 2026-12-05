//! Tests of the host allow list and of the custom endpoint rules, against
//! the cases the window's tests use too (`cases.json`).

use serde::Deserialize;

use super::*;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cases {
    custom_origin: String,
    cases: Vec<Case>,
    endpoints: Vec<Endpoint>,
}

#[derive(Deserialize)]
struct Case {
    url: String,
    /// "provider", "local", "custom" or null when the URL is refused.
    kind: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Endpoint {
    base_url: String,
    /// The origin the address stands for, or null when it breaks the rules.
    origin: Option<String>,
}

fn cases() -> Cases {
    serde_json::from_str(include_str!("cases.json")).expect("cases parse")
}

fn kind_name(kind: HostKind) -> &'static str {
    match kind {
        HostKind::Provider => "provider",
        HostKind::Local => "local",
        HostKind::Custom => "custom",
    }
}

#[test]
fn the_shared_cases_are_classified_as_the_window_classifies_them() {
    let cases = cases();
    assert!(cases.cases.len() > 40);
    for case in &cases.cases {
        let got = parse_url(&case.url)
            .and_then(|url| classify(&url, Some(&cases.custom_origin)))
            .map(kind_name);
        assert_eq!(got, case.kind.as_deref(), "{}", case.url);
    }
}

#[test]
fn every_kind_and_a_refusal_appear_in_the_shared_cases() {
    let cases = cases();
    for wanted in [Some("provider"), Some("local"), Some("custom"), None] {
        assert!(
            cases.cases.iter().any(|case| case.kind.as_deref() == wanted),
            "{wanted:?}"
        );
    }
}

#[test]
fn every_fixed_host_and_local_origin_is_allowed_at_its_root() {
    for host in PROVIDER_HOSTS {
        let url = Url::parse(&format!("https://{host}/v1/models")).unwrap();
        assert_eq!(classify(&url, None), Some(HostKind::Provider), "{host}");
        let plain = Url::parse(&format!("http://{host}/v1/models")).unwrap();
        assert_eq!(classify(&plain, None), None, "{host}");
    }
    for origin in LOCAL_ORIGINS {
        let url = Url::parse(&format!("{origin}/v1/models")).unwrap();
        assert_eq!(classify(&url, None), Some(HostKind::Local), "{origin}");
        assert!(is_loopback(&url), "{origin}");
    }
}

#[test]
fn without_an_allowed_custom_origin_no_custom_url_passes() {
    let cases = cases();
    for case in &cases.cases {
        if case.kind.as_deref() != Some("custom") {
            continue;
        }
        let url = Url::parse(&case.url).expect("custom case parses");
        assert_eq!(classify(&url, None), None, "{}", case.url);
        assert_eq!(classify(&url, Some("https://other.example")), None, "{}", case.url);
    }
}

#[test]
fn a_plain_http_origin_is_never_custom_unless_it_is_this_computer() {
    let remote = Url::parse("http://llm.example.com/v1/chat/completions").unwrap();
    assert_eq!(classify(&remote, Some("http://llm.example.com")), None);
    let lan = Url::parse("http://192.168.1.10:8080/v1/models").unwrap();
    assert_eq!(classify(&lan, Some("http://192.168.1.10:8080")), None);
    let local = Url::parse("http://localhost:8080/v1/chat/completions").unwrap();
    assert_eq!(
        classify(&local, Some("http://localhost:8080")),
        Some(HostKind::Custom)
    );
    let v6 = Url::parse("http://[::1]:8080/v1/models").unwrap();
    assert_eq!(classify(&v6, Some("http://[::1]:8080")), Some(HostKind::Custom));
}

#[test]
fn an_approval_covers_one_origin_exactly() {
    let approved = Some("https://llm.example.com");
    for (raw, allowed) in [
        ("https://llm.example.com/v1/models", true),
        ("https://llm.example.com:443/v1/models", true),
        ("https://llm.example.com:8443/v1/models", false),
        ("https://sub.llm.example.com/v1/models", false),
        ("https://llm.example.com.evil.example/v1/models", false),
        ("https://user:pw@llm.example.com/v1/models", false),
        ("http://llm.example.com/v1/models", false),
    ] {
        let url = Url::parse(raw).unwrap();
        assert_eq!(classify(&url, approved).is_some(), allowed, "{raw}");
    }
}

#[test]
fn an_address_longer_than_a_url_may_be_is_not_parsed() {
    let long = format!("https://api.openai.com/{}", "a".repeat(MAX_URL_BYTES));
    assert!(parse_url(&long).is_none());
    assert!(custom_endpoint_origin(&long).is_none());
    assert!(parse_url("https://api.openai.com/v1/models").is_some());
}

#[test]
fn the_shared_endpoint_addresses_give_the_origin_the_window_computes() {
    let cases = cases();
    assert!(cases.endpoints.len() > 20);
    for endpoint in &cases.endpoints {
        assert_eq!(
            custom_endpoint_origin(&endpoint.base_url),
            endpoint.origin,
            "{}",
            endpoint.base_url
        );
    }
}

#[test]
fn an_origin_that_passed_the_rules_passes_them_again_unchanged() {
    // What is stored after the user's yes is read back through the same rules.
    let cases = cases();
    for endpoint in &cases.endpoints {
        if let Some(origin) = &endpoint.origin {
            assert_eq!(custom_endpoint_origin(origin).as_ref(), Some(origin), "{origin}");
        }
    }
}

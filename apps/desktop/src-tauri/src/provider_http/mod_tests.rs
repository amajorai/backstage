//! Tests of the limits, the URL check and the two clients of the transport.
//! No network: nothing here sends a request. The request table has its own
//! tests in `table.rs`.

use super::*;

#[test]
fn a_response_body_is_bounded_in_size_and_in_time() {
    let young = Duration::from_secs(1);
    assert_eq!(body_limit(0, young), Ok(IDLE_TIMEOUT));
    assert_eq!(body_limit(MAX_RESPONSE_BYTES, young), Ok(IDLE_TIMEOUT));
    assert_eq!(body_limit(MAX_RESPONSE_BYTES + 1, young), Err(ERR_TOO_LARGE));
    assert_eq!(body_limit(1, MAX_LIFETIME), Err(ERR_TIMEOUT));
    assert_eq!(
        body_limit(1, MAX_LIFETIME + Duration::from_secs(1)),
        Err(ERR_TIMEOUT)
    );
}

#[test]
fn the_wait_for_a_piece_never_outlasts_the_lifetime() {
    let nearly_over = MAX_LIFETIME - Duration::from_secs(7);
    assert_eq!(body_limit(1, nearly_over), Ok(Duration::from_secs(7)));
    assert!(IDLE_TIMEOUT < MAX_LIFETIME);
}

#[test]
fn a_request_url_must_parse_and_be_on_the_allow_list() {
    assert!(checked_url("https://api.anthropic.com/v1/messages").is_ok());
    assert!(checked_url("http://localhost:11434/v1/models").is_ok());
    for raw in ["", "not a url", "api.openai.com/v1/models"] {
        assert_eq!(checked_url(raw).err(), Some(ERR_BAD_REQUEST), "{raw}");
    }
    let too_long = format!("https://api.openai.com/{}", "a".repeat(hosts::MAX_URL_BYTES));
    assert_eq!(checked_url(&too_long).err(), Some(ERR_BAD_REQUEST));
    // Secure storage is not started in tests, so no custom origin is allowed.
    for raw in [
        "https://evil.example/v1/models",
        "http://api.openai.com/v1/models",
        "https://api.openai.com.evil.example/v1/models",
        "https://user:pw@api.openai.com/v1/models",
        "https://llm.example.com:8443/v1/models",
        "http://localhost:8080/v1/models",
        "file:///C:/Windows/win.ini",
    ] {
        assert_eq!(checked_url(raw).err(), Some(ERR_REFUSED), "{raw}");
    }
}

#[test]
fn plain_http_goes_only_to_the_client_that_is_not_https_only() {
    // The remote client refuses http by itself (`https_only`), so a mistake
    // in the allow list still could not send a key in clear over a network.
    for raw in ["http://localhost:11434/v1", "http://127.0.0.1:1234/v1", "http://[::1]:8080/v1"] {
        assert!(hosts::is_loopback(&Url::parse(raw).unwrap()), "{raw}");
    }
    for raw in [
        "https://api.openai.com/v1",
        "http://192.168.1.10:8080/v1",
        "http://localhost.evil.example/v1",
        "http://localhost./v1",
        "http://127.0.0.2:8080/v1",
        "http://[::ffff:127.0.0.1]:8080/v1",
        "http://0.0.0.0:8080/v1",
    ] {
        assert!(!hosts::is_loopback(&Url::parse(raw).unwrap()), "{raw}");
    }
}

#[test]
fn an_answer_to_a_local_request_from_another_address_is_refused() {
    let from = |text: &str| Some(text.parse::<SocketAddr>().unwrap());
    assert!(answered_from_the_right_place(true, from("127.0.0.1:11434")));
    assert!(answered_from_the_right_place(true, from("[::1]:11434")));
    assert!(!answered_from_the_right_place(true, from("192.168.1.10:11434")));
    assert!(!answered_from_the_right_place(true, from("93.184.216.34:80")));
    // A request over a network may be answered from anywhere: TLS names the host.
    assert!(answered_from_the_right_place(false, from("93.184.216.34:443")));
    assert!(answered_from_the_right_place(false, None));
}

#[test]
fn both_clients_can_be_built() {
    assert!(build_client(true).is_some());
    assert!(build_client(false).is_some());
    assert!(client_for(true).is_ok());
    assert!(client_for(false).is_ok());
}

#[test]
fn a_request_is_checked_before_a_slot_is_taken() {
    let request = |id: &str, method: &str, url: &str, header: (&str, &str)| ProviderRequest {
        id: id.to_string(),
        method: method.to_string(),
        url: url.to_string(),
        headers: vec![(header.0.to_string(), header.1.to_string())],
        body_text: None,
        body_base64: None,
    };
    const ID: &str = "3f2b6c1e-8a51-4c0e-9d57-0f6a5f0a9b11";
    const URL: &str = "https://api.openai.com/v1/models";
    let good = checked(&request(ID, "GET", URL, ("authorization", "Bearer test")));
    assert!(good.is_ok_and(|plan| !plan.to_this_computer && plan.headers.len() == 1));
    let local = checked(&request(ID, "GET", "http://127.0.0.1:1234/v1/models", ("accept", "*/*")));
    assert!(local.is_ok_and(|plan| plan.to_this_computer));
    for (bad, code) in [
        (request("req-1", "GET", URL, ("a", "b")), ERR_BAD_REQUEST),
        (request(ID, "TRACE", URL, ("a", "b")), ERR_BAD_REQUEST),
        (request(ID, "GET", URL, ("a", "b\r\nc: d")), ERR_BAD_REQUEST),
        (request(ID, "GET", "https://evil.example/", ("a", "b")), ERR_REFUSED),
    ] {
        assert_eq!(checked(&bad).err(), Some(code));
    }
}

#[test]
fn error_codes_have_the_shape_the_window_parses() {
    for code in ERROR_CODES {
        let name = code.strip_prefix("provider_http:").expect("prefix");
        assert!(!name.is_empty());
        assert!(name.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'), "{code}");
    }
}

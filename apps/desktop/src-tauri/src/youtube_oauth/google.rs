//! Google's endpoints the sign-in uses: the authorize page, the token,
//! revoke and YouTube channel endpoints. Secrets come in as arguments and
//! only what the caller needs goes out; nothing here logs, and every error
//! is a `Failure`, never Google's own message.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::{rngs::OsRng, RngCore};
use serde_json::Value;
use sha2::Digest;

use super::vault::{Channel, Client};
use super::Failure;

pub(super) const SCOPE_READONLY: &str = "https://www.googleapis.com/auth/youtube.readonly";
const SCOPE_UPLOAD: &str = "https://www.googleapis.com/auth/youtube.upload";
const SCOPE_ANALYTICS: &str = "https://www.googleapis.com/auth/yt-analytics.readonly";

const AUTHORIZE_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const CHANNELS_URL: &str = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";

/// The PKCE pair of one sign-in: the verifier stays here, Google sees only
/// its SHA-256 (`S256`).
pub(super) struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

impl Pkce {
    pub(super) fn new() -> Self {
        // 64 random bytes: an 86 character verifier (RFC 7636 allows 43 to 128).
        let verifier = random_token(64);
        let challenge = challenge_for(&verifier);
        Self { verifier, challenge }
    }
}

fn challenge_for(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(sha2::Sha256::digest(verifier.as_bytes()))
}

/// `bytes` bytes from the system's secure random source, base64url encoded.
pub(super) fn random_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    OsRng.fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

/// Google's consent page for this sign-in.
pub(super) fn authorize_url(client_id: &str, redirect_uri: &str, challenge: &str, state: &str) -> String {
    let scope = [SCOPE_READONLY, SCOPE_UPLOAD, SCOPE_ANALYTICS].join(" ");
    let params: [(&str, &str); 9] = [
        ("client_id", client_id),
        ("redirect_uri", redirect_uri),
        ("response_type", "code"),
        ("scope", scope.as_str()),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256"),
        ("state", state),
        // A refresh token, and the consent screen every time so Google
        // always hands one out. The account chooser comes first, so a
        // reconnect can pick the account (or brand account) that owns the
        // channel.
        ("access_type", "offline"),
        ("prompt", "select_account consent"),
    ];
    let query: Vec<String> = params
        .iter()
        .map(|(key, value)| format!("{key}={}", encode(value)))
        .collect();
    format!("{AUTHORIZE_URL}?{}", query.join("&"))
}

/// What Google handed out for an authorization code.
pub(super) struct Grant {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
    /// The scopes the person really granted, space separated.
    pub scope: String,
}

/// A new access token from a refresh.
pub(super) struct Refreshed {
    pub access_token: String,
    pub expires_at: i64,
    /// Google rarely rotates the refresh token; when it does, keep the new one.
    pub refresh_token: Option<String>,
}

/// Posts a form and reads the JSON answer (Google's token and revoke
/// endpoints answer JSON on success and on error). `Null` when the answer is
/// not JSON.
async fn post_form(http: &reqwest::Client, url: &str, form: &[(&str, &str)]) -> Result<Value, Failure> {
    let response = http.post(url).form(form).send().await.map_err(|_| Failure::Offline)?;
    Ok(response.json::<Value>().await.unwrap_or(Value::Null))
}

pub(super) async fn exchange_code(
    http: &reqwest::Client,
    client: &Client,
    code: &str,
    verifier: &str,
    redirect_uri: &str,
) -> Result<Grant, Failure> {
    let form = [
        ("code", code),
        ("client_id", client.id.as_str()),
        ("client_secret", client.secret.as_str()),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code"),
        ("code_verifier", verifier),
    ];
    parse_grant(&post_form(http, TOKEN_URL, &form).await?, super::unix_now())
}

fn parse_grant(body: &Value, now: i64) -> Result<Grant, Failure> {
    if let Some(error) = body["error"].as_str() {
        return Err(match error {
            "invalid_client" | "unauthorized_client" => Failure::ClientInvalid,
            _ => Failure::ExchangeFailed,
        });
    }
    match (
        non_empty(&body["access_token"]),
        non_empty(&body["refresh_token"]),
        body["expires_in"].as_i64(),
    ) {
        (Some(access_token), Some(refresh_token), Some(expires_in)) if expires_in > 0 => Ok(Grant {
            access_token,
            refresh_token,
            expires_at: now + expires_in,
            scope: body["scope"].as_str().unwrap_or("").to_string(),
        }),
        _ => Err(Failure::ExchangeFailed),
    }
}

pub(super) async fn refresh(http: &reqwest::Client, client: &Client, refresh_token: &str) -> Result<Refreshed, Failure> {
    let form = [
        ("refresh_token", refresh_token),
        ("client_id", client.id.as_str()),
        ("client_secret", client.secret.as_str()),
        ("grant_type", "refresh_token"),
    ];
    parse_refresh(&post_form(http, TOKEN_URL, &form).await?, super::unix_now())
}

fn parse_refresh(body: &Value, now: i64) -> Result<Refreshed, Failure> {
    if let Some(error) = body["error"].as_str() {
        // The grant is gone: revoked by the person, expired (a client in
        // "testing" mode keeps refresh tokens for 7 days), or the client was
        // deleted. Only a new sign-in helps.
        return Err(match error {
            "invalid_grant" | "invalid_client" | "unauthorized_client" => Failure::Reauth,
            _ => Failure::ExchangeFailed,
        });
    }
    match (non_empty(&body["access_token"]), body["expires_in"].as_i64()) {
        (Some(access_token), Some(expires_in)) if expires_in > 0 => Ok(Refreshed {
            access_token,
            expires_at: now + expires_in,
            refresh_token: non_empty(&body["refresh_token"]),
        }),
        _ => Err(Failure::ExchangeFailed),
    }
}

/// Revokes a token, which ends the whole grant when it is the refresh token.
/// A token Google no longer knows needs no revoking and counts as done.
pub(super) async fn revoke(http: &reqwest::Client, token: &str) -> Result<(), Failure> {
    let response = http
        .post(REVOKE_URL)
        .form(&[("token", token)])
        .send()
        .await
        .map_err(|_| Failure::Offline)?;
    if response.status().is_success() {
        return Ok(());
    }
    revoke_outcome(&response.json::<Value>().await.unwrap_or(Value::Null))
}

fn revoke_outcome(body: &Value) -> Result<(), Failure> {
    match body["error"].as_str() {
        Some("invalid_token") => Ok(()),
        _ => Err(Failure::RevokeFailed),
    }
}

/// For a grant that must not be kept (a scope left unticked, no channel).
pub(super) async fn revoke_quietly(http: &reqwest::Client, token: &str) {
    let _ = revoke(http, token).await;
}

/// The signed-in account's channel.
pub(super) async fn fetch_channel(http: &reqwest::Client, access_token: &str) -> Result<Channel, Failure> {
    let response = http
        .get(CHANNELS_URL)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|_| Failure::Offline)?;
    let ok = response.status().is_success();
    parse_channel(ok, &response.json::<Value>().await.unwrap_or(Value::Null))
}

fn parse_channel(ok: bool, body: &Value) -> Result<Channel, Failure> {
    if !ok {
        return Err(if is_service_disabled(body) {
            Failure::DataApiOff
        } else {
            Failure::ExchangeFailed
        });
    }
    let item = &body["items"][0];
    let id = non_empty(&item["id"]).ok_or(Failure::NoChannel)?;
    let snippet = &item["snippet"];
    let avatar = snippet["thumbnails"]["default"]["url"].as_str().unwrap_or("");
    Ok(Channel {
        id,
        title: snippet["title"].as_str().unwrap_or("").to_string(),
        // Shown in an <img>: only an https URL is kept.
        thumbnail: if avatar.starts_with("https://") { avatar.to_string() } else { String::new() },
    })
}

pub(super) fn has_scope(granted: &str, wanted: &str) -> bool {
    granted.split_whitespace().any(|scope| scope == wanted)
}

fn is_service_disabled(body: &Value) -> bool {
    let reasons = body["error"]["errors"].as_array().into_iter().flatten();
    let details = body["error"]["details"].as_array().into_iter().flatten();
    reasons
        .filter_map(|e| e["reason"].as_str())
        .chain(details.filter_map(|d| d["reason"].as_str()))
        .any(|r| r == "accessNotConfigured" || r == "SERVICE_DISABLED")
}

fn non_empty(value: &Value) -> Option<String> {
    value.as_str().filter(|s| !s.is_empty()).map(str::to_string)
}

/// Percent-encoding for a URL query value.
fn encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(byte as char),
            b => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn pkce_uses_s256_of_the_verifier() {
        // RFC 7636, appendix B.
        assert_eq!(
            challenge_for("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let pkce = Pkce::new();
        assert_eq!(pkce.verifier.len(), 86);
        assert_eq!(pkce.challenge, challenge_for(&pkce.verifier));
        assert_ne!(Pkce::new().verifier, pkce.verifier);
    }

    #[test]
    fn random_tokens_are_url_safe_and_differ() {
        let a = random_token(32);
        assert_eq!(a.len(), 43);
        assert!(a.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'));
        assert_ne!(a, random_token(32));
    }

    #[test]
    fn the_authorize_url_asks_for_pkce_state_and_offline_access() {
        let url = authorize_url("id.apps.googleusercontent.com", "http://127.0.0.1:5000", "chal", "st&x");
        assert!(url.starts_with("https://accounts.google.com/o/oauth2/v2/auth?"));
        assert!(url.contains("client_id=id.apps.googleusercontent.com"));
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A5000"));
        assert!(url.contains("code_challenge=chal&code_challenge_method=S256"));
        assert!(url.contains("state=st%26x"));
        assert!(url.contains("access_type=offline"));
        assert!(url.contains("prompt=select_account%20consent"));
        assert!(url.contains("youtube.readonly"));
        assert!(url.contains("yt-analytics.readonly"));
        assert!(!url.contains("client_secret"));
    }

    #[test]
    fn a_grant_needs_both_tokens_and_a_lifetime() {
        let body = json!({"access_token": "a", "refresh_token": "r", "expires_in": 3599, "scope": "s1 s2"});
        let grant = parse_grant(&body, 1000).expect("grant");
        assert_eq!(grant.expires_at, 4599);
        assert_eq!(grant.scope, "s1 s2");
        let failure = |body: Value| parse_grant(&body, 0).err();
        assert_eq!(failure(json!({"access_token": "a", "expires_in": 3599})), Some(Failure::ExchangeFailed));
        assert_eq!(failure(json!({"error": "invalid_client"})), Some(Failure::ClientInvalid));
        assert_eq!(failure(json!({"error": "invalid_grant"})), Some(Failure::ExchangeFailed));
        assert_eq!(failure(Value::Null), Some(Failure::ExchangeFailed));
    }

    #[test]
    fn a_dead_grant_asks_for_a_new_sign_in() {
        let failure = |body: Value| parse_refresh(&body, 0).err();
        assert_eq!(failure(json!({"error": "invalid_grant"})), Some(Failure::Reauth));
        assert_eq!(failure(json!({"error": "invalid_client"})), Some(Failure::Reauth));
        assert_eq!(failure(json!({"error": "server_error"})), Some(Failure::ExchangeFailed));
        assert_eq!(failure(json!({"access_token": "", "expires_in": 3599})), Some(Failure::ExchangeFailed));
        let ok = parse_refresh(&json!({"access_token": "t", "expires_in": 3599}), 10).expect("token");
        assert_eq!(ok.expires_at, 3609);
        assert_eq!(ok.refresh_token, None);
        let rotated = parse_refresh(&json!({"access_token": "t", "expires_in": 1, "refresh_token": "n"}), 0);
        assert_eq!(rotated.expect("token").refresh_token.as_deref(), Some("n"));
    }

    #[test]
    fn an_unknown_token_counts_as_revoked() {
        assert_eq!(revoke_outcome(&json!({"error": "invalid_token"})), Ok(()));
        assert_eq!(revoke_outcome(&json!({"error": "invalid_request"})), Err(Failure::RevokeFailed));
        assert_eq!(revoke_outcome(&Value::Null), Err(Failure::RevokeFailed));
    }

    #[test]
    fn reads_the_channel_or_says_why_not() {
        let body = json!({"items": [{"id": "UC1", "snippet": {"title": "Mine",
            "thumbnails": {"default": {"url": "https://yt3.ggpht.com/a"}}}}]});
        let channel = parse_channel(true, &body).expect("channel");
        assert_eq!((channel.id.as_str(), channel.title.as_str()), ("UC1", "Mine"));
        assert_eq!(channel.thumbnail, "https://yt3.ggpht.com/a");
        let plain = json!({"items": [{"id": "UC1", "snippet": {"thumbnails": {"default": {"url": "javascript:x"}}}}]});
        assert_eq!(parse_channel(true, &plain).expect("channel").thumbnail, "");
        assert_eq!(parse_channel(true, &json!({"items": []})).err(), Some(Failure::NoChannel));
        assert_eq!(parse_channel(true, &json!({})).err(), Some(Failure::NoChannel));
        let off = json!({"error": {"errors": [{"reason": "accessNotConfigured"}]}});
        assert_eq!(parse_channel(false, &off).err(), Some(Failure::DataApiOff));
        let off = json!({"error": {"details": [{"reason": "SERVICE_DISABLED"}]}});
        assert_eq!(parse_channel(false, &off).err(), Some(Failure::DataApiOff));
        let other = json!({"error": {"errors": [{"reason": "forbidden"}]}});
        assert_eq!(parse_channel(false, &other).err(), Some(Failure::ExchangeFailed));
    }

    #[test]
    fn scope_check_matches_whole_scopes() {
        let granted = format!("{SCOPE_UPLOAD} {SCOPE_READONLY}");
        assert!(has_scope(&granted, SCOPE_READONLY));
        assert!(!has_scope(SCOPE_UPLOAD, SCOPE_READONLY));
        assert!(!has_scope("", SCOPE_READONLY));
    }
}

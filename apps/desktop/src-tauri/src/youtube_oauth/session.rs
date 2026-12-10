//! Commands for the stored sign-in: its status, a fresh access token, sign
//! out, and saving or forgetting the user's OAuth client.
//!
//! The refresh token and the client secret never leave this side. The web
//! view gets an access token (it calls the YouTube APIs itself); a refresh,
//! when one is due, happens here.

use once_cell::sync::Lazy;
use serde::Serialize;

use super::google;
use super::vault::{self, Client};
use super::{http_client, unix_now, Failure};

/// A token with less time left than this is refreshed first, so a call that
/// starts with it cannot fail halfway through an upload.
const REFRESH_MARGIN_SECS: i64 = 120;
/// Longest client id or secret accepted (Google's are well under 100).
const MAX_CLIENT_FIELD: usize = 512;

/// One refresh at a time: the page and the panels ask together, and two
/// refreshes would each store a token. Sign out and the sign-in's save hold
/// it too, so a refresh under way cannot store over their changes. Taken
/// before `sign_in::PENDING`, never after it.
pub(super) static REFRESHING: Lazy<tokio::sync::Mutex<()>> = Lazy::new(|| tokio::sync::Mutex::new(()));

#[derive(Serialize)]
pub struct SignInStatus {
    signed_in: bool,
    channel_id: Option<String>,
    channel_name: Option<String>,
    channel_thumbnail: Option<String>,
    /// Whether an OAuth client is saved. Its id is shown in Settings; its
    /// secret is never sent.
    client_saved: bool,
    client_id: Option<String>,
}

#[derive(Serialize)]
pub struct AccessToken {
    access_token: String,
    /// Unix seconds.
    expires_at: i64,
}

// `async`: reads or writes the vault files, so it runs off the main thread.
// The command name and arguments are unchanged.
#[tauri::command(async)]
pub fn youtube_oauth_status() -> Result<SignInStatus, String> {
    let channel = vault::channel()?;
    let client_saved = vault::client()?.is_some();
    let client_id = if client_saved { vault::client_id()? } else { None };
    Ok(SignInStatus {
        signed_in: channel.is_some(),
        channel_id: channel.as_ref().map(|c| c.id.clone()),
        channel_name: channel.as_ref().map(|c| c.title.clone()),
        channel_thumbnail: channel.map(|c| c.thumbnail),
        client_saved,
        client_id,
    })
}

/// An access token with at least `REFRESH_MARGIN_SECS` left, refreshed here
/// when needed. `fresh` asks for a new one even when the stored one has time
/// left: YouTube refused it (a 401), so it was cut short.
#[tauri::command]
pub async fn youtube_access_token(fresh: Option<bool>) -> Result<AccessToken, String> {
    let _one_at_a_time = REFRESHING.lock().await;
    let refresh_token = vault::refresh_token()?.ok_or(Failure::NotSignedIn)?;
    if fresh != Some(true) {
        if let Some((access_token, expires_at)) = vault::access_token()? {
            if expires_at - unix_now() > REFRESH_MARGIN_SECS {
                return Ok(AccessToken { access_token, expires_at });
            }
        }
    }
    let client = vault::client()?.ok_or(Failure::ClientMissing)?;
    let refreshed = google::refresh(&http_client()?, &client, &refresh_token).await?;
    vault::save_access_token(&refreshed.access_token, refreshed.expires_at)?;
    if let Some(rotated) = refreshed.refresh_token.as_deref() {
        vault::save_refresh_token(rotated)?;
    }
    Ok(AccessToken {
        access_token: refreshed.access_token,
        expires_at: refreshed.expires_at,
    })
}

/// Revokes the grant at Google and removes the sign-in. The OAuth client
/// stays saved. When Google cannot be reached or refuses, the sign-in is
/// kept so the person can try again: removing it locally would leave the
/// grant alive at Google with no way to revoke it from here.
#[tauri::command]
pub async fn youtube_oauth_sign_out() -> Result<(), String> {
    let _one_at_a_time = REFRESHING.lock().await;
    let token = match vault::refresh_token()? {
        Some(token) => Some(token),
        None => vault::access_token()?.map(|(token, _)| token),
    };
    if let Some(token) = token {
        google::revoke(&http_client()?, &token).await?;
    }
    vault::clear_session()?;
    Ok(())
}

// `async`: reads or writes the vault files, so it runs off the main thread.
// The command name and arguments are unchanged.
#[tauri::command(async)]
pub fn youtube_oauth_save_client(client_id: String, client_secret: String) -> Result<(), String> {
    let client = Client {
        id: checked_client_field(&client_id)?,
        secret: checked_client_field(&client_secret)?,
    };
    vault::save_client(&client)?;
    Ok(())
}

// `async`: reads or writes the vault files, so it runs off the main thread.
// The command name and arguments are unchanged.
#[tauri::command(async)]
pub fn youtube_oauth_forget_client() -> Result<(), String> {
    vault::forget_client()?;
    Ok(())
}

/// A client id or secret as typed: surrounding spaces dropped, nothing
/// inside that cannot be part of one.
fn checked_client_field(raw: &str) -> Result<String, Failure> {
    let value = raw.trim();
    if value.is_empty() {
        return Err(Failure::ClientMissing);
    }
    if value.len() > MAX_CLIENT_FIELD || value.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(Failure::ClientMalformed);
    }
    Ok(value.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_fields_are_trimmed_and_checked() {
        assert_eq!(checked_client_field("  abc.apps.googleusercontent.com \n"), Ok("abc.apps.googleusercontent.com".into()));
        assert_eq!(checked_client_field("   "), Err(Failure::ClientMissing));
        assert_eq!(checked_client_field("ab c"), Err(Failure::ClientMalformed));
        assert_eq!(checked_client_field("ab\u{0}c"), Err(Failure::ClientMalformed));
        assert_eq!(checked_client_field(&"a".repeat(MAX_CLIENT_FIELD + 1)), Err(Failure::ClientMalformed));
    }

    #[test]
    fn the_status_sends_no_secret() {
        let status = SignInStatus {
            signed_in: true,
            channel_id: Some("UC1".into()),
            channel_name: None,
            channel_thumbnail: None,
            client_saved: true,
            client_id: Some("id".into()),
        };
        let json = serde_json::to_value(&status).expect("json");
        for key in json.as_object().expect("object").keys() {
            assert!(!key.contains("secret") && !key.contains("token"), "{key}");
        }
    }
}

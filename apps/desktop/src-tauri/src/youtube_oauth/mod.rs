//! YouTube sign-in: Google OAuth for a desktop app, with PKCE, a random
//! state and a one-shot loopback redirect on 127.0.0.1.
//!
//! The refresh token, the client secret and the PKCE verifier are read and
//! written by this module only. No command here returns them, sends them in
//! an event, writes them to a log or puts them in an error. The window's own
//! `secure_storage_*` commands refuse the `yt_oauth_` names
//! (`secure_entry::check_window_name`), and its file access leaves out the
//! secure storage folder in any letter case (the `fs:scope` deny in
//! `capabilities/default.json` and `secret_folders`).
//! That keeps them from a web view that runs only this app's code; it is not
//! a wall against code that already runs as the user on this computer.
//! The web view gets the channel's public details (id, title, avatar) and,
//! through `youtube_access_token`, a short-lived access token for the
//! YouTube API calls it makes itself. Errors cross as short codes
//! (`Failure::code`), so no raw provider answer can end up on screen.
//!
//! - `sign_in`: the sign-in flow and its commands (start, cancel).
//! - `loopback`: the local listener Google redirects the browser to.
//! - `google`: Google's authorize, token, revoke and channel endpoints.
//! - `vault`: the sign-in and the user's OAuth client in secure storage.
//! - `session`: commands for the stored sign-in (status, access token,
//!   sign out, saving or forgetting the OAuth client).

mod google;
mod loopback;
pub mod session;
pub mod sign_in;
mod vault;

use std::time::{Duration, SystemTime};

/// Why a YouTube sign-in command did not do its job. The web view turns
/// each code into words (`src/lib/youtube-sign-in.ts`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Failure {
    /// The person said no on Google's consent screen.
    Cancelled,
    /// Google did not redirect back within the sign-in window.
    TimedOut,
    /// Google could not be reached.
    Offline,
    /// No OAuth client (id and secret) is saved yet.
    ClientMissing,
    /// The client id or secret typed in Settings is not well formed.
    ClientMalformed,
    /// Google refused the client id or secret.
    ClientInvalid,
    /// Google did not hand out tokens for the code.
    ExchangeFailed,
    /// The person left the YouTube read permission unticked.
    ScopeMissing,
    /// The YouTube Data API is off in the client's Cloud project.
    DataApiOff,
    /// The Google account has no YouTube channel.
    NoChannel,
    /// Secure storage could not be read or written.
    StoreFailed,
    /// No channel is signed in.
    NotSignedIn,
    /// The grant is gone (revoked, expired, client deleted): sign in again.
    Reauth,
    /// Google refused to revoke the grant for another reason.
    RevokeFailed,
    /// Anything else on this computer (no free port, no HTTP client).
    Internal,
}

impl Failure {
    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::Cancelled => "cancelled",
            Self::TimedOut => "timeout",
            Self::Offline => "offline",
            Self::ClientMissing => "client_missing",
            Self::ClientMalformed => "client_malformed",
            Self::ClientInvalid => "client_invalid",
            Self::ExchangeFailed => "exchange_failed",
            Self::ScopeMissing => "scope_missing",
            Self::DataApiOff => "data_api_off",
            Self::NoChannel => "no_channel",
            Self::StoreFailed => "store_failed",
            Self::NotSignedIn => "not_signed_in",
            Self::Reauth => "reauth",
            Self::RevokeFailed => "revoke_failed",
            Self::Internal => "internal",
        }
    }
}

impl From<Failure> for String {
    fn from(failure: Failure) -> Self {
        failure.code().to_string()
    }
}

/// The HTTP client for Google calls: a hard time limit, no redirects (none
/// of these endpoints redirects, and a token must never follow one).
fn http_client() -> Result<reqwest::Client, Failure> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| Failure::Internal)
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_failure_has_its_own_short_code() {
        let all = [
            Failure::Cancelled,
            Failure::TimedOut,
            Failure::Offline,
            Failure::ClientMissing,
            Failure::ClientMalformed,
            Failure::ClientInvalid,
            Failure::ExchangeFailed,
            Failure::ScopeMissing,
            Failure::DataApiOff,
            Failure::NoChannel,
            Failure::StoreFailed,
            Failure::NotSignedIn,
            Failure::Reauth,
            Failure::RevokeFailed,
            Failure::Internal,
        ];
        let mut codes: Vec<&str> = all.iter().map(|f| f.code()).collect();
        for code in &codes {
            assert!(code.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'), "{code}");
        }
        codes.sort_unstable();
        codes.dedup();
        assert_eq!(codes.len(), all.len());
        assert_eq!(String::from(Failure::Reauth), "reauth");
    }
}

//! The one client for Hugging Face and the waits around it: for the answer,
//! and for each piece of a body, each bounded in time and stopped by a
//! cancel.

use std::sync::OnceLock;
use std::time::Duration;

use reqwest::Url;

use super::error::{status_error, HfError};
use super::hosts;
use super::jobs::Job;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// Until the response headers arrive (redirects included).
const HEAD_TIMEOUT: Duration = Duration::from_secs(60);
/// Between two pieces of a body.
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);

fn build_client() -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .redirect(hosts::redirect_policy())
        .https_only(true)
        .referer(false)
        .connect_timeout(CONNECT_TIMEOUT)
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .user_agent(concat!("Backstage/", env!("CARGO_PKG_VERSION")))
        .build()
        .ok()
}

/// The client every Hugging Face request goes through: https only, TLS 1.2
/// or newer, redirects only within Hugging Face (`hosts::redirect_policy`).
pub(crate) fn client() -> Result<&'static reqwest::Client, HfError> {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(build_client)
        .as_ref()
        .ok_or(HfError::Network)
}

/// A GET request for a URL that passed `hosts::start_url`. The token, when
/// there is one, goes only to the start host: reqwest drops it on a redirect
/// to another host.
pub(crate) fn get(url: Url, token: Option<&str>) -> Result<reqwest::RequestBuilder, HfError> {
    let request = client()?.get(url);
    Ok(match token {
        Some(token) => request.bearer_auth(token),
        None => request,
    })
}

/// Sends a request and waits for the answer, whatever its status.
pub(crate) async fn send_any(
    request: reqwest::RequestBuilder,
    job: &Job,
) -> Result<reqwest::Response, HfError> {
    tokio::select! {
        () = job.cancelled() => Err(HfError::Cancelled),
        sent = tokio::time::timeout(HEAD_TIMEOUT, request.send()) => match sent {
            Err(_) => Err(HfError::Timeout),
            Ok(Err(error)) if error.is_redirect() => Err(HfError::Refused),
            Ok(Err(error)) if error.is_timeout() => Err(HfError::Timeout),
            Ok(Err(_)) => Err(HfError::Network),
            Ok(Ok(response)) => Ok(response),
        },
    }
}

/// Sends a request and waits for a successful answer.
pub(crate) async fn send(
    request: reqwest::RequestBuilder,
    job: &Job,
) -> Result<reqwest::Response, HfError> {
    let response = send_any(request, job).await?;
    if response.status().is_success() {
        Ok(response)
    } else {
        Err(status_error(response.status()))
    }
}

/// Waits for the next piece of a body and hands it to `take`. `Ok(false)`
/// at the end of the body.
pub(crate) async fn next_piece(
    response: &mut reqwest::Response,
    job: &Job,
    take: impl FnOnce(&[u8]) -> Result<(), HfError>,
) -> Result<bool, HfError> {
    let read = tokio::select! {
        () = job.cancelled() => return Err(HfError::Cancelled),
        read = tokio::time::timeout(IDLE_TIMEOUT, response.chunk()) => read,
    };
    match read {
        Err(_) => Err(HfError::Timeout),
        Ok(Err(_)) => Err(HfError::Network),
        Ok(Ok(None)) => Ok(false),
        Ok(Ok(Some(piece))) => take(&piece).map(|()| true),
    }
}

//! Where Hugging Face requests may go. Pure functions, no network.
//!
//! A request starts only at `huggingface.co` or `hf.co`. Hugging Face then
//! redirects large files to its storage hosts (`cdn-lfs*.hf.co`,
//! `cas-bridge.xethub.hf.co`, `cdn-lfs.huggingface.co`), so a redirect may go
//! to those two domains and their subdomains, and nowhere else. Every hop is
//! https on the default port with no user name or password in the URL.

use reqwest::Url;

use super::cache::is_safe_segment;

/// Longest URL the window may hand over.
pub(crate) const MAX_URL_BYTES: usize = 2048;

/// Most redirects one request may follow.
pub(crate) const MAX_REDIRECTS: usize = 10;

/// Hosts a request may start at.
pub(crate) const START_HOSTS: &[&str] = &["huggingface.co", "hf.co"];

/// Domains a redirect may lead to, each with its subdomains.
pub(crate) const REDIRECT_DOMAINS: &[&str] = &["huggingface.co", "hf.co"];

/// Why a redirect was not followed. Fixed texts: no URL in them.
pub(crate) const ERR_REDIRECT_HOST: &str = "redirect to a host outside Hugging Face";
pub(crate) const ERR_TOO_MANY_REDIRECTS: &str = "too many redirects";

/// https on its default port, no user name, password or fragment.
fn is_plain_https(url: &Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
}

/// The host name, when the URL names one (not an IP address).
fn domain(url: &Url) -> Option<&str> {
    url.domain()
}

/// `host` is `parent` or one of its subdomains.
fn is_within(host: &str, parent: &str) -> bool {
    host == parent
        || host.strip_suffix(parent).is_some_and(|rest| {
            rest.len() > 1 && rest.ends_with('.') && !rest.starts_with('.')
        })
}

/// The URL a request may start at, or `None`.
pub(crate) fn start_url(raw: &str) -> Option<Url> {
    if raw.len() > MAX_URL_BYTES {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    let allowed = is_plain_https(&url)
        && domain(&url).is_some_and(|host| START_HOSTS.contains(&host));
    allowed.then_some(url)
}

/// A path segment a stream may name: not empty and with no `%`, so no
/// encoded `/`, `\` or `..` reaches Hugging Face's router.
fn is_plain_segment(segment: &str) -> bool {
    !segment.is_empty() && !segment.contains('%')
}

/// Whether a stream (`stream.rs`) may ask for `url`, which already passed
/// `start_url`. Only the two kinds of request the Uhm SDK makes: the model
/// API (`/api/models/<owner>/<repo>/tree/<revision>?recursive=true`, so any
/// path under `/api/models/`) and a file of a model repository
/// (`/<owner>/<repo>/resolve/<revision>/<file>`). Nothing else on Hugging
/// Face (other API endpoints, datasets, Spaces, web pages) can be fetched.
pub(crate) fn may_stream(url: &Url) -> bool {
    let Some(segments) = url.path_segments() else {
        return false;
    };
    let segments: Vec<&str> = segments.collect();
    match segments.as_slice() {
        ["api", "models", rest @ ..] => {
            !rest.is_empty() && rest.iter().all(|segment| is_plain_segment(segment))
        }
        [owner, repo, "resolve", revision, file @ ..] => {
            is_safe_segment(owner)
                && is_safe_segment(repo)
                && is_plain_segment(revision)
                && !file.is_empty()
                && file.iter().all(|segment| is_plain_segment(segment))
        }
        _ => false,
    }
}

/// Whether a redirect may lead to `next`.
pub(crate) fn may_redirect_to(next: &Url) -> bool {
    is_plain_https(next)
        && domain(next).is_some_and(|host| {
            REDIRECT_DOMAINS
                .iter()
                .any(|parent| is_within(host, parent))
        })
}

/// What to do with a redirect to `next` after `hops` earlier URLs (the first
/// of them is the start URL). `Err` holds the reason it is refused.
pub(crate) fn redirect_decision(next: &Url, hops: usize) -> Result<(), &'static str> {
    if hops > MAX_REDIRECTS {
        Err(ERR_TOO_MANY_REDIRECTS)
    } else if may_redirect_to(next) {
        Ok(())
    } else {
        Err(ERR_REDIRECT_HOST)
    }
}

/// The redirect policy of every Hugging Face client. reqwest drops the
/// `Authorization` header itself when a redirect changes host, so the user's
/// token goes to the host it was meant for and not to the storage hosts.
pub(crate) fn redirect_policy() -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(|attempt| {
        match redirect_decision(attempt.url(), attempt.previous().len()) {
            Ok(()) => attempt.follow(),
            Err(reason) => attempt.error(reason),
        }
    })
}

#[cfg(test)]
#[path = "hosts_tests.rs"]
mod tests;

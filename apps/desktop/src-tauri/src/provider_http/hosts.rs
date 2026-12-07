//! Where AI provider requests may go. Pure functions, no network.
//!
//! The same rules are written in `src/lib/ai-providers/provider-hosts.ts`
//! (to fail early with a clear message). This file is the check that counts.
//! Both sides are tested against the same cases (`cases.json`).

use reqwest::Url;

/// Official API hosts: https on the default port, nothing else.
pub(crate) const PROVIDER_HOSTS: &[&str] = &[
    "api.anthropic.com",
    "api.openai.com",
    "generativelanguage.googleapis.com",
    "openrouter.ai",
    "api.x.ai",
    "api.groq.com",
    "api.mistral.ai",
    "api.deepseek.com",
    "api.together.xyz",
    "api.fireworks.ai",
    "api.cerebras.ai",
    "api.perplexity.ai",
    "api.moonshot.ai",
    "integrate.api.nvidia.com",
];

/// Ollama and LM Studio on this computer, plain http on their fixed ports.
pub(crate) const LOCAL_ORIGINS: &[&str] = &[
    "http://localhost:11434",
    "http://127.0.0.1:11434",
    "http://localhost:1234",
    "http://127.0.0.1:1234",
];

/// The only hosts plain http is ever sent to.
pub(crate) const LOOPBACK_HOSTS: &[&str] = &["localhost", "127.0.0.1", "[::1]"];

/// The one name among the loopback hosts. Requests to it are pinned to the
/// loopback addresses, whatever a resolver would answer.
pub(crate) const LOCALHOST: &str = "localhost";

const AZURE_SUFFIX: &str = ".openai.azure.com";
const BEDROCK_PREFIX: &str = "bedrock-runtime.";
const BEDROCK_SUFFIX: &str = ".amazonaws.com";

pub(crate) const MAX_URL_BYTES: usize = 2048;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HostKind {
    Provider,
    Local,
    Custom,
}

fn is_alnum_lower(byte: u8) -> bool {
    byte.is_ascii_lowercase() || byte.is_ascii_digit()
}

/// `{resource}.openai.azure.com`: the resource name is one DNS label.
fn is_azure_host(host: &str) -> bool {
    let Some(label) = host.strip_suffix(AZURE_SUFFIX) else {
        return false;
    };
    let bytes = label.as_bytes();
    let (Some(first), Some(last)) = (bytes.first(), bytes.last()) else {
        return false;
    };
    bytes.len() <= 63
        && is_alnum_lower(*first)
        && is_alnum_lower(*last)
        && bytes.iter().all(|b| is_alnum_lower(*b) || *b == b'-')
}

/// `bedrock-runtime.{region}.amazonaws.com`, the region like `us-east-1` or
/// `us-gov-west-1`: two letters, one or two words, one digit.
fn is_bedrock_host(host: &str) -> bool {
    let Some(region) = host
        .strip_prefix(BEDROCK_PREFIX)
        .and_then(|rest| rest.strip_suffix(BEDROCK_SUFFIX))
    else {
        return false;
    };
    let parts: Vec<&str> = region.split('-').collect();
    if parts.len() != 3 && parts.len() != 4 {
        return false;
    }
    let letters = |part: &str, min: usize, max: usize| {
        part.len() >= min && part.len() <= max && part.bytes().all(|b| b.is_ascii_lowercase())
    };
    let last = parts[parts.len() - 1];
    letters(parts[0], 2, 2)
        && parts[1..parts.len() - 1]
            .iter()
            .all(|part| letters(*part, 1, 16))
        && last.len() == 1
        && last.bytes().all(|b| b.is_ascii_digit())
}

/// Whether the URL points at this computer.
pub(crate) fn is_loopback(url: &Url) -> bool {
    url.host_str()
        .is_some_and(|host| LOOPBACK_HOSTS.contains(&host))
}

/// https anywhere, plain http only when the address is this computer.
fn has_custom_scheme(url: &Url) -> bool {
    match url.scheme() {
        "https" => true,
        "http" => is_loopback(url),
        _ => false,
    }
}

fn has_credentials(url: &Url) -> bool {
    !url.username().is_empty() || url.password().is_some()
}

/// The URL of a text, when it is one and not longer than a URL may be.
pub(crate) fn parse_url(raw: &str) -> Option<Url> {
    if raw.len() > MAX_URL_BYTES {
        return None;
    }
    Url::parse(raw).ok()
}

/// Whether a request may go to this URL, and why. `approved_custom_origin`
/// is the origin the user allowed for the custom endpoint.
pub(crate) fn classify(url: &Url, approved_custom_origin: Option<&str>) -> Option<HostKind> {
    if has_credentials(url) {
        return None;
    }
    let host = url.host_str()?;
    if url.scheme() == "https"
        && url.port().is_none()
        && (PROVIDER_HOSTS.contains(&host) || is_azure_host(host) || is_bedrock_host(host))
    {
        return Some(HostKind::Provider);
    }
    let origin = url.origin().ascii_serialization();
    if LOCAL_ORIGINS.contains(&origin.as_str()) {
        return Some(HostKind::Local);
    }
    if approved_custom_origin.is_some_and(|approved| approved == origin) && has_custom_scheme(url) {
        return Some(HostKind::Custom);
    }
    None
}

/// The origin a custom endpoint's base URL stands for, when the address
/// meets the rules: https (plain http only for this computer), no user name
/// or password, nothing from `?` or `#` on.
pub(crate) fn custom_endpoint_origin(base_url: &str) -> Option<String> {
    let url = parse_url(base_url.trim())?;
    let has_text = |part: Option<&str>| part.is_some_and(|text| !text.is_empty());
    if has_credentials(&url)
        || !has_custom_scheme(&url)
        || !url.host_str().is_some_and(|host| !host.is_empty())
        || has_text(url.query())
        || has_text(url.fragment())
    {
        return None;
    }
    Some(url.origin().ascii_serialization())
}

#[cfg(test)]
#[path = "hosts_tests.rs"]
mod tests;

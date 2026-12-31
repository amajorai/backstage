//! The iroh endpoint. The two apps talk to each other directly whenever they
//! can. When they cannot, and only then, their packets go through one of our
//! own relays, which sees who talks to whom but nothing of what they say. No
//! lookup service and no server of n0 is ever set up.

use std::time::Duration;

use iroh::endpoint::{presets, IdleTimeout, PortmapperConfig, QuicTransportConfig};
#[cfg(test)]
use iroh::tls::CaTlsConfig;
use iroh::{Endpoint, RelayMode, RelayUrl, SecretKey};
use tokio::time::{sleep, timeout};

use super::limits::{IDLE_TIMEOUT, KEEP_ALIVE};
use super::wire::ALPN;

const ADDRESS_TIMEOUT: Duration = Duration::from_secs(5);
const ADDRESS_POLL: Duration = Duration::from_millis(50);
/// How long an invite waits for the host to have found its nearest relay.
const RELAY_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_RELAY_CHARS: usize = 200;

/// Which computers can reach the endpoint.
#[derive(Clone, Copy)]
pub enum Reach {
    Network,
    /// Tests: this computer only, so no firewall question and no router.
    #[cfg(test)]
    ThisComputer,
    /// Tests: no socket for direct packets at all, only a relay.
    #[cfg(test)]
    RelayOnly,
}

/// The address of a relay: https only, and nothing in it but the server.
pub fn relay_url(text: &str) -> Option<RelayUrl> {
    if text.len() > MAX_RELAY_CHARS {
        return None;
    }
    let url: RelayUrl = text.parse().ok()?;
    let plain = url.scheme() == "https"
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none();
    plain.then_some(url)
}

/// Opens the UDP socket. `host`: accepts guests and asks the router for an
/// open port, so guests outside the local network may get through too.
/// `relays`: the relays to fall back on; none means direct or not at all.
pub async fn bind(
    key: SecretKey,
    reach: Reach,
    host: bool,
    relays: &[RelayUrl],
) -> Result<Endpoint, String> {
    let idle = IdleTimeout::try_from(IDLE_TIMEOUT).map_err(|error| error.to_string())?;
    let transport = QuicTransportConfig::builder()
        .max_idle_timeout(Some(idle))
        .keep_alive_interval(KEEP_ALIVE)
        .max_concurrent_bidi_streams(1u32.into())
        .max_concurrent_uni_streams(0u32.into())
        .build();
    // Never `RelayMode::Default`: those are the servers of n0.
    let relay_mode = if relays.is_empty() {
        RelayMode::Disabled
    } else {
        RelayMode::custom(relays.iter().cloned())
    };
    let mut builder = Endpoint::builder(presets::Minimal)
        .secret_key(key)
        .relay_mode(relay_mode)
        .transport_config(transport);
    if host {
        builder = builder.alpns(vec![ALPN.to_vec()]);
    }
    match reach {
        Reach::Network if host => {}
        Reach::Network => builder = builder.portmapper_config(PortmapperConfig::Disabled),
        #[cfg(test)]
        Reach::ThisComputer => {
            builder = builder
                .portmapper_config(PortmapperConfig::Disabled)
                .clear_ip_transports()
                .bind_addr("127.0.0.1:0")
                .map_err(|error| error.to_string())?
                .ca_tls_config(CaTlsConfig::insecure_skip_verify());
        }
        #[cfg(test)]
        Reach::RelayOnly => {
            builder = builder
                .portmapper_config(PortmapperConfig::Disabled)
                .clear_ip_transports()
                .ca_tls_config(CaTlsConfig::insecure_skip_verify());
        }
    }
    builder
        .bind()
        .await
        .map_err(|error| format!("The connection could not be opened: {error}"))
}

/// Waits until the endpoint knows an address to put into a ticket.
pub async fn addressable(endpoint: &Endpoint) -> Result<(), String> {
    let known = async {
        while endpoint.addr().is_empty() {
            sleep(ADDRESS_POLL).await;
        }
    };
    timeout(ADDRESS_TIMEOUT, known)
        .await
        .map_err(|_| "This computer has no network connection.".to_string())
}

/// Host: the relay that guests find this app at, once it has one.
pub async fn home_relay(endpoint: &Endpoint) -> Option<RelayUrl> {
    let known = async {
        loop {
            if let Some(url) = endpoint.addr().relay_urls().next() {
                return url.clone();
            }
            sleep(ADDRESS_POLL).await;
        }
    };
    timeout(RELAY_TIMEOUT, known).await.ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_relay_is_an_https_server_and_nothing_else() {
        assert!(relay_url("https://relay-eu.example").is_some());
        assert!(relay_url("https://relay-eu.example:8443/").is_some());
        for text in [
            "",
            "relay-eu.example",
            "http://relay-eu.example",
            "wss://relay-eu.example",
            "https://user:word@relay-eu.example",
            "https://relay-eu.example/?a=b",
            "https://relay-eu.example/#a",
            format!("https://{}.example", "a".repeat(300)).as_str(),
        ] {
            assert!(relay_url(text).is_none(), "{text}");
        }
    }
}

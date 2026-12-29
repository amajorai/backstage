//! The iroh endpoint. No relay and no lookup service is ever set up: the two
//! apps talk to each other directly or not at all, and nobody else learns
//! that a session exists.

use std::time::Duration;

use iroh::endpoint::{presets, IdleTimeout, PortmapperConfig, QuicTransportConfig};
use iroh::{Endpoint, RelayMode, SecretKey};
use tokio::time::{sleep, timeout};

use super::limits::{IDLE_TIMEOUT, KEEP_ALIVE};
use super::wire::ALPN;

const ADDRESS_TIMEOUT: Duration = Duration::from_secs(5);
const ADDRESS_POLL: Duration = Duration::from_millis(50);

/// Which computers can reach the endpoint.
#[derive(Clone, Copy)]
pub enum Reach {
    Network,
    /// Tests: this computer only, so no firewall question and no router.
    #[cfg(test)]
    ThisComputer,
}

/// Opens the UDP socket. `host`: accepts guests and asks the router for an
/// open port, so guests outside the local network may get through too.
pub async fn bind(key: SecretKey, reach: Reach, host: bool) -> Result<Endpoint, String> {
    let idle = IdleTimeout::try_from(IDLE_TIMEOUT).map_err(|error| error.to_string())?;
    let transport = QuicTransportConfig::builder()
        .max_idle_timeout(Some(idle))
        .keep_alive_interval(KEEP_ALIVE)
        .max_concurrent_bidi_streams(1u32.into())
        .max_concurrent_uni_streams(0u32.into())
        .build();
    let mut builder = Endpoint::builder(presets::Minimal)
        .secret_key(key)
        .relay_mode(RelayMode::Disabled)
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
                .map_err(|error| error.to_string())?;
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
        while endpoint.addr().ip_addrs().next().is_none() {
            sleep(ADDRESS_POLL).await;
        }
    };
    timeout(ADDRESS_TIMEOUT, known)
        .await
        .map_err(|_| "This computer has no network connection.".to_string())
}

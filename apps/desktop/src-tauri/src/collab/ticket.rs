//! The invite link: `backstage://join/<ticket>`. The ticket is base64url of a
//! small JSON object: the host's public key, the addresses it can be reached
//! at, the invite's secret and the project it is for.
//!
//! Whoever has the link can join once, so it is as private as a password. It
//! also shows the host's IP addresses to the person it is sent to: without a
//! relay server there is no other way to find the host.

use std::net::{IpAddr, SocketAddr};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use iroh::{EndpointAddr, EndpointId};
use serde::{Deserialize, Serialize};

pub const LINK_PREFIX: &str = "backstage://join/";
pub const SECRET_BYTES: usize = 32;

const TICKET_VERSION: u32 = 1;
/// Longer text is not an invite link; it is refused before decoding.
const MAX_LINK_CHARS: usize = 4096;
const MAX_ADDRESSES: usize = 16;
const MAX_PROJECT_CHARS: usize = 200;

const NOT_A_LINK: &str = "This is not a Backstage invite link. Copy the whole link and try again.";
const NEWER_LINK: &str =
    "This invite was made with a newer version of Backstage. Update Backstage to join.";

pub type Secret = [u8; SECRET_BYTES];

#[derive(Clone, PartialEq, Eq)]
pub struct Ticket {
    pub host: EndpointId,
    pub addresses: Vec<SocketAddr>,
    pub secret: Secret,
    pub project: String,
}

/// The ticket as it is written. Fields are only ever added.
#[derive(Serialize, Deserialize)]
struct TicketFile {
    v: u32,
    host: String,
    addrs: Vec<SocketAddr>,
    secret: String,
    project: String,
}

/// Only the version, readable in every ticket.
#[derive(Deserialize)]
struct TicketVersion {
    v: u32,
}

/// Addresses that can be another computer (or this one, in tests).
fn can_be_a_host(address: &SocketAddr) -> bool {
    let ip = address.ip();
    let broadcast = matches!(ip, IpAddr::V4(v4) if v4.is_broadcast());
    address.port() != 0 && !ip.is_unspecified() && !ip.is_multicast() && !broadcast
}

pub fn encode_secret(secret: &Secret) -> String {
    URL_SAFE_NO_PAD.encode(secret)
}

pub fn decode_secret(text: &str) -> Option<Secret> {
    URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()
}

pub fn is_project_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= MAX_PROJECT_CHARS && !id.chars().any(char::is_control)
}

impl Ticket {
    /// The link to send. Loopback addresses are left out as long as there is
    /// any other, they never lead to another computer.
    pub fn link(&self) -> Result<String, String> {
        let mut addrs: Vec<SocketAddr> =
            self.addresses.iter().copied().filter(can_be_a_host).collect();
        if addrs.iter().any(|address| !address.ip().is_loopback()) {
            addrs.retain(|address| !address.ip().is_loopback());
        }
        addrs.truncate(MAX_ADDRESSES);
        let file = TicketFile {
            v: TICKET_VERSION,
            host: self.host.to_string(),
            addrs,
            secret: encode_secret(&self.secret),
            project: self.project.clone(),
        };
        let json = serde_json::to_vec(&file).map_err(|error| error.to_string())?;
        Ok(format!("{LINK_PREFIX}{}", URL_SAFE_NO_PAD.encode(json)))
    }

    /// Reads a pasted link (or the ticket alone). The error is a sentence for
    /// the user and never holds the link.
    pub fn parse(text: &str) -> Result<Self, String> {
        let text = text.trim();
        if text.len() > MAX_LINK_CHARS {
            return Err(NOT_A_LINK.into());
        }
        let ticket = text
            .strip_prefix(LINK_PREFIX)
            .unwrap_or(text)
            .trim_end_matches('/');
        let json = URL_SAFE_NO_PAD.decode(ticket).map_err(|_| NOT_A_LINK)?;
        let version: TicketVersion = serde_json::from_slice(&json).map_err(|_| NOT_A_LINK)?;
        if version.v > TICKET_VERSION {
            return Err(NEWER_LINK.into());
        }
        let file: TicketFile = serde_json::from_slice(&json).map_err(|_| NOT_A_LINK)?;
        let host: EndpointId = file.host.parse().map_err(|_| NOT_A_LINK)?;
        let secret = decode_secret(&file.secret).ok_or(NOT_A_LINK)?;
        if !is_project_id(&file.project)
            || file.addrs.is_empty()
            || file.addrs.len() > MAX_ADDRESSES
            || !file.addrs.iter().all(can_be_a_host)
        {
            return Err(NOT_A_LINK.into());
        }
        Ok(Self {
            host,
            addresses: file.addrs,
            secret,
            project: file.project,
        })
    }

    pub fn host_addr(&self) -> EndpointAddr {
        self.addresses
            .iter()
            .fold(EndpointAddr::new(self.host), |addr, ip| {
                addr.with_ip_addr(*ip)
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::SecretKey;

    fn ticket(addresses: &[&str]) -> Ticket {
        Ticket {
            host: SecretKey::generate().public(),
            addresses: addresses.iter().map(|a| a.parse().unwrap()).collect(),
            secret: [7; SECRET_BYTES],
            project: "rec-1".into(),
        }
    }

    fn link_of(json: &str) -> String {
        format!("{LINK_PREFIX}{}", URL_SAFE_NO_PAD.encode(json))
    }

    fn error_of(link: &str) -> String {
        match Ticket::parse(link) {
            Ok(_) => panic!("the link was accepted"),
            Err(message) => message,
        }
    }

    #[test]
    fn a_link_comes_back_as_it_was() {
        let ticket = ticket(&["192.168.1.20:4000", "[fd00::1]:4001"]);
        let link = ticket.link().unwrap();
        assert!(link.starts_with(LINK_PREFIX));
        assert!(Ticket::parse(&link).unwrap() == ticket);
        assert!(Ticket::parse(&format!("  {link}\n")).unwrap() == ticket);
        let bare = link.strip_prefix(LINK_PREFIX).unwrap();
        assert!(Ticket::parse(bare).unwrap() == ticket);
    }

    #[test]
    fn loopback_is_left_out_when_there_is_another_address() {
        let link = ticket(&["127.0.0.1:4000", "10.0.0.2:4000"]).link().unwrap();
        let parsed = Ticket::parse(&link).unwrap();
        let other: SocketAddr = "10.0.0.2:4000".parse().unwrap();
        assert_eq!(parsed.addresses, [other]);
        let link = ticket(&["127.0.0.1:4000"]).link().unwrap();
        assert_eq!(Ticket::parse(&link).unwrap().addresses.len(), 1);
    }

    #[test]
    fn text_that_is_no_invite_is_refused() {
        for text in [
            "",
            "hello",
            "https://example.com",
            LINK_PREFIX,
            link_of("{}").as_str(),
            link_of(r#"{"v":1}"#).as_str(),
            "a".repeat(MAX_LINK_CHARS + 1).as_str(),
        ] {
            assert_eq!(error_of(text), NOT_A_LINK);
        }
    }

    #[test]
    fn a_newer_ticket_asks_for_an_update() {
        assert_eq!(error_of(&link_of(r#"{"v":2,"other":true}"#)), NEWER_LINK);
    }

    #[test]
    fn addresses_that_are_no_computer_are_refused() {
        let host = SecretKey::generate().public();
        let secret = encode_secret(&[1; SECRET_BYTES]);
        for address in ["224.0.0.1:5", "0.0.0.0:5", "255.255.255.255:5", "10.0.0.1:0"] {
            let json = format!(
                r#"{{"v":1,"host":"{host}","addrs":["{address}"],"secret":"{secret}","project":"p"}}"#
            );
            assert_eq!(error_of(&link_of(&json)), NOT_A_LINK);
        }
    }
}

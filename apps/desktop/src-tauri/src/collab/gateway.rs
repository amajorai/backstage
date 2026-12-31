//! The gateway of Backstage Together: says who has a seat, and lets the apps
//! of a session use our relay. It never hears of a recording or of an
//! invite's secret.
//!
//! The window cannot reach this address itself (`csp_tests`), so the page
//! asks through `collab_seat`. A guest registers for the relay here too, with
//! the pass from the invite. Nothing is asked unless the page starts or joins
//! a session.

use std::sync::Arc;
use std::time::Duration;

use iroh::{EndpointId, RelayUrl};
use serde::{Deserialize, Serialize};
use tokio::time::sleep;

use super::net::relay_url;
use super::seat::MAX_TOKEN_CHARS;

const ADDRESS: &str = "https://backstage.amajor.ai/api/together";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
/// A guest waits less: the direct way may work without the relay.
const GUEST_TIMEOUT: Duration = Duration::from_secs(5);
const REGISTER_RETRY: Duration = Duration::from_secs(60);
const MAX_RELAYS: usize = 8;

/// Why the gateway said no.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all(serialize = "camelCase", deserialize = "snake_case"))]
pub enum Refusal {
    /// The licence is not one of a Team plan.
    NoTeamPlan,
    /// This computer has no seat in the plan (any more).
    SeatRemoved,
    PlanEnded,
    /// Guest: the pass in the invite is over.
    PassEnded,
    /// Guest: the relay has no place left for this session.
    SessionFull,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GatewayError {
    Refused(Refusal),
    /// No connection, or an answer that says nothing about the seat.
    Unreachable,
}

/// The licence of this computer, as the licence store of the page has it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Licence {
    pub license_key: String,
    pub activation_id: String,
}

#[derive(Deserialize)]
struct Relay {
    url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SeatReply {
    seat: String,
    expires_at: String,
    #[serde(default)]
    relays: Vec<Relay>,
}

#[derive(Deserialize)]
struct GuestReply {
    #[serde(default)]
    relays: Vec<Relay>,
}

#[derive(Deserialize)]
struct RefusedReply {
    reason: Refusal,
}

#[derive(Debug)]
pub struct Grant {
    pub seat: String,
    /// ISO 8601, for the page.
    pub expires_at: String,
    pub relays: Vec<RelayUrl>,
}

/// The relays this app may use; anything that is not https is left out.
fn relays_of(list: &[Relay]) -> Vec<RelayUrl> {
    list.iter()
        .filter_map(|relay| relay_url(&relay.url))
        .take(MAX_RELAYS)
        .collect()
}

#[derive(Clone)]
pub struct Gateway {
    address: Arc<str>,
}

impl Default for Gateway {
    fn default() -> Self {
        Self::at(ADDRESS)
    }
}

impl Gateway {
    pub fn at(address: &str) -> Self {
        Self {
            address: address.into(),
        }
    }

    async fn ask<T: for<'de> Deserialize<'de>>(
        &self,
        route: &str,
        body: &serde_json::Value,
        limit: Duration,
    ) -> Result<T, GatewayError> {
        let unreachable = |_| GatewayError::Unreachable;
        // Asked a few times a day, so no client is kept for it.
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .https_only(!cfg!(test))
            .referer(false)
            .timeout(limit)
            .min_tls_version(reqwest::tls::Version::TLS_1_2)
            .user_agent(concat!("Backstage/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(unreachable)?;
        let response = client
            .post(format!("{}/{route}", self.address))
            .json(body)
            .send()
            .await
            .map_err(unreachable)?;
        if response.status().is_success() {
            return response.json().await.map_err(unreachable);
        }
        if response.status() == reqwest::StatusCode::FORBIDDEN {
            // A 403 without a reason is some firewall, not the gateway.
            let refused: RefusedReply = response.json().await.map_err(unreachable)?;
            return Err(GatewayError::Refused(refused.reason));
        }
        Err(GatewayError::Unreachable)
    }

    /// Asks for a seat for the app with the key `endpoint`.
    pub async fn seat(
        &self,
        licence: &Licence,
        endpoint: EndpointId,
    ) -> Result<Grant, GatewayError> {
        let body = serde_json::json!({
            "licenseKey": licence.license_key,
            "activationId": licence.activation_id,
            "endpointId": endpoint.to_string(),
        });
        let reply: SeatReply = self.ask("seat", &body, REQUEST_TIMEOUT).await?;
        if reply.seat.len() > MAX_TOKEN_CHARS {
            return Err(GatewayError::Unreachable);
        }
        Ok(Grant {
            relays: relays_of(&reply.relays),
            seat: reply.seat,
            expires_at: reply.expires_at,
        })
    }

    /// Guest: asks that our relays let this app in, with the host's pass.
    pub async fn guest(
        &self,
        pass: &str,
        endpoint: EndpointId,
    ) -> Result<Vec<RelayUrl>, GatewayError> {
        let body = serde_json::json!({
            "pass": pass,
            "endpointId": endpoint.to_string(),
        });
        let reply: GuestReply = self.ask("guest", &body, GUEST_TIMEOUT).await?;
        Ok(relays_of(&reply.relays))
    }

    /// Guest: the same with a newer pass while the session runs. Tries until
    /// the gateway has answered.
    pub async fn register(self, pass: String, endpoint: EndpointId) {
        while self.guest(&pass, endpoint).await == Err(GatewayError::Unreachable) {
            sleep(REGISTER_RETRY).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;
    use axum::routing::post;
    use axum::{Json, Router};
    use iroh::SecretKey;
    use serde_json::{json, Value};

    async fn answering(status: u16, answer: Value) -> Gateway {
        let status = StatusCode::from_u16(status).unwrap();
        let reply = move |Json(_): Json<Value>| async move { (status, Json(answer)) };
        let router = Router::new()
            .route("/seat", post(reply.clone()))
            .route("/guest", post(reply));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, router).await });
        Gateway::at(&address)
    }

    async fn seat_from(gateway: &Gateway) -> Result<Grant, GatewayError> {
        let licence = Licence {
            license_key: "key".into(),
            activation_id: "activation".into(),
        };
        gateway.seat(&licence, SecretKey::generate().public()).await
    }

    #[tokio::test]
    async fn a_seat_comes_with_the_relays_that_are_https() {
        let gateway = answering(
            200,
            json!({
                "seat": "a.b", "plan": "team", "seats": 3,
                "expiresAt": "2027-01-01T00:00:00.000Z",
                "relays": [
                    {"region": "eu", "url": "https://relay-eu.example"},
                    {"region": "us", "url": "http://relay-us.example"},
                ],
            }),
        )
        .await;
        let grant = seat_from(&gateway).await.unwrap();
        assert_eq!(grant.seat, "a.b");
        assert_eq!(grant.expires_at, "2027-01-01T00:00:00.000Z");
        assert_eq!(
            grant.relays,
            [relay_url("https://relay-eu.example").unwrap()]
        );
    }

    #[tokio::test]
    async fn only_a_reason_of_the_gateway_is_a_refusal() {
        for (reason, refusal) in [
            ("no_team_plan", Refusal::NoTeamPlan),
            ("seat_removed", Refusal::SeatRemoved),
            ("plan_ended", Refusal::PlanEnded),
        ] {
            let gateway = answering(403, json!({"error": "No", "reason": reason})).await;
            assert_eq!(
                seat_from(&gateway).await.unwrap_err(),
                GatewayError::Refused(refusal)
            );
        }
        for (status, answer) in [
            (403, json!({"error": "Blocked"})),
            (429, json!({"error": "Slow down"})),
            (502, json!({"error": "Polar"})),
            (503, json!({"error": "Off"})),
            (200, json!({"hello": true})),
        ] {
            let gateway = answering(status, answer).await;
            assert_eq!(
                seat_from(&gateway).await.unwrap_err(),
                GatewayError::Unreachable
            );
        }
    }

    #[tokio::test]
    async fn a_guest_hears_why_the_relay_does_not_take_them() {
        let guest = SecretKey::generate().public();
        for (reason, refusal) in [
            ("pass_ended", Refusal::PassEnded),
            ("session_full", Refusal::SessionFull),
        ] {
            let gateway = answering(403, json!({"error": "No", "reason": reason})).await;
            assert_eq!(
                gateway.guest("pass", guest).await,
                Err(GatewayError::Refused(refusal))
            );
        }
        let nobody = Gateway::at("http://127.0.0.1:1");
        assert_eq!(
            nobody.guest("pass", guest).await,
            Err(GatewayError::Unreachable)
        );
    }
}

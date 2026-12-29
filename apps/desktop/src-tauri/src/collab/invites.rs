//! The invites of a session. Each one has its own secret and its own rights,
//! and belongs to the first app that uses it: a link that is passed on, or
//! read by somebody else later, does not open the session a second time.

use iroh::EndpointId;
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use subtle::ConstantTimeEq;

use super::limits::MAX_INVITES;
use super::ticket::{Secret, SECRET_BYTES};

/// What a guest may do. The same words as `PeerAccess` in
/// `src/collab/transport.ts`, which also knows commenters; there are no
/// comments yet, so no invite gives that.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Access {
    Editor,
    Viewer,
}

struct Invite {
    id: String,
    secret: Secret,
    access: Access,
    used_by: Option<EndpointId>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum InviteError {
    Unknown,
    UsedByOther,
}

#[derive(Default)]
pub struct Invites {
    list: Vec<Invite>,
}

fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    OsRng.fill_bytes(&mut bytes);
    bytes
}

impl Invites {
    /// Makes an invite and returns its id and secret. `None` when the session
    /// has as many invites as it may have.
    pub fn create(&mut self, access: Access) -> Option<(String, Secret)> {
        if self.list.len() >= MAX_INVITES {
            return None;
        }
        let secret = random::<SECRET_BYTES>();
        let id = random::<8>().map(|byte| format!("{byte:02x}")).concat();
        self.list.push(Invite {
            id: id.clone(),
            secret,
            access,
            used_by: None,
        });
        Some((id, secret))
    }

    /// Takes the invite back. False when it was not there.
    pub fn revoke(&mut self, id: &str) -> bool {
        let before = self.list.len();
        self.list.retain(|invite| invite.id != id);
        self.list.len() != before
    }

    /// The invite with this secret, now bound to `peer`. Every secret is
    /// compared in full and in constant time.
    pub fn redeem(
        &mut self,
        secret: &Secret,
        peer: EndpointId,
    ) -> Result<(String, Access), InviteError> {
        let mut found = None;
        for (index, invite) in self.list.iter().enumerate() {
            if bool::from(invite.secret.as_slice().ct_eq(secret.as_slice())) {
                found = Some(index);
            }
        }
        let invite = found
            .and_then(|index| self.list.get_mut(index))
            .ok_or(InviteError::Unknown)?;
        if invite.used_by.is_some_and(|used_by| used_by != peer) {
            return Err(InviteError::UsedByOther);
        }
        invite.used_by = Some(peer);
        Ok((invite.id.clone(), invite.access))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::SecretKey;

    fn peer() -> EndpointId {
        SecretKey::generate().public()
    }

    #[test]
    fn an_invite_belongs_to_the_first_app_that_uses_it() {
        let mut invites = Invites::default();
        let (id, secret) = invites.create(Access::Viewer).unwrap();
        let first = peer();
        let ok = Ok((id, Access::Viewer));
        assert_eq!(invites.redeem(&secret, first), ok);
        assert_eq!(
            invites.redeem(&secret, peer()),
            Err(InviteError::UsedByOther)
        );
        // The same app may come back with it.
        assert_eq!(invites.redeem(&secret, first), ok);
    }

    #[test]
    fn an_unknown_or_revoked_secret_opens_nothing() {
        let mut invites = Invites::default();
        let (id, secret) = invites.create(Access::Editor).unwrap();
        assert_eq!(
            invites.redeem(&[0; SECRET_BYTES], peer()),
            Err(InviteError::Unknown)
        );
        assert!(invites.revoke(&id));
        assert!(!invites.revoke(&id));
        assert_eq!(invites.redeem(&secret, peer()), Err(InviteError::Unknown));
    }

    #[test]
    fn the_number_of_invites_is_limited() {
        let mut invites = Invites::default();
        for _ in 0..MAX_INVITES {
            assert!(invites.create(Access::Editor).is_some());
        }
        assert!(invites.create(Access::Editor).is_none());
    }
}

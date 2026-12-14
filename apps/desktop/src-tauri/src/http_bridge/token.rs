//! The bridge's tokens: how one is made and checked (both from `http_auth`),
//! where the per-install token is kept, and the digest compare that
//! authentication uses.

use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

pub(super) const TOKEN_STORAGE_KEY: &str = "mcp_bridge_token";
/// Length of 32 bytes in unpadded base64url (what `http_auth::valid_token`
/// accepts).
#[cfg(test)]
pub(super) const TOKEN_CHARS: usize = 43;

/// 32 random bytes from the OS, unpadded base64url. One generator and one
/// format check for the whole bridge: the ones from `http_auth` (#24).
pub(super) fn generate_token() -> String {
    crate::http_auth::new_token()
}

pub(super) fn is_well_formed_token(token: &str) -> bool {
    crate::http_auth::valid_token(token)
}

/// Returns the token and whether it is safely on disk.
pub(super) fn load_or_create_token() -> (String, bool) {
    let Some(storage) = crate::secure_storage::get_secure_storage() else {
        return (generate_token(), false);
    };
    if let Ok(Some(existing)) = storage.retrieve(TOKEN_STORAGE_KEY) {
        if is_well_formed_token(&existing) {
            return (existing, true);
        }
    }
    let fresh = generate_token();
    let persisted = storage.store(TOKEN_STORAGE_KEY, &fresh).is_ok();
    (fresh, persisted)
}

pub(super) fn sha256(bytes: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

/// Constant-time compare from `subtle`, the same primitive `http_auth` uses.
pub(super) fn constant_time_eq(a: &[u8; 32], b: &[u8; 32]) -> bool {
    bool::from(a.ct_eq(b))
}

//! The sign-in and the user's OAuth client in secure storage.
//!
//! The entry names are the ones earlier versions used, so a channel signed
//! in before this version stays signed in. Only this module reads or writes
//! them on the Rust side.

use crate::secure_storage::{get_secure_storage, SecureStorageManager};

use super::Failure;

const ACCESS_TOKEN: &str = "yt_oauth_access_token";
const REFRESH_TOKEN: &str = "yt_oauth_refresh_token";
const EXPIRES_AT: &str = "yt_oauth_expires_at";
const CHANNEL_ID: &str = "yt_oauth_channel_id";
const CHANNEL_NAME: &str = "yt_oauth_channel_name";
const CHANNEL_THUMBNAIL: &str = "yt_oauth_channel_thumbnail";
const CLIENT_ID: &str = "yt_oauth_client_id";
const CLIENT_SECRET: &str = "yt_oauth_client_secret";

/// Everything a sign-in stores, removed together on sign out. The OAuth
/// client is the user's own setting and stays.
const SESSION_ENTRIES: [&str; 6] = [
    ACCESS_TOKEN,
    REFRESH_TOKEN,
    EXPIRES_AT,
    CHANNEL_ID,
    CHANNEL_NAME,
    CHANNEL_THUMBNAIL,
];

/// The user's OAuth client from Google Cloud.
pub(super) struct Client {
    pub id: String,
    pub secret: String,
}

/// The signed-in channel's public details.
pub(super) struct Channel {
    pub id: String,
    pub title: String,
    pub thumbnail: String,
}

fn storage() -> Result<&'static SecureStorageManager, Failure> {
    get_secure_storage().ok_or(Failure::StoreFailed)
}

/// An entry's value; an empty value counts as none.
fn read(name: &str) -> Result<Option<String>, Failure> {
    let value = storage()?.retrieve(name).map_err(|_| Failure::StoreFailed)?;
    Ok(value.filter(|v| !v.is_empty()))
}

fn write(name: &str, value: &str) -> Result<(), Failure> {
    storage()?.store(name, value).map_err(|_| Failure::StoreFailed)
}

fn remove(name: &str) -> Result<(), Failure> {
    storage()?.remove(name).map(|_| ()).map_err(|_| Failure::StoreFailed)
}

/// The saved OAuth client, when both halves are there.
pub(super) fn client() -> Result<Option<Client>, Failure> {
    Ok(match (read(CLIENT_ID)?, read(CLIENT_SECRET)?) {
        (Some(id), Some(secret)) => Some(Client { id, secret }),
        _ => None,
    })
}

/// The saved client id alone, which Settings shows. Never the secret.
pub(super) fn client_id() -> Result<Option<String>, Failure> {
    read(CLIENT_ID)
}

pub(super) fn save_client(client: &Client) -> Result<(), Failure> {
    write(CLIENT_ID, &client.id)?;
    if let Err(failure) = write(CLIENT_SECRET, &client.secret) {
        // Half a client is no client.
        let _ = remove(CLIENT_ID);
        return Err(failure);
    }
    Ok(())
}

pub(super) fn forget_client() -> Result<(), Failure> {
    let id = remove(CLIENT_ID);
    let secret = remove(CLIENT_SECRET);
    id.and(secret)
}

/// The signed-in channel, when there is a sign-in to go with it.
pub(super) fn channel() -> Result<Option<Channel>, Failure> {
    if read(REFRESH_TOKEN)?.is_none() {
        return Ok(None);
    }
    Ok(read(CHANNEL_ID)?.map(|id| Channel {
        id,
        title: read(CHANNEL_NAME).ok().flatten().unwrap_or_default(),
        thumbnail: read(CHANNEL_THUMBNAIL).ok().flatten().unwrap_or_default(),
    }))
}

pub(super) fn refresh_token() -> Result<Option<String>, Failure> {
    read(REFRESH_TOKEN)
}

/// The stored access token and when it runs out (Unix seconds; 0 when
/// unknown, which counts as run out).
pub(super) fn access_token() -> Result<Option<(String, i64)>, Failure> {
    let expires_at = read(EXPIRES_AT)?.and_then(|v| v.trim().parse::<i64>().ok()).unwrap_or(0);
    Ok(read(ACCESS_TOKEN)?.map(|token| (token, expires_at)))
}

pub(super) fn save_access_token(token: &str, expires_at: i64) -> Result<(), Failure> {
    write(ACCESS_TOKEN, token)?;
    write(EXPIRES_AT, &expires_at.to_string())
}

pub(super) fn save_refresh_token(token: &str) -> Result<(), Failure> {
    write(REFRESH_TOKEN, token)
}

/// Stores a whole new sign-in. On a partial failure nothing of it is kept.
pub(super) fn save_session(
    access_token: &str,
    refresh_token: &str,
    expires_at: i64,
    channel: &Channel,
) -> Result<(), Failure> {
    let saved = (|| -> Result<(), Failure> {
        write(ACCESS_TOKEN, access_token)?;
        write(EXPIRES_AT, &expires_at.to_string())?;
        write(CHANNEL_ID, &channel.id)?;
        write(CHANNEL_NAME, &channel.title)?;
        write(CHANNEL_THUMBNAIL, &channel.thumbnail)?;
        // Last: a refresh token is what makes the sign-in count.
        write(REFRESH_TOKEN, refresh_token)
    })();
    if saved.is_err() {
        let _ = clear_session();
    }
    saved
}

/// Removes the sign-in. Tries every entry even when one fails.
pub(super) fn clear_session() -> Result<(), Failure> {
    SESSION_ENTRIES
        .iter()
        .map(|name| remove(name))
        .fold(Ok(()), |all, one| all.and(one))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entry_names_are_valid_and_distinct() {
        let mut all = SESSION_ENTRIES.to_vec();
        all.extend([CLIENT_ID, CLIENT_SECRET]);
        for name in &all {
            assert!(crate::secure_entry::is_valid_name(name), "{name}");
        }
        all.sort_unstable();
        all.dedup();
        assert_eq!(all.len(), 8);
        assert!(!SESSION_ENTRIES.contains(&CLIENT_SECRET));
    }
}

//! What goes over the one stream between a guest and the host: frames of a
//! four byte length and that many bytes. First the handshake (`Hello` from
//! the guest, `Welcome` from the host, both JSON), then the messages of
//! `src/collab/protocol.ts`, which this side never looks into. A length of
//! zero is a goodbye: a close code follows and nothing after it.

use iroh::endpoint::{Connection, ConnectionError, ReadExactError, RecvStream, SendStream};
use serde::{Deserialize, Serialize};

use super::invites::Access;

/// The protocol both apps must speak.
pub const ALPN: &[u8] = b"backstage/collab/1";
pub const WIRE_VERSION: u32 = 1;

/// Read in pieces of this size, so a peer that announces a large message and
/// never sends it does not make this app reserve the memory for it.
const READ_PIECE: usize = 64 * 1024;

/// Why a connection was closed, as the other side is told.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum CloseCode {
    /// Everything was read after a goodbye.
    Done = 1,
    /// The guest left.
    Left = 2,
    /// The host ended the session.
    HostClosed = 3,
    /// The host took the invite back.
    Removed = 4,
    /// No such invite in this session.
    NotInvited = 5,
    /// Another app used the invite first.
    InviteUsed = 6,
    /// The two apps speak different versions.
    WrongVersion = 7,
    /// The session has as many guests as it may have.
    Full = 8,
    /// The same app connected again; this is its old connection.
    Replaced = 9,
    /// The peer read too slowly or broke the protocol.
    Dropped = 10,
}

impl CloseCode {
    const ALL: [Self; 10] = [
        Self::Done,
        Self::Left,
        Self::HostClosed,
        Self::Removed,
        Self::NotInvited,
        Self::InviteUsed,
        Self::WrongVersion,
        Self::Full,
        Self::Replaced,
        Self::Dropped,
    ];

    pub fn from_number(number: u64) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|code| u64::from(*code as u32) == number)
    }

    pub fn close(self, connection: &Connection) {
        connection.close((self as u32).into(), b"");
    }
}

/// The guest's first message.
#[derive(Serialize, Deserialize)]
pub struct Hello {
    pub v: u32,
    pub project: String,
    pub secret: String,
    /// The guest's seat (`seat`), when it has one. Only editors need it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seat: Option<String>,
}

/// The host's answer to a valid invite. Any other answer is a close code.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Welcome {
    pub v: u32,
    pub access: Access,
    /// The invite allows editing, but the guest showed no valid seat and may
    /// only watch.
    #[serde(default)]
    pub seat_needed: bool,
    /// The host's pass for the relay as it is now. The one in the invite ends
    /// after a day, and a session may run longer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pass: Option<String>,
}

pub enum Frame {
    Message(Vec<u8>),
    Goodbye(Option<CloseCode>),
}

#[derive(Debug)]
pub enum WireError {
    /// The stream or the connection ended.
    Gone,
    /// The peer announced a message larger than allowed.
    TooLarge,
}

impl From<ReadExactError> for WireError {
    fn from(_: ReadExactError) -> Self {
        Self::Gone
    }
}

pub async fn write_frame(send: &mut SendStream, bytes: &[u8]) -> Result<(), WireError> {
    let length = u32::try_from(bytes.len()).map_err(|_| WireError::TooLarge)?;
    send.write_all(&length.to_be_bytes())
        .await
        .map_err(|_| WireError::Gone)?;
    send.write_all(bytes).await.map_err(|_| WireError::Gone)
}

/// The last frame of a stream.
pub async fn write_goodbye(send: &mut SendStream, code: CloseCode) -> Result<(), WireError> {
    let mut bytes = [0; 8];
    bytes[4..].copy_from_slice(&(code as u32).to_be_bytes());
    send.write_all(&bytes).await.map_err(|_| WireError::Gone)?;
    send.finish().map_err(|_| WireError::Gone)
}

pub async fn read_frame(recv: &mut RecvStream, max: usize) -> Result<Frame, WireError> {
    let mut number = [0; 4];
    recv.read_exact(&mut number).await?;
    let length = u32::from_be_bytes(number) as usize;
    if length == 0 {
        recv.read_exact(&mut number).await?;
        let code = CloseCode::from_number(u64::from(u32::from_be_bytes(number)));
        return Ok(Frame::Goodbye(code));
    }
    if length > max {
        return Err(WireError::TooLarge);
    }
    let mut bytes = Vec::new();
    while bytes.len() < length {
        let start = bytes.len();
        bytes.resize(length.min(start + READ_PIECE), 0);
        recv.read_exact(&mut bytes[start..]).await?;
    }
    Ok(Frame::Message(bytes))
}

/// The code the other side closed with, once the connection is closed.
pub fn remote_close_code(connection: &Connection) -> Option<CloseCode> {
    match connection.close_reason()? {
        ConnectionError::ApplicationClosed(close) => {
            CloseCode::from_number(u64::from(close.error_code))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_handshake_without_the_newer_fields_is_understood() {
        let hello: Hello = serde_json::from_str(r#"{"v":1,"project":"p","secret":"s"}"#).unwrap();
        assert!(hello.seat.is_none());
        let welcome: Welcome = serde_json::from_str(r#"{"v":1,"access":"editor"}"#).unwrap();
        assert!(!welcome.seat_needed && welcome.pass.is_none());
        let welcome = Welcome {
            v: 1,
            access: Access::Viewer,
            seat_needed: true,
            pass: None,
        };
        assert_eq!(
            serde_json::to_string(&welcome).unwrap(),
            r#"{"v":1,"access":"viewer","seatNeeded":true}"#
        );
    }

    #[test]
    fn close_codes_come_back_from_their_number() {
        for code in CloseCode::ALL {
            assert_eq!(CloseCode::from_number(u64::from(code as u32)), Some(code));
        }
        assert_eq!(CloseCode::from_number(0), None);
        assert_eq!(CloseCode::from_number(u64::MAX), None);
    }
}

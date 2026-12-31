//! Which messages change the project. Everything else in a message is the
//! page's business (`src/collab/protocol.ts`), but a guest who may only watch
//! must not get a change past the host's app, whatever its own app sends.

use serde::Deserialize;

const MAGIC: &[u8] = b"BKCL";
/// Magic, protocol version (2 bytes), length of the header (4 bytes).
const PREFIX_BYTES: usize = 10;
/// The same limit as `MAX_HEADER_BYTES` in `src/collab/limits.ts`.
const MAX_HEADER_BYTES: usize = 16 * 1024;
/// What a watching guest sends. `update` and `snapshot` carry changes, and a
/// type that this list does not know could.
const HARMLESS: [&str; 5] = ["hello", "reject", "snapshot-request", "presence", "bye"];

#[derive(Deserialize)]
struct Header {
    #[serde(rename = "type")]
    kind: String,
}

/// Whether a message changes nothing. A damaged one does not count as such.
pub fn is_harmless(frame: &[u8]) -> bool {
    let Some(rest) = frame.strip_prefix(MAGIC) else {
        return false;
    };
    let Some(length) = rest.get(2..6).and_then(|bytes| bytes.try_into().ok()) else {
        return false;
    };
    let length = u32::from_be_bytes(length) as usize;
    if length > MAX_HEADER_BYTES {
        return false;
    }
    frame
        .get(PREFIX_BYTES..PREFIX_BYTES + length)
        .and_then(|header| serde_json::from_slice::<Header>(header).ok())
        .is_some_and(|header| HARMLESS.contains(&header.kind.as_str()))
}

#[cfg(test)]
pub fn frame_of(header: &str) -> Vec<u8> {
    let mut frame = MAGIC.to_vec();
    frame.extend(1u16.to_be_bytes());
    frame.extend((header.len() as u32).to_be_bytes());
    frame.extend(header.as_bytes());
    frame.extend(b"payload");
    frame
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_watching_guest_may_greet_point_and_ask() {
        for kind in HARMLESS {
            let header = format!(r#"{{"peerId":"a","type":"{kind}","seq":1}}"#);
            assert!(is_harmless(&frame_of(&header)), "{kind}");
        }
    }

    #[test]
    fn changes_and_everything_unclear_are_stopped() {
        for header in [
            r#"{"type":"update","origin":"a"}"#,
            r#"{"type":"snapshot"}"#,
            r#"{"type":"\u0075pdate"}"#,
            // The page would read the last one.
            r#"{"type":"bye","type":"update"}"#,
            r#"{"type":"something new"}"#,
            r#"{"kind":"bye"}"#,
            "[]",
            "",
        ] {
            assert!(!is_harmless(&frame_of(header)), "{header}");
        }
        let good = frame_of(r#"{"type":"bye"}"#);
        assert!(!is_harmless(&good[..12]));
        assert!(!is_harmless(&good[1..]));
        assert!(!is_harmless(b"BKCL"));
        let mut long = good.clone();
        long[6..10].copy_from_slice(&u32::MAX.to_be_bytes());
        assert!(!is_harmless(&long));
    }
}

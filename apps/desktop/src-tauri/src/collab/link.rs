//! One connection between two apps after the handshake, the same on both
//! sides: messages out of the queue, messages in to the page, until one side
//! says goodbye or the connection is lost.

use std::sync::atomic::Ordering;

use iroh::endpoint::{Connection, RecvStream, SendStream};
use tokio::time::{sleep, Instant};

use super::changes;
use super::hub::{Hub, Link, Outgoing};
use super::limits::{ReadBudget, MAX_FRAME_BYTES};
use super::wire::{
    read_frame, remote_close_code, write_frame, write_goodbye, CloseCode, Frame, WireError,
};

/// Runs until the connection is over. Returns the code the other side ended
/// it with, or `None` when it was lost or this side ended it.
pub async fn run(
    hub: &Hub,
    link: Link,
    connection: &Connection,
    mut send: SendStream,
    mut recv: RecvStream,
    first: Option<Vec<u8>>,
) -> Option<CloseCode> {
    let Link {
        peer,
        generation,
        may_change,
        mut outgoing,
        queued,
    } = link;

    let writer = async {
        if let Some(bytes) = first {
            write_frame(&mut send, &bytes).await?;
        }
        while let Some(next) = outgoing.recv().await {
            match next {
                Outgoing::Message(bytes) => {
                    write_frame(&mut send, &bytes).await?;
                    queued.fetch_sub(bytes.len(), Ordering::Relaxed);
                }
                Outgoing::Goodbye(code) => {
                    write_goodbye(&mut send, code).await?;
                    break;
                }
            }
        }
        // The other side closes once it has read everything.
        connection.closed().await;
        Ok::<(), WireError>(())
    };

    let reader = async {
        let mut budget = ReadBudget::new(Instant::now());
        loop {
            match read_frame(&mut recv, MAX_FRAME_BYTES).await? {
                Frame::Message(bytes) => {
                    let pause = budget.spend(bytes.len(), Instant::now());
                    if may_change || changes::is_harmless(&bytes) {
                        hub.deliver(peer, generation, bytes);
                    }
                    if !pause.is_zero() {
                        sleep(pause).await;
                    }
                }
                Frame::Goodbye(code) => return Ok::<Option<CloseCode>, WireError>(code),
            }
        }
    };

    let goodbye = tokio::select! {
        read = reader => match read {
            Ok(code) => {
                CloseCode::Done.close(connection);
                code
            }
            Err(_) => None,
        },
        _ = writer => None,
    };
    let code = goodbye.or_else(|| remote_close_code(connection));
    // Does nothing when the connection is closed already.
    CloseCode::Dropped.close(connection);
    hub.remove(peer, generation);
    code
}

//! Hugging Face files handed to the window piece by piece, kept nowhere.
//! The Uhm SDK downloads its model itself and keeps it in memory only
//! (`desert-ant.ts`); its requests to Hugging Face come here through a
//! `fetch` that the page scopes to Hugging Face URLs, so the window itself
//! needs no Hugging Face host in its CSP.
//!
//! `open` sends the request and keeps the answer; `read` hands out the next
//! piece. A stream nobody reads for `STREAM_IDLE` is dropped at the next
//! open, and at most `MAX_STREAMS` are open.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::Url;
use serde::Serialize;

use super::error::HfError;
use super::jobs::{Job, Jobs};
use super::net;

/// Largest body one stream may hand out.
pub(crate) const MAX_STREAM_BYTES: u64 = 512 * 1024 * 1024;
pub(crate) const MAX_STREAMS: usize = 4;
const STREAM_IDLE: Duration = Duration::from_secs(120);

/// Last byte of a piece: more follows, or the body is over.
pub(crate) const MORE_FOLLOWS: u8 = 0;
pub(crate) const END_OF_BODY: u8 = 1;

/// What the window needs to build its `Response`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamHead {
    pub status: u16,
    pub content_length: Option<u64>,
    pub content_type: Option<String>,
}

struct Body {
    response: reqwest::Response,
    received: u64,
}

struct OpenStream {
    body: tokio::sync::Mutex<Option<Body>>,
    touched: Mutex<Instant>,
    job: Job,
}

impl OpenStream {
    fn touch(&self) {
        if let Ok(mut touched) = self.touched.lock() {
            *touched = Instant::now();
        }
    }

    fn is_idle(&self) -> bool {
        self.touched
            .lock()
            .map(|touched| touched.elapsed() >= STREAM_IDLE)
            .unwrap_or(true)
    }
}

#[derive(Default)]
pub(crate) struct Streams(Mutex<HashMap<String, Arc<OpenStream>>>);

impl Streams {
    fn get(&self, id: &str) -> Option<Arc<OpenStream>> {
        self.0.lock().ok()?.get(id).cloned()
    }

    pub(crate) fn remove(&self, id: &str) {
        if let Ok(mut open) = self.0.lock() {
            open.remove(id);
        }
    }

    /// Drops idle streams, then makes room for one more or refuses.
    fn admit(&self) -> Result<(), HfError> {
        let mut open = self.0.lock().map_err(|_| HfError::Busy)?;
        open.retain(|_, stream| !stream.is_idle());
        if open.len() >= MAX_STREAMS {
            return Err(HfError::Busy);
        }
        Ok(())
    }

    fn insert(&self, id: &str, stream: OpenStream) -> Result<(), HfError> {
        let mut open = self.0.lock().map_err(|_| HfError::Busy)?;
        open.insert(id.to_string(), Arc::new(stream));
        Ok(())
    }

    /// Sends the request for `url` and keeps its body under `id`. An answer
    /// that is not a success is returned with no body kept.
    pub(crate) async fn open(&self, jobs: &Jobs, id: &str, url: Url) -> Result<StreamHead, HfError> {
        self.admit()?;
        let job = jobs.start(id, None)?;
        let response = net::send_any(net::get(url, None)?, &job).await?;
        if !response.status().is_success() {
            return Ok(StreamHead {
                status: response.status().as_u16(),
                content_length: None,
                content_type: None,
            });
        }
        let content_length = response.content_length();
        if content_length.is_some_and(|bytes| bytes > MAX_STREAM_BYTES) {
            return Err(HfError::TooLarge);
        }
        let head = StreamHead {
            status: response.status().as_u16(),
            content_length,
            content_type: response
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|value| value.to_str().ok())
                .map(str::to_string),
        };
        self.insert(
            id,
            OpenStream {
                body: tokio::sync::Mutex::new(Some(Body {
                    response,
                    received: 0,
                })),
                touched: Mutex::new(Instant::now()),
                job,
            },
        )?;
        Ok(head)
    }

    /// The next piece of the body under `id`. Its last byte is
    /// `MORE_FOLLOWS` or `END_OF_BODY`; the bytes before it are data.
    pub(crate) async fn read(&self, id: &str) -> Result<Vec<u8>, HfError> {
        let stream = self.get(id).ok_or(HfError::Gone)?;
        stream.touch();
        let mut guard = stream.body.lock().await;
        let body = guard.as_mut().ok_or(HfError::Gone)?;
        let mut out = Vec::new();
        let more = net::next_piece(&mut body.response, &stream.job, |piece| {
            body.received = body.received.saturating_add(piece.len() as u64);
            if body.received > MAX_STREAM_BYTES {
                return Err(HfError::TooLarge);
            }
            out.reserve_exact(piece.len() + 1);
            out.extend_from_slice(piece);
            Ok(())
        })
        .await;
        match more {
            Ok(true) => {
                out.push(MORE_FOLLOWS);
                Ok(out)
            }
            done => {
                *guard = None;
                drop(guard);
                self.remove(id);
                done.map(|_| vec![END_OF_BODY])
            }
        }
    }
}

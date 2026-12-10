//! The one-shot loopback listener Google redirects the browser to.
//!
//! It listens on 127.0.0.1 only, on a port the system picks, and lives for
//! one sign-in. Stray requests (a favicon, a request with a wrong or missing
//! state) get a 404 and it keeps waiting; the first request carrying this
//! sign-in's state ends the wait and the listener closes. It gives up after
//! `SIGN_IN_WINDOW`, or after `MAX_STRAY_REQUESTS` stray requests.

use std::net::Ipv4Addr;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use super::Failure;

/// How long Google's page may take before the sign-in gives up.
pub(super) const SIGN_IN_WINDOW: Duration = Duration::from_secs(300);
/// How long one connection may take to send its request line.
const READ_WINDOW: Duration = Duration::from_secs(5);
const MAX_REQUEST_BYTES: usize = 8192;
const MAX_STRAY_REQUESTS: usize = 50;
/// Google's authorization codes are far shorter; anything longer is not one.
const MAX_CODE_BYTES: usize = 2048;

/// What Google's redirect said.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Redirect {
    Code(String),
    /// The person said no, or Google reported an error.
    Denied,
}

pub(super) struct Loopback {
    listener: TcpListener,
    port: u16,
}

impl Loopback {
    pub(super) async fn bind() -> Result<Self, Failure> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(|_| Failure::Internal)?;
        let port = listener.local_addr().map_err(|_| Failure::Internal)?.port();
        Ok(Self { listener, port })
    }

    /// The redirect URI registered for Desktop app clients: any port on the
    /// loopback address is allowed.
    pub(super) fn redirect_uri(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    /// Waits for this sign-in's redirect. Returns it with its connection, so
    /// the browser can be told how the sign-in ended. The listener closes
    /// when this returns, whatever the outcome.
    pub(super) async fn wait(self, state: &str) -> Result<(Redirect, TcpStream), Failure> {
        let deadline = tokio::time::Instant::now() + SIGN_IN_WINDOW;
        let mut strays = 0;
        loop {
            let accepted = tokio::time::timeout_at(deadline, self.listener.accept())
                .await
                .map_err(|_| Failure::TimedOut)?;
            if let Ok((mut stream, _)) = accepted {
                let target = tokio::time::timeout(READ_WINDOW, read_request_target(&mut stream))
                    .await
                    .ok()
                    .flatten();
                if let Some(redirect) = target.and_then(|t| parse_callback(&t, state)) {
                    return Ok((redirect, stream));
                }
                send(&mut stream, "404 Not Found", "").await;
            }
            strays += 1;
            if strays >= MAX_STRAY_REQUESTS {
                return Err(Failure::Internal);
            }
        }
    }
}

/// Reads the request line of an HTTP request and returns its target, such
/// as `/?state=...&code=...`. Only GET is accepted.
async fn read_request_target(stream: &mut TcpStream) -> Option<String> {
    let mut buf = vec![0u8; MAX_REQUEST_BYTES];
    let mut len = 0;
    while len < buf.len() {
        let read = stream.read(&mut buf[len..]).await.ok()?;
        if read == 0 {
            break;
        }
        len += read;
        if buf[..len].windows(2).any(|w| w == b"\r\n") {
            break;
        }
    }
    request_target(&buf[..len])
}

fn request_target(request: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(request).ok()?;
    let line = text.split("\r\n").next()?;
    let mut parts = line.split(' ');
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    parts.next()?.starts_with("HTTP/").then(|| target.to_string())
}

/// This sign-in's redirect, or `None` for anything else.
fn parse_callback(target: &str, expected_state: &str) -> Option<Redirect> {
    let query = target.strip_prefix("/?")?;
    let state = query_param(query, "state")?;
    if !same_secret(&state, expected_state) {
        return None;
    }
    if query_param(query, "error").is_some() {
        return Some(Redirect::Denied);
    }
    Some(match query_param(query, "code") {
        Some(code) if !code.is_empty() && code.len() <= MAX_CODE_BYTES => Redirect::Code(code),
        _ => Redirect::Denied,
    })
}

/// Compares two secrets in time that depends only on their lengths.
fn same_secret(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a
            .bytes()
            .zip(b.bytes())
            .fold(0u8, |diff, (x, y)| diff | (x ^ y))
            == 0
}

/// Shows the browser how the sign-in ended and closes the connection.
pub(super) async fn finish(stream: &mut TcpStream, success: bool) {
    send(stream, "200 OK", &result_page(success)).await;
}

async fn send(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n\
         Content-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
         Connection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

/// The page the browser shows after the redirect. Self-contained: no
/// external resource, nothing from the request echoed back.
fn result_page(success: bool) -> String {
    let (title, text, color, mark) = if success {
        (
            "Signed in to Backstage",
            "You can close this tab and go back to Backstage.",
            "#22c55e",
            "<polyline points=\"20 6 9 17 4 12\"/>",
        )
    } else {
        (
            "Sign-in did not finish",
            "Go back to Backstage to see what went wrong and try again.",
            "#f97316",
            "<line x1=\"12\" y1=\"7\" x2=\"12\" y2=\"13\"/><line x1=\"12\" y1=\"17\" x2=\"12\" y2=\"17\"/>",
        )
    };
    format!(
        r#"<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{title}</title><style>
body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#fafafa;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}}
.card{{display:flex;flex-direction:column;align-items:center;gap:16px;background:#18181b;border:1px solid #27272a;border-radius:16px;padding:44px 52px;max-width:400px;text-align:center}}
svg{{width:28px;height:28px;stroke:{color};fill:none;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}}
h1{{font-size:18px;font-weight:600;margin:0}}p{{font-size:14px;color:#a1a1aa;line-height:1.5;margin:6px 0 0}}
</style></head><body><div class="card"><svg viewBox="0 0 24 24">{mark}</svg><div><h1>{title}</h1><p>{text}</p></div></div></body></html>"#
    )
}

/// Decodes `%XX` escapes and `+` in a query parameter value.
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                let hex = |b: u8| (b as char).to_digit(16);
                match (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                    (Some(high), Some(low)) => {
                        out.push((high * 16 + low) as u8);
                        i += 2;
                    }
                    _ => out.push(b'%'),
                }
            }
            byte => out.push(byte),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The first value of one query parameter, decoded.
fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        (k == key).then(|| percent_decode(v))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_codes_with_escapes() {
        assert_eq!(percent_decode("4%2F0AbC%3D%3D"), "4/0AbC==");
        assert_eq!(percent_decode("a+b"), "a b");
        assert_eq!(percent_decode("50%"), "50%");
        assert_eq!(percent_decode("%zz"), "%zz");
    }

    #[test]
    fn reads_query_params() {
        let query = "state=abc&code=4%2Fxyz&scope=a%20b";
        assert_eq!(query_param(query, "code").as_deref(), Some("4/xyz"));
        assert_eq!(query_param(query, "scope").as_deref(), Some("a b"));
        assert_eq!(query_param(query, "missing"), None);
    }

    #[test]
    fn only_a_get_request_line_has_a_target() {
        let get = b"GET /?state=s&code=c HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        assert_eq!(request_target(get).as_deref(), Some("/?state=s&code=c"));
        assert_eq!(request_target(b"POST /?state=s HTTP/1.1\r\n"), None);
        assert_eq!(request_target(b"GET /?state=s\r\n"), None);
        assert_eq!(request_target(b""), None);
        assert_eq!(request_target(&[0xff, 0xfe, b'\r', b'\n']), None);
    }

    #[test]
    fn the_callback_needs_this_sign_ins_state() {
        assert_eq!(
            parse_callback("/?code=4%2Fxyz&state=s1", "s1"),
            Some(Redirect::Code("4/xyz".into()))
        );
        assert_eq!(parse_callback("/?code=4%2Fxyz&state=other", "s1"), None);
        assert_eq!(parse_callback("/?code=4%2Fxyz&state=s", "s1"), None);
        assert_eq!(parse_callback("/?code=4%2Fxyz", "s1"), None);
        assert_eq!(parse_callback("/favicon.ico", "s1"), None);
        assert_eq!(parse_callback("/callback?code=x&state=s1", "s1"), None);
        assert_eq!(
            parse_callback("/?error=access_denied&state=s1", "s1"),
            Some(Redirect::Denied)
        );
        assert_eq!(parse_callback("/?state=s1", "s1"), Some(Redirect::Denied));
        let long = format!("/?state=s1&code={}", "a".repeat(MAX_CODE_BYTES + 1));
        assert_eq!(parse_callback(&long, "s1"), Some(Redirect::Denied));
    }

    #[test]
    fn secrets_compare_whole() {
        assert!(same_secret("abc", "abc"));
        assert!(!same_secret("abc", "abd"));
        assert!(!same_secret("abc", "ab"));
        assert!(!same_secret("", "a"));
    }

    #[test]
    fn result_pages_have_no_external_resources() {
        for success in [true, false] {
            let page = result_page(success);
            assert!(!page.contains("http"));
            assert!(!page.contains('\u{2014}'));
        }
    }

    #[tokio::test]
    async fn binds_to_the_loopback_address_only() {
        let loopback = Loopback::bind().await.expect("bind");
        let address = loopback.listener.local_addr().expect("address");
        assert!(address.ip().is_loopback());
        assert_eq!(loopback.redirect_uri(), format!("http://127.0.0.1:{}", address.port()));
    }

    #[tokio::test]
    async fn answers_strays_with_404_and_returns_the_real_redirect() {
        let loopback = Loopback::bind().await.expect("bind");
        let address = loopback.listener.local_addr().expect("address");
        let waiting = tokio::spawn(loopback.wait("s1"));

        let mut stray = TcpStream::connect(address).await.expect("connect");
        stray.write_all(b"GET /favicon.ico HTTP/1.1\r\n\r\n").await.expect("write");
        let mut answer = String::new();
        stray.read_to_string(&mut answer).await.expect("read");
        assert!(answer.starts_with("HTTP/1.1 404"));

        let mut real = TcpStream::connect(address).await.expect("connect");
        real.write_all(b"GET /?state=s1&code=abc HTTP/1.1\r\n\r\n").await.expect("write");
        let (redirect, _stream) = waiting.await.expect("join").expect("redirect");
        assert_eq!(redirect, Redirect::Code("abc".into()));
        // The listener is gone: nothing answers on the port any more.
        assert!(TcpStream::connect(address).await.is_err());
    }
}

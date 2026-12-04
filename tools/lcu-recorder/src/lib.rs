//! Records what the League client and a live game expose locally, with player identities redacted,
//! as JSON lines that Rift's tests replay.

use std::path::Path;
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use lcu::lockfile::Lockfile;
use lcu::redact::Redactor;
use lcu::wamp::{self, LcuEvent};
use serde::Serialize;
use serde_json::Value;
use tokio::io::{AsyncWrite, AsyncWriteExt};
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;

/// Event URIs worth keeping: game phase, champion select, and rune pages.
pub const RECORDED_PREFIXES: &[&str] =
    &["/lol-gameflow/v1/gameflow-phase", "/lol-gameflow/v1/session", "/lol-champ-select/v1/session", "/lol-perks/v1/"];

const PHASE_URI: &str = "/lol-gameflow/v1/gameflow-phase";
const IN_GAME: &str = "InProgress";

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("lockfile: {0}")]
    Lockfile(#[from] lcu::lockfile::LockfileError),
    #[error("websocket: {0}")]
    WebSocket(#[from] tokio_tungstenite::tungstenite::Error),
    #[error("tls: {0}")]
    Tls(#[from] native_tls::Error),
    #[error("http: {0}")]
    Http(#[from] reqwest::Error),
    #[error("writing the recording: {0}")]
    Io(#[from] std::io::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone)]
pub struct Endpoints {
    /// `wss://127.0.0.1:<port>` for the real client.
    pub lcu_ws: String,
    /// `Authorization` header value for the LCU.
    pub lcu_auth: String,
    /// `https://127.0.0.1:2999/liveclientdata/allgamedata` for a real game.
    pub live_url: String,
    pub live_interval: Duration,
}

impl Endpoints {
    /// The real client's endpoints, as its lockfile describes them.
    #[must_use]
    pub fn for_client(lockfile: &Lockfile) -> Self {
        Self {
            lcu_ws: format!("wss://127.0.0.1:{}", lockfile.port),
            lcu_auth: lockfile.basic_auth(),
            live_url: "https://127.0.0.1:2999/liveclientdata/allgamedata".into(),
            live_interval: Duration::from_secs(1),
        }
    }
}

/// Waits until the client is running, which is when its lockfile exists.
///
/// # Errors
/// When the lockfile exists but cannot be parsed.
pub async fn wait_for_lockfile(path: &Path, poll: Duration) -> Result<Lockfile, lcu::lockfile::LockfileError> {
    loop {
        if let Ok(contents) = tokio::fs::read_to_string(path).await {
            return Lockfile::parse(&contents);
        }
        tokio::time::sleep(poll).await;
    }
}

/// One line of a recording. `t` is milliseconds since recording started.
#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "source", rename_all = "lowercase")]
pub enum Line {
    Lcu { t: u64, event: LcuEvent },
    Live { t: u64, data: Value },
}

/// Records until the client closes the connection.
///
/// # Errors
/// When the client cannot be reached, the connection fails, or the recording cannot be written.
pub async fn record<W: AsyncWrite + Unpin>(endpoints: &Endpoints, out: &mut W) -> Result<(), Error> {
    // Both servers live on 127.0.0.1 and present Riot's self-signed certificates.
    let tls = native_tls::TlsConnector::builder().danger_accept_invalid_certs(true).build()?;
    let http = reqwest::Client::builder().danger_accept_invalid_certs(true).build()?;

    let mut request = endpoints.lcu_ws.as_str().into_client_request()?;
    request.headers_mut().insert(
        "Authorization",
        endpoints.lcu_auth.parse().map_err(|_| std::io::Error::other("authorization header is not ASCII"))?,
    );
    let (mut socket, _) = tokio_tungstenite::connect_async_tls_with_config(
        request,
        None,
        false,
        Some(tokio_tungstenite::Connector::NativeTls(tls)),
    )
    .await?;
    socket.send(Message::text(wamp::subscribe_all())).await?;

    let start = Instant::now();
    let mut redactor = Redactor::default();
    let (in_game_tx, in_game_rx) = watch::channel(false);
    let (live_tx, mut live_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let poller =
        tokio::spawn(poll_live(http, endpoints.live_url.clone(), endpoints.live_interval, in_game_rx, live_tx));

    loop {
        tokio::select! {
            frame = socket.next() => {
                let text = match frame {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Err(e)) if is_disconnect(&e) => break,
                    Some(Err(e)) => return Err(e.into()),
                    Some(Ok(_)) => continue,
                };
                let Some(mut event) = wamp::parse_event(&text) else { continue };
                if !RECORDED_PREFIXES.iter().any(|p| event.uri.starts_with(p)) {
                    continue;
                }
                if event.uri == PHASE_URI {
                    in_game_tx.send_replace(event.data.as_str() == Some(IN_GAME));
                }
                redactor.redact(&mut event.data);
                write_line(out, &Line::Lcu { t: elapsed_ms(start), event }).await?;
            }
            Some(mut data) = live_rx.recv() => {
                redactor.redact(&mut data);
                write_line(out, &Line::Live { t: elapsed_ms(start), data }).await?;
            }
        }
    }
    poller.abort();
    Ok(())
}

/// Polls the live game while one is running. A failed poll just waits for the next tick:
/// the game API comes up some seconds after the phase turns `InProgress`.
async fn poll_live(
    http: reqwest::Client,
    url: String,
    interval: Duration,
    mut in_game: watch::Receiver<bool>,
    out: tokio::sync::mpsc::UnboundedSender<Value>,
) {
    loop {
        if !*in_game.borrow_and_update() && in_game.changed().await.is_err() {
            return;
        }
        if *in_game.borrow()
            && let Ok(response) = http.get(&url).send().await
            && let Ok(data) = response.json::<Value>().await
            && out.send(data).is_err()
        {
            return;
        }
        tokio::time::sleep(interval).await;
    }
}

/// The client going away ends a recording. How that surfaces depends on the OS and on how the
/// client exits: a close frame, a reset, or (on Windows) an aborted connection.
fn is_disconnect(error: &tokio_tungstenite::tungstenite::Error) -> bool {
    use std::io::ErrorKind;
    use tokio_tungstenite::tungstenite::Error;
    use tokio_tungstenite::tungstenite::error::ProtocolError;
    match error {
        Error::ConnectionClosed
        | Error::AlreadyClosed
        | Error::Protocol(ProtocolError::ResetWithoutClosingHandshake) => true,
        Error::Io(e) => {
            matches!(e.kind(), ErrorKind::ConnectionAborted | ErrorKind::ConnectionReset | ErrorKind::UnexpectedEof)
        }
        _ => false,
    }
}

async fn write_line<W: AsyncWrite + Unpin>(out: &mut W, line: &Line) -> Result<(), Error> {
    let mut bytes = serde_json::to_vec(line)?;
    bytes.push(b'\n');
    out.write_all(&bytes).await?;
    out.flush().await?;
    Ok(())
}

fn elapsed_ms(start: Instant) -> u64 {
    u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests {
    use std::io::{self, ErrorKind};

    use tokio_tungstenite::tungstenite::Error;
    use tokio_tungstenite::tungstenite::error::ProtocolError;

    use super::is_disconnect;

    #[test]
    fn every_way_the_client_can_go_away_counts_as_a_disconnect() {
        for error in [
            Error::ConnectionClosed,
            Error::AlreadyClosed,
            Error::Protocol(ProtocolError::ResetWithoutClosingHandshake),
            Error::Io(io::Error::from(ErrorKind::ConnectionAborted)),
            Error::Io(io::Error::from(ErrorKind::ConnectionReset)),
            Error::Io(io::Error::from(ErrorKind::UnexpectedEof)),
        ] {
            assert!(is_disconnect(&error), "{error:?}");
        }
    }

    #[test]
    fn other_failures_are_not_disconnects() {
        assert!(!is_disconnect(&Error::Io(io::Error::from(ErrorKind::PermissionDenied))));
        assert!(!is_disconnect(&Error::Utf8("bad frame".into())));
    }
}

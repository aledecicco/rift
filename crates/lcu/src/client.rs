//! Connecting to the League client's event socket on 127.0.0.1.

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::SinkExt;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

use crate::lockfile::{Lockfile, LockfileError};
use crate::wamp;

pub type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("websocket: {0}")]
    WebSocket(#[from] tokio_tungstenite::tungstenite::Error),
    #[error("tls: {0}")]
    Tls(#[from] native_tls::Error),
    #[error("authorization header is not ASCII")]
    Header,
}

/// The client's event socket for a lockfile.
#[must_use]
pub fn socket_url(lockfile: &Lockfile) -> String {
    format!("wss://127.0.0.1:{}", lockfile.port)
}

/// Opens the event socket and subscribes to every event.
///
/// # Errors
/// When the client cannot be reached or refuses the connection.
pub async fn connect(url: &str, auth: &str) -> Result<Socket, Error> {
    // The client listens on 127.0.0.1 with Riot's self-signed certificate.
    let tls = native_tls::TlsConnector::builder().danger_accept_invalid_certs(true).build()?;
    let mut request = url.into_client_request()?;
    request.headers_mut().insert("Authorization", auth.parse().map_err(|_| Error::Header)?);
    let (mut socket, _) = tokio_tungstenite::connect_async_tls_with_config(
        request,
        None,
        false,
        Some(tokio_tungstenite::Connector::NativeTls(tls)),
    )
    .await?;
    socket.send(Message::text(wamp::subscribe_all())).await?;
    Ok(socket)
}

/// Waits until the client is running, which is when its lockfile exists.
///
/// # Errors
/// When the lockfile exists but cannot be parsed.
pub async fn wait_for_lockfile(path: &Path, poll: Duration) -> Result<Lockfile, LockfileError> {
    loop {
        if let Ok(contents) = tokio::fs::read_to_string(path).await {
            return Lockfile::parse(&contents);
        }
        tokio::time::sleep(poll).await;
    }
}

/// Where the client writes its lockfile: `RIFT_LOCKFILE` if set, else the default install.
#[must_use]
pub fn lockfile_path() -> PathBuf {
    std::env::var_os("RIFT_LOCKFILE").map_or_else(Lockfile::default_path, PathBuf::from)
}

/// Whether a socket error just means the client went away. How that surfaces depends on the OS and on how the
/// client exits: a close frame, a reset, or (on Windows) an aborted connection.
#[must_use]
pub fn is_disconnect(error: &tokio_tungstenite::tungstenite::Error) -> bool {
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

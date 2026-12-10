//! Follows the League client: connects once it runs, tracks champion select, and starts over when
//! the client closes.

use std::path::PathBuf;
use std::time::Duration;

use futures_util::StreamExt;
use lcu::champ_select::{self, ChampSelect};
use lcu::client::{self, Socket};
use lcu::wamp;
use tokio_tungstenite::tungstenite::Message;

use crate::diag::{self, Throttle};

/// Runs for the life of the app, reporting each change of champion select, and logging each time
/// it connects to the client or loses it.
pub async fn watch(lockfile: PathBuf, retry: Duration, mut on_change: impl FnMut(Option<ChampSelect>)) {
    let mut throttle = Throttle::new(diag::EVERY);
    loop {
        if let Ok(lock) = client::wait_for_lockfile(&lockfile, retry).await {
            match client::connect(&client::socket_url(&lock), &lock.basic_auth()).await {
                Ok(mut socket) => {
                    tracing::info!("client: connected");
                    follow(&mut socket, &mut on_change).await;
                    tracing::info!("client: disconnected");
                }
                Err(e) => throttle.warn(&format!("client: could not connect: {e}")),
            }
        }
        // A lockfile can outlive the client for a moment, so wait before trying again.
        tokio::time::sleep(retry).await;
    }
}

/// Reads events until the client goes away. Ends with no champion select.
pub async fn follow(socket: &mut Socket, on_change: &mut impl FnMut(Option<ChampSelect>)) {
    let mut current: Option<ChampSelect> = None;
    let mut report = |next: Option<ChampSelect>| {
        if next != current {
            current.clone_from(&next);
            on_change(next);
        }
    };

    while let Some(Ok(frame)) = socket.next().await {
        let Message::Text(text) = frame else { continue };
        let Some(event) = wamp::parse_event(&text) else { continue };
        if event.uri != champ_select::SESSION_URI {
            continue;
        }
        if event.event_type == "Delete" {
            report(None);
        } else if let Ok(select) = champ_select::parse(&event.data) {
            report(Some(select));
        }
    }
    report(None);
}

#[cfg(test)]
mod tests {
    use futures_util::SinkExt;
    use lcu::champ_select::Phase;
    use serde_json::{Value, json};
    use tokio::net::TcpListener;

    use super::*;

    fn fixture(name: &str) -> Value {
        let path = format!("{}/../../../crates/lcu/fixtures/champ-select/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    fn event(uri: &str, kind: &str, data: &Value) -> Message {
        Message::text(json!([8, "OnJsonApiEvent", { "uri": uri, "eventType": kind, "data": data }]).to_string())
    }

    /// A fake client that plays `frames` to whoever connects, then closes.
    async fn fake_client(frames: Vec<Message>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
            socket.next().await.unwrap().unwrap(); // the subscription
            for frame in frames {
                socket.send(frame).await.unwrap();
            }
            socket.close(None).await.unwrap();
        });
        url
    }

    async fn phases(frames: Vec<Message>) -> Vec<Option<Phase>> {
        let url = fake_client(frames).await;
        let mut socket = client::connect(&url, "Basic cmlvdDpwdw==").await.unwrap();
        let mut seen = Vec::new();
        follow(&mut socket, &mut |s: Option<ChampSelect>| seen.push(s.map(|s| s.phase))).await;
        seen
    }

    #[tokio::test]
    async fn reports_each_change_of_champion_select_and_its_end() {
        let uri = champ_select::SESSION_URI;
        let seen = phases(vec![
            event("/lol-gameflow/v1/gameflow-phase", "Update", &json!("ChampSelect")),
            event(uri, "Create", &fixture("planning")),
            event(uri, "Update", &fixture("planning")),
            Message::text("[0,\"welcome\"]"),
            event(uri, "Update", &json!({ "errorCode": "RPC_ERROR" })),
            event(uri, "Update", &fixture("ban-pick")),
            event(uri, "Update", &fixture("finalization")),
            event(uri, "Delete", &Value::Null),
        ])
        .await;

        assert_eq!(
            seen,
            [Some(Phase::Planning), Some(Phase::BanPick), Some(Phase::Finalization), None],
            "repeats, other events and unreadable payloads change nothing"
        );
    }

    #[tokio::test]
    async fn the_client_closing_ends_champion_select() {
        let seen = phases(vec![event(champ_select::SESSION_URI, "Update", &fixture("ban-pick"))]).await;
        assert_eq!(seen, [Some(Phase::BanPick), None]);
    }

    #[tokio::test]
    async fn nothing_is_reported_when_champion_select_never_starts() {
        assert_eq!(phases(vec![]).await, []);
    }
}

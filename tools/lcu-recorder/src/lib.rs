//! Records what the League client and a live game expose locally, with player identities redacted,
//! as JSON lines that Crit's tests replay: the client's events, the live game, and each game's
//! entry in the client's match history once it files it, with the history's list of the player's
//! latest games that then holds it.

use std::time::{Duration, Instant};

use futures_util::StreamExt;
use lcu::client;
use lcu::import::Rest;
use lcu::lockfile::Lockfile;
use lcu::redact::Redactor;
use lcu::wamp::{self, LcuEvent};
use serde::Serialize;
use serde_json::Value;
use tokio::io::{AsyncWrite, AsyncWriteExt};
use tokio::sync::watch;
use tokio_tungstenite::tungstenite::Message;

/// Event URIs worth keeping: game phase, champion select, rune pages, and the end-of-game stats.
pub const RECORDED_PREFIXES: &[&str] = &[
    "/lol-gameflow/v1/gameflow-phase",
    "/lol-gameflow/v1/session",
    "/lol-champ-select/v1/session",
    "/lol-perks/v1/",
    "/lol-end-of-game/v1/eog-stats-block",
];

const PHASE_URI: &str = "/lol-gameflow/v1/gameflow-phase";
const SESSION_URI: &str = "/lol-gameflow/v1/session";
const IN_GAME: &str = "InProgress";
/// Phases after a game, when its entry in the match history is worth asking for.
const AFTER_GAME: &[&str] = &["WaitingForStats", "PreEndOfGame", "EndOfGame"];
/// How many times a game's match history is asked for before giving up.
const HISTORY_TRIES: u32 = 20;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("lockfile: {0}")]
    Lockfile(#[from] lcu::lockfile::LockfileError),
    #[error("client: {0}")]
    Client(#[from] lcu::client::Error),
    #[error("client: {0}")]
    Rest(#[from] lcu::import::Error),
    #[error("websocket: {0}")]
    WebSocket(#[from] tokio_tungstenite::tungstenite::Error),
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
    /// `https://127.0.0.1:<port>` for the real client's REST API.
    pub lcu_rest: String,
    /// How often a game that just ended is asked for in the client's match history.
    pub history_interval: Duration,
    /// `https://127.0.0.1:2999/liveclientdata/allgamedata` for a real game.
    pub live_url: String,
    pub live_interval: Duration,
}

impl Endpoints {
    /// The real client's endpoints, as its lockfile describes them.
    #[must_use]
    pub fn for_client(lockfile: &Lockfile) -> Self {
        Self {
            lcu_ws: client::socket_url(lockfile),
            lcu_auth: lockfile.basic_auth(),
            lcu_rest: format!("https://127.0.0.1:{}", lockfile.port),
            history_interval: Duration::from_secs(30),
            live_url: "https://127.0.0.1:2999/liveclientdata/allgamedata".into(),
            live_interval: Duration::from_secs(1),
        }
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
    // The live game server also presents a self-signed certificate on 127.0.0.1.
    let http = reqwest::Client::builder().danger_accept_invalid_certs(true).build()?;
    let rest = Rest::new(endpoints.lcu_rest.clone(), endpoints.lcu_auth.clone())?;
    let mut socket = client::connect(&endpoints.lcu_ws, &endpoints.lcu_auth).await?;

    let start = Instant::now();
    let mut redactor = Redactor::default();
    let (in_game_tx, in_game_rx) = watch::channel(false);
    let (live_tx, mut live_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let poller =
        tokio::spawn(poll_live(http, endpoints.live_url.clone(), endpoints.live_interval, in_game_rx, live_tx));
    let (history_tx, mut history_rx) = tokio::sync::mpsc::unbounded_channel::<LcuEvent>();
    let mut histories = Vec::new();
    // The game being played, from the gameflow session, and the last one asked for.
    let (mut game_id, mut asked) = (None, None);

    loop {
        tokio::select! {
            frame = socket.next() => {
                let text = match frame {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Err(e)) if client::is_disconnect(&e) => break,
                    Some(Err(e)) => return Err(e.into()),
                    Some(Ok(_)) => continue,
                };
                let Some(mut event) = wamp::parse_event(&text) else { continue };
                if !RECORDED_PREFIXES.iter().any(|p| event.uri.starts_with(p)) {
                    continue;
                }
                if event.uri == SESSION_URI {
                    game_id = event.data.pointer("/gameData/gameId").and_then(Value::as_u64).filter(|&id| id > 0).or(game_id);
                }
                if event.uri == PHASE_URI {
                    in_game_tx.send_replace(event.data.as_str() == Some(IN_GAME));
                    if let Some(id) = game_id.filter(|_| AFTER_GAME.contains(&event.data.as_str().unwrap_or_default()))
                        && asked != Some(id)
                    {
                        asked = Some(id);
                        histories.push(tokio::spawn(ask_history(rest.clone(), id, endpoints.history_interval, history_tx.clone())));
                    }
                }
                redactor.redact(&mut event.data);
                write_line(out, &Line::Lcu { t: elapsed_ms(start), event }).await?;
            }
            Some(mut event) = history_rx.recv() => {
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
    histories.iter().for_each(tokio::task::JoinHandle::abort);
    Ok(())
}

/// Asks the client's match history for game `game_id` every `interval` until it has filed it, and
/// sends it on as a `Get` of its URI, then the list of the player's latest games, which now holds it.
async fn ask_history(rest: Rest, game_id: u64, interval: Duration, out: tokio::sync::mpsc::UnboundedSender<LcuEvent>) {
    let get = |uri: String, data| LcuEvent { uri, event_type: "Get".into(), data };
    for _ in 0..HISTORY_TRIES {
        if let Ok(Some(data)) = lcu::match_history::game(&rest, game_id).await {
            let _ = out.send(get(lcu::match_history::uri(game_id), data));
            if let Ok(data) = lcu::match_history::latest(&rest).await {
                let _ = out.send(get(lcu::match_history::LATEST_URI.into(), data));
            }
            return;
        }
        tokio::time::sleep(interval).await;
    }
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

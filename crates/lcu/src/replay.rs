//! Opens one of the player's replays and jumps to a moment in it. The client downloads and
//! launches the replay; the game's Replay API then seeks, and it answers only once
//! `EnableReplayApi=1` is set under `[General]` in the game's `game.cfg`.
//!
//! The client's replay endpoints come from its own replay button, and the Replay API's from Riot's
//! docs (<https://developer.riotgames.com/docs/lol#game-client-api_replay-api>); neither has yet
//! been checked against a recording.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::import::Rest;

/// The Replay API, on the game while a replay runs.
pub const REPLAY_API_URL: &str = "https://127.0.0.1:2999/replay";

/// The client asks for this with every replay request.
const COMPONENT: &str = "replay-button_match-history";
/// A replay at most this many seconds past the moment asked for has arrived there.
const ARRIVED: f64 = 30.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Opened {
    /// The replay is starting.
    Watching,
    /// Too old, from another patch, or never recorded.
    Unavailable,
}

/// How often to ask, and for how long, before giving up.
#[derive(Debug, Clone, Copy)]
pub struct Wait {
    pub every: Duration,
    pub up_to: Duration,
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Client(#[from] crate::import::Error),
    #[error("the replay took too long to download")]
    Download,
    #[error("the replay's API did not answer")]
    NoApi,
    #[error("the game started with its replay API off; close the replay and try again")]
    ApiOff,
    #[error("the replay did not move to the moment")]
    Seek,
}

impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        Self::Client(e.into())
    }
}

#[derive(Deserialize)]
struct Session {
    #[serde(rename = "gameData")]
    game_data: GameData,
}

#[derive(Deserialize)]
struct GameData {
    #[serde(rename = "gameId", default)]
    game_id: u64,
}

#[derive(Deserialize)]
struct Metadata {
    state: String,
}

/// Where a running replay stands.
#[derive(Deserialize)]
struct Playback {
    /// Seconds into the game.
    time: f64,
    #[serde(default)]
    seeking: bool,
}

/// The id of the game the client is in or has just left. `None` outside a game.
///
/// # Errors
/// When the client cannot be reached.
pub async fn current_game_id(rest: &Rest) -> Result<Option<u64>, crate::import::Error> {
    let response = rest.request(reqwest::Method::GET, "/lol-gameflow/v1/session").send().await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let session: Session = response.json().await?;
    Ok(Some(session.game_data.game_id).filter(|&id| id > 0))
}

/// Turns the game's Replay API on through the client's own game settings, which the client
/// writes to `game.cfg` as a game or replay starts: a line added to the file alone can be
/// written over by the client. Best effort: the file is edited as well.
pub async fn enable_api(rest: &Rest) -> bool {
    rest.request(reqwest::Method::PATCH, "/lol-game-settings/v1/game-settings")
        .json(&json!({ "General": { "EnableReplayApi": true } }))
        .send()
        .await
        .is_ok_and(|r| r.status().is_success())
}

/// Has the client file the replay of a game its replays have not heard of, as its match history
/// does when it shows the game, from what the history says about it. Best effort.
async fn file(rest: &Rest, game_id: u64) {
    let Ok(Some(game)) = crate::match_history::game(rest, game_id).await else { return };
    let number = |key: &str| game.get(key).and_then(serde_json::Value::as_u64).unwrap_or(0);
    let text = |key: &str| game.get(key).and_then(serde_json::Value::as_str).unwrap_or_default().to_owned();
    let body = json!({
        "gameVersion": text("gameVersion"),
        "gameType": text("gameType"),
        "queueId": number("queueId"),
        "gameEnd": number("gameCreation") + number("gameDuration") * 1000,
    });
    let _ = rest
        .request(reqwest::Method::POST, &format!("/lol-replays/v1/metadata/{game_id}/create"))
        .json(&body)
        .send()
        .await;
}

/// The client's state for the replay of `game_id`, such as `watch` or `download`. `None` for a
/// game it has never heard of.
///
/// # Errors
/// When the client cannot be reached.
pub async fn state(rest: &Rest, game_id: u64) -> Result<Option<String>, Error> {
    let response = rest.request(reqwest::Method::GET, &format!("/lol-replays/v1/metadata/{game_id}")).send().await?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    Ok(Some(response.error_for_status()?.json::<Metadata>().await?.state))
}

async fn act(rest: &Rest, game_id: u64, action: &str) -> Result<(), Error> {
    rest.request(reqwest::Method::POST, &format!("/lol-replays/v1/rofls/{game_id}/{action}"))
        .json(&json!({ "componentType": COMPONENT }))
        .send()
        .await?
        .error_for_status()?;
    Ok(())
}

/// Starts the replay of `game_id`. When the client does not have it yet, downloads it first and
/// waits for the download, calling `downloading` once as it starts.
///
/// # Errors
/// When the client cannot be reached or refuses, or the download takes longer than `wait`.
pub async fn open(rest: &Rest, game_id: u64, wait: Wait, downloading: impl FnOnce()) -> Result<Opened, Error> {
    let deadline = tokio::time::Instant::now() + wait.up_to;
    let mut downloading = Some(downloading);
    let mut filed = false;
    loop {
        match state(rest, game_id).await?.as_deref() {
            // The client's replays know only the games its match history has shown.
            None if !filed => {
                filed = true;
                file(rest, game_id).await;
                continue;
            }
            Some("watch") => {
                act(rest, game_id, "watch").await?;
                return Ok(Opened::Watching);
            }
            // The client has it nowhere, or lost a download it started.
            Some("download" | "retryDownload") => act(rest, game_id, "download").await?,
            Some("downloading" | "checking" | "found") => {}
            _ => return Ok(Opened::Unavailable),
        }
        if let Some(started) = downloading.take() {
            started();
        }
        if tokio::time::Instant::now() >= deadline {
            return Err(Error::Download);
        }
        tokio::time::sleep(wait.every).await;
    }
}

async fn playback(http: &reqwest::Client, base_url: &str) -> Result<Playback, reqwest::Error> {
    http.get(format!("{base_url}/playback")).send().await?.error_for_status()?.json().await
}

/// Plays the replay from `seconds` once it has loaded. Asks it where it stands until it is there,
/// moving it again whenever it is elsewhere and not already on its way, since a replay still
/// loading lets a move pass.
///
/// # Errors
/// When the Replay API does not answer within `wait`, as while it is off, or the replay is not at
/// the moment by then.
pub async fn seek(http: &reqwest::Client, base_url: &str, seconds: u32, wait: Wait) -> Result<(), Error> {
    let target = f64::from(seconds);
    let deadline = tokio::time::Instant::now() + wait.up_to;
    let (mut answered, mut off) = (false, false);
    loop {
        match playback(http, base_url).await {
            // The game answers on the port but has no replay API: it was off when the game started.
            Err(e) if e.status() == Some(reqwest::StatusCode::NOT_FOUND) => off = true,
            Err(_) => {}
            Ok(now) => {
                answered = true;
                if (target - 2.0..target + ARRIVED).contains(&now.time) {
                    return Ok(());
                }
                if !now.seeking {
                    // A move the replay refuses is asked again next time round.
                    let _ = http
                        .post(format!("{base_url}/playback"))
                        .json(&json!({ "time": seconds, "paused": false }))
                        .send()
                        .await;
                }
            }
        }
        if tokio::time::Instant::now() >= deadline {
            return Err(match (answered, off) {
                (true, _) => Error::Seek,
                // The game answered on its port all along, but never as a replay with an API.
                (false, true) => Error::ApiOff,
                (false, false) => Error::NoApi,
            });
        }
        tokio::time::sleep(wait.every).await;
    }
}

#[cfg(test)]
mod tests {
    use wiremock::matchers::{body_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    const QUICK: Wait = Wait { every: Duration::from_millis(5), up_to: Duration::from_millis(200) };

    /// The client, answering each of `states` once in turn for game 42, then the last for good.
    async fn client(states: &[&str]) -> (MockServer, Rest) {
        let server = MockServer::start().await;
        for (i, state) in states.iter().enumerate() {
            let answer = Mock::given(method("GET"))
                .and(path("/lol-replays/v1/metadata/42"))
                .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameId": 42, "state": state })));
            let answer = if i + 1 < states.len() { answer.up_to_n_times(1) } else { answer };
            answer.mount(&server).await;
        }
        Mock::given(method("POST"))
            .and(body_json(json!({ "componentType": COMPONENT })))
            .respond_with(ResponseTemplate::new(204))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        (server, rest)
    }

    async fn posted(server: &MockServer) -> Vec<String> {
        let requests = server.received_requests().await.unwrap();
        requests.iter().filter(|r| r.method.as_str() == "POST").map(|r| r.url.path().to_owned()).collect()
    }

    #[tokio::test]
    async fn opens_a_replay_the_client_has_at_once() {
        let (server, rest) = client(&["watch"]).await;
        let mut downloads = 0;
        assert_eq!(open(&rest, 42, QUICK, || downloads += 1).await.unwrap(), Opened::Watching);
        assert_eq!(posted(&server).await, ["/lol-replays/v1/rofls/42/watch"]);
        assert_eq!(downloads, 0);
    }

    #[tokio::test]
    async fn downloads_a_missing_replay_then_opens_it_in_one_go() {
        let (server, rest) = client(&["download", "downloading", "downloading", "watch"]).await;
        let mut downloads = 0;
        assert_eq!(open(&rest, 42, QUICK, || downloads += 1).await.unwrap(), Opened::Watching);
        assert_eq!(posted(&server).await, ["/lol-replays/v1/rofls/42/download", "/lol-replays/v1/rofls/42/watch"]);
        assert_eq!(downloads, 1, "told once");

        let (server, rest) = client(&["downloading", "retryDownload", "watch"]).await;
        assert_eq!(open(&rest, 42, QUICK, || {}).await.unwrap(), Opened::Watching);
        assert_eq!(
            posted(&server).await,
            ["/lol-replays/v1/rofls/42/download", "/lol-replays/v1/rofls/42/watch"],
            "a lost download is started again"
        );
    }

    #[tokio::test]
    async fn says_when_a_replay_is_gone() {
        for state in ["missingOrExpired", "incompatible", "lost", "error"] {
            let (server, rest) = client(&[state]).await;
            assert_eq!(open(&rest, 42, QUICK, || {}).await.unwrap(), Opened::Unavailable, "{state}");
            assert_eq!(posted(&server).await, Vec::<String>::new(), "{state}");
        }
        let server = MockServer::start().await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        assert_eq!(open(&rest, 42, QUICK, || {}).await.unwrap(), Opened::Unavailable, "a game the client never had");
    }

    #[tokio::test]
    async fn files_a_replay_the_client_has_not_heard_of_then_opens_it() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/lol-replays/v1/metadata/42"))
            .respond_with(ResponseTemplate::new(404))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-replays/v1/metadata/42"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameId": 42, "state": "watch" })))
            .mount(&server)
            .await;
        Mock::given(path("/lol-match-history/v1/games/42"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "gameId": 42, "gameVersion": "16.24.1", "gameType": "MATCHED_GAME", "queueId": 420,
                "gameCreation": 1_000_000, "gameDuration": 1_800
            })))
            .mount(&server)
            .await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(204)).mount(&server).await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();

        assert_eq!(open(&rest, 42, QUICK, || {}).await.unwrap(), Opened::Watching);
        assert_eq!(posted(&server).await, ["/lol-replays/v1/metadata/42/create", "/lol-replays/v1/rofls/42/watch"]);
        let requests = server.received_requests().await.unwrap();
        let filed = requests.iter().find(|r| r.url.path().ends_with("/create")).unwrap();
        assert_eq!(
            filed.body_json::<serde_json::Value>().unwrap(),
            json!({ "gameVersion": "16.24.1", "gameType": "MATCHED_GAME", "queueId": 420, "gameEnd": 2_800_000 })
        );
    }

    #[tokio::test]
    async fn turns_the_replay_api_on_in_the_clients_game_settings() {
        let server = MockServer::start().await;
        Mock::given(method("PATCH"))
            .and(path("/lol-game-settings/v1/game-settings"))
            .and(body_json(json!({ "General": { "EnableReplayApi": true } })))
            .respond_with(ResponseTemplate::new(200))
            .mount(&server)
            .await;
        assert!(enable_api(&Rest::new(server.uri(), "Basic x".into()).unwrap()).await);
        assert!(!enable_api(&Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap()).await);
    }

    #[tokio::test]
    async fn gives_up_on_a_download_that_never_ends() {
        let (_server, rest) = client(&["downloading"]).await;
        assert!(matches!(open(&rest, 42, QUICK, || {}).await, Err(Error::Download)));
        let closed = Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap();
        assert!(matches!(open(&closed, 42, QUICK, || {}).await, Err(Error::Client(_))), "no client");
    }

    #[tokio::test]
    async fn reads_the_game_id_only_in_a_game() {
        let server = MockServer::start().await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        assert_eq!(current_game_id(&rest).await.unwrap(), None, "no session");

        Mock::given(path("/lol-gameflow/v1/session"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(json!({ "phase": "EndOfGame", "gameData": { "gameId": 7_212_345_678_u64 } })),
            )
            .mount(&server)
            .await;
        assert_eq!(current_game_id(&rest).await.unwrap(), Some(7_212_345_678));
    }

    /// The Replay API, answering each of `times` once in turn, then the last for good.
    async fn replay(times: &[Option<f64>]) -> MockServer {
        let server = MockServer::start().await;
        for (i, time) in times.iter().enumerate() {
            let answer = match time {
                Some(time) => {
                    ResponseTemplate::new(200).set_body_json(json!({ "time": time, "paused": false, "seeking": false }))
                }
                None => ResponseTemplate::new(404),
            };
            let answer = Mock::given(method("GET")).and(path("/replay/playback")).respond_with(answer);
            let answer = if i + 1 < times.len() { answer.up_to_n_times(1) } else { answer };
            answer.mount(&server).await;
        }
        Mock::given(method("POST"))
            .and(path("/replay/playback"))
            .and(body_json(json!({ "time": 405, "paused": false })))
            .respond_with(ResponseTemplate::new(200))
            .mount(&server)
            .await;
        server
    }

    #[tokio::test]
    async fn plays_from_the_moment_once_the_replay_has_loaded() {
        let server = replay(&[None, Some(0.0), Some(0.4), Some(406.1)]).await;
        seek(&reqwest::Client::new(), &format!("{}/replay", server.uri()), 405, QUICK).await.unwrap();
        assert_eq!(posted(&server).await, ["/replay/playback", "/replay/playback"], "moved until it was there");

        let there = replay(&[Some(405.0)]).await;
        seek(&reqwest::Client::new(), &format!("{}/replay", there.uri()), 405, QUICK).await.unwrap();
        assert_eq!(posted(&there).await, Vec::<String>::new(), "already there");
    }

    #[tokio::test]
    async fn says_whether_the_api_or_the_move_failed() {
        let off = replay(&[None]).await;
        let failed = seek(&reqwest::Client::new(), &format!("{}/replay", off.uri()), 405, QUICK).await;
        assert!(matches!(failed, Err(Error::ApiOff)), "{failed:?}");
        let closed = seek(&reqwest::Client::new(), "http://127.0.0.1:9/replay", 405, QUICK).await;
        assert!(matches!(closed, Err(Error::NoApi)), "{closed:?}");

        let stuck = replay(&[Some(12.0)]).await;
        let failed = seek(&reqwest::Client::new(), &format!("{}/replay", stuck.uri()), 405, QUICK).await;
        assert!(matches!(failed, Err(Error::Seek)), "{failed:?}");
        assert_eq!(posted(&stuck).await.first().map(String::as_str), Some("/replay/playback"), "it was asked to move");
    }
}

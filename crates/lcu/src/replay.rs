//! Opens one of the player's replays and jumps to a moment in it. The client downloads and
//! launches the replay; the game's Replay API then seeks, and it answers only once the player has
//! set `EnableReplayApi=1` under `[General]` in the game's `game.cfg`.
//!
//! The endpoint shapes come from the client's own replay button and Riot's Replay API docs, and
//! have not yet been checked against a recording.

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::import::{Error, Rest};

/// The Replay API, on the game while a replay runs.
pub const REPLAY_API_URL: &str = "https://127.0.0.1:2999/replay";

/// The client asks for this with every replay request.
const COMPONENT: &str = "replay-button_match-history";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Opened {
    /// The replay is starting.
    Watching,
    /// The client is downloading it; it can be opened once that ends.
    Downloading,
    /// Too old, from another patch, or never recorded.
    Unavailable,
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

/// The id of the game the client is in or has just left. `None` outside a game.
///
/// # Errors
/// When the client cannot be reached.
pub async fn current_game_id(rest: &Rest) -> Result<Option<u64>, Error> {
    let response = rest.request(reqwest::Method::GET, "/lol-gameflow/v1/session").send().await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let session: Session = response.json().await?;
    Ok(Some(session.game_data.game_id).filter(|&id| id > 0))
}

/// Starts the replay of `game_id`, or its download when the client does not have it yet.
///
/// # Errors
/// When the client cannot be reached or refuses.
pub async fn open(rest: &Rest, game_id: u64) -> Result<Opened, Error> {
    use reqwest::Method;

    let metadata: Metadata = rest
        .request(Method::GET, &format!("/lol-replays/v1/metadata/{game_id}"))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let (action, opened) = match metadata.state.as_str() {
        "watch" => ("watch", Opened::Watching),
        "download" => ("download", Opened::Downloading),
        "downloading" | "checking" | "found" => return Ok(Opened::Downloading),
        _ => return Ok(Opened::Unavailable),
    };
    rest.request(Method::POST, &format!("/lol-replays/v1/rofls/{game_id}/{action}"))
        .json(&json!({ "componentType": COMPONENT }))
        .send()
        .await?
        .error_for_status()?;
    Ok(opened)
}

/// Moves the running replay to `seconds` and plays it.
///
/// # Errors
/// While no replay runs, or when the Replay API is off.
pub async fn seek(http: &reqwest::Client, base_url: &str, seconds: u32) -> Result<(), reqwest::Error> {
    http.post(format!("{base_url}/playback"))
        .json(&json!({ "time": seconds, "paused": false }))
        .send()
        .await?
        .error_for_status()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use wiremock::matchers::{body_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    async fn client(state: &str) -> (MockServer, Rest) {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/lol-replays/v1/metadata/42"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameId": 42, "state": state })))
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
    async fn watches_a_downloaded_replay_and_downloads_a_missing_one() {
        for (state, expected, action) in [
            ("watch", Opened::Watching, Some("/lol-replays/v1/rofls/42/watch")),
            ("download", Opened::Downloading, Some("/lol-replays/v1/rofls/42/download")),
            ("downloading", Opened::Downloading, None),
            ("missingOrExpired", Opened::Unavailable, None),
            ("incompatible", Opened::Unavailable, None),
        ] {
            let (server, rest) = client(state).await;
            Mock::given(method("POST"))
                .and(body_json(json!({ "componentType": COMPONENT })))
                .respond_with(ResponseTemplate::new(204))
                .mount(&server)
                .await;
            assert_eq!(open(&rest, 42).await.unwrap(), expected, "{state}");
            assert_eq!(posted(&server).await, action.into_iter().collect::<Vec<_>>(), "{state}");
        }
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

    #[tokio::test]
    async fn seeks_to_a_moment_and_plays() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/replay/playback"))
            .and(body_json(json!({ "time": 405, "paused": false })))
            .respond_with(ResponseTemplate::new(200))
            .expect(1)
            .mount(&server)
            .await;
        seek(&reqwest::Client::new(), &format!("{}/replay", server.uri()), 405).await.unwrap();
        assert!(seek(&reqwest::Client::new(), &format!("{}/off", server.uri()), 1).await.is_err());
    }
}

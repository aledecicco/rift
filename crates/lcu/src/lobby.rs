//! Queues the player for a game from Rift, as the client's own Play and Find Match buttons do.
//! Runs only on the player's click.
//!
//! The endpoint shapes come from the client's lobby screens and have not yet been checked against
//! a recording.

use rift_types::Role;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::import::{Error, Rest};

/// Ranked Solo/Duo, the queue Rift opens when the player is in no lobby.
pub const RANKED_SOLO: u16 = 420;

/// Where the player stands in the client, as far as queueing goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    /// Not in a lobby.
    Idle,
    Lobby,
    Searching,
    /// A match was found and waits for the player to accept it.
    ReadyCheck,
    /// The player accepted the match; the others may not have yet.
    Accepted,
    /// Champion select, and the screens after a game.
    Playing,
    /// From the loading screen until the game ends.
    InGame,
}

impl Phase {
    fn from_gameflow(phase: &str) -> Self {
        match phase {
            "Lobby" => Self::Lobby,
            "Matchmaking" => Self::Searching,
            "ReadyCheck" => Self::ReadyCheck,
            "GameStart" | "InProgress" | "Reconnect" => Self::InGame,
            "ChampSelect" | "WaitingForStats" | "PreEndOfGame" | "EndOfGame" => Self::Playing,
            _ => Self::Idle,
        }
    }
}

/// # Errors
/// When the client cannot be reached.
pub async fn phase(rest: &Rest) -> Result<Phase, Error> {
    let phase: String = rest
        .request(reqwest::Method::GET, "/lol-gameflow/v1/gameflow-phase")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    match Phase::from_gameflow(&phase) {
        Phase::ReadyCheck if accepted(rest).await => Ok(Phase::Accepted),
        other => Ok(other),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadyCheck {
    player_response: String,
}

/// Whether the player has accepted the match found. An unreadable answer counts as not yet.
async fn accepted(rest: &Rest) -> bool {
    let check = async {
        rest.request(reqwest::Method::GET, "/lol-matchmaking/v1/ready-check")
            .send()
            .await?
            .error_for_status()?
            .json::<ReadyCheck>()
            .await
    };
    check.await.is_ok_and(|c| c.player_response == "Accepted")
}

/// Accepts the match found, as the client's own Accept button does.
///
/// # Errors
/// When the client cannot be reached or no match waits.
pub async fn accept(rest: &Rest) -> Result<(), Error> {
    rest.request(reqwest::Method::POST, "/lol-matchmaking/v1/ready-check/accept").send().await?.error_for_status()?;
    Ok(())
}

/// Declines the match found, as the client's own Decline button does.
///
/// # Errors
/// When the client cannot be reached or no match waits.
pub async fn decline(rest: &Rest) -> Result<(), Error> {
    rest.request(reqwest::Method::POST, "/lol-matchmaking/v1/ready-check/decline").send().await?.error_for_status()?;
    Ok(())
}

#[derive(Deserialize)]
struct Lobby {
    #[serde(rename = "gameConfig")]
    game_config: GameConfig,
}

#[derive(Deserialize)]
struct GameConfig {
    #[serde(rename = "queueId")]
    queue_id: u16,
}

/// Starts the search, opening a lobby for `queue_id` first when the player is in none. In a
/// ranked queue the player's two roles are set when given; the client keeps its own otherwise.
///
/// # Errors
/// When the client cannot be reached or refuses, as when roles are missing for ranked.
pub async fn play(rest: &Rest, queue_id: u16, roles: Option<[Role; 2]>) -> Result<Phase, Error> {
    use reqwest::Method;

    match phase(rest).await? {
        Phase::Searching | Phase::ReadyCheck | Phase::Accepted | Phase::Playing | Phase::InGame => {
            return phase(rest).await;
        }
        Phase::Lobby => {}
        Phase::Idle => {
            rest.request(Method::POST, "/lol-lobby/v2/lobby")
                .json(&json!({ "queueId": queue_id }))
                .send()
                .await?
                .error_for_status()?;
        }
    }
    let lobby: Lobby =
        rest.request(Method::GET, "/lol-lobby/v2/lobby").send().await?.error_for_status()?.json().await?;
    if let (Some([first, second]), true) = (roles, is_ranked(lobby.game_config.queue_id)) {
        rest.request(Method::PUT, "/lol-lobby/v2/lobby/members/localMember/position-preferences")
            .json(&json!({ "firstPreference": first.as_str(), "secondPreference": second.as_str() }))
            .send()
            .await?
            .error_for_status()?;
    }
    rest.request(Method::POST, "/lol-lobby/v2/lobby/matchmaking/search").send().await?.error_for_status()?;
    Ok(Phase::Searching)
}

/// Stops the search and stays in the lobby.
///
/// # Errors
/// When the client cannot be reached.
pub async fn stop(rest: &Rest) -> Result<(), Error> {
    rest.request(reqwest::Method::DELETE, "/lol-lobby/v2/lobby/matchmaking/search").send().await?.error_for_status()?;
    Ok(())
}

/// Ranked Solo/Duo and Ranked Flex, where roles must be set.
const fn is_ranked(queue_id: u16) -> bool {
    matches!(queue_id, 420 | 440)
}

#[cfg(test)]
mod tests {
    use wiremock::matchers::{body_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    async fn client(gameflow: &str, lobby_queue: u16) -> (MockServer, Rest) {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/lol-gameflow/v1/gameflow-phase"))
            .respond_with(ResponseTemplate::new(200).set_body_json(gameflow))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-lobby/v2/lobby"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameConfig": { "queueId": lobby_queue } })))
            .mount(&server)
            .await;
        Mock::given(wiremock::matchers::any()).respond_with(ResponseTemplate::new(204)).mount(&server).await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        (server, rest)
    }

    async fn writes(server: &MockServer) -> Vec<String> {
        let requests = server.received_requests().await.unwrap();
        requests
            .iter()
            .filter(|r| r.method.as_str() != "GET")
            .map(|r| format!("{} {}", r.method, r.url.path()))
            .collect()
    }

    #[tokio::test]
    async fn opens_ranked_with_the_players_roles_then_searches() {
        let (server, rest) = client("None", RANKED_SOLO).await;
        Mock::given(method("PUT"))
            .and(body_json(json!({ "firstPreference": "JUNGLE", "secondPreference": "MIDDLE" })))
            .respond_with(ResponseTemplate::new(201))
            .with_priority(1)
            .expect(1)
            .mount(&server)
            .await;
        assert_eq!(play(&rest, RANKED_SOLO, Some([Role::Jungle, Role::Middle])).await.unwrap(), Phase::Searching);
        assert_eq!(
            writes(&server).await,
            [
                "POST /lol-lobby/v2/lobby",
                "PUT /lol-lobby/v2/lobby/members/localMember/position-preferences",
                "POST /lol-lobby/v2/lobby/matchmaking/search",
            ]
        );
    }

    #[tokio::test]
    async fn keeps_the_lobby_the_player_is_in_and_its_roles_outside_ranked() {
        let (server, rest) = client("Lobby", 400).await;
        play(&rest, RANKED_SOLO, Some([Role::Jungle, Role::Middle])).await.unwrap();
        assert_eq!(writes(&server).await, ["POST /lol-lobby/v2/lobby/matchmaking/search"]);
    }

    #[tokio::test]
    async fn does_nothing_while_already_searching_or_playing() {
        for (gameflow, expected) in [
            ("Matchmaking", Phase::Searching),
            ("ChampSelect", Phase::Playing),
            ("ReadyCheck", Phase::ReadyCheck),
            ("InProgress", Phase::InGame),
            ("GameStart", Phase::InGame),
            ("EndOfGame", Phase::Playing),
        ] {
            let (server, rest) = client(gameflow, RANKED_SOLO).await;
            assert_eq!(play(&rest, RANKED_SOLO, None).await.unwrap(), expected, "{gameflow}");
            assert_eq!(writes(&server).await, Vec::<String>::new(), "{gameflow}");
        }
    }

    #[tokio::test]
    async fn stops_a_search() {
        let (server, rest) = client("Matchmaking", RANKED_SOLO).await;
        stop(&rest).await.unwrap();
        assert_eq!(writes(&server).await, ["DELETE /lol-lobby/v2/lobby/matchmaking/search"]);
        assert_eq!(phase(&rest).await.unwrap(), Phase::Searching);
    }

    #[tokio::test]
    async fn accepts_and_declines_a_match_and_knows_once_accepted() {
        let (server, rest) = client("ReadyCheck", RANKED_SOLO).await;
        accept(&rest).await.unwrap();
        decline(&rest).await.unwrap();
        assert_eq!(
            writes(&server).await,
            ["POST /lol-matchmaking/v1/ready-check/accept", "POST /lol-matchmaking/v1/ready-check/decline"]
        );

        let (server, rest) = client("ReadyCheck", RANKED_SOLO).await;
        Mock::given(method("GET"))
            .and(path("/lol-matchmaking/v1/ready-check"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "playerResponse": "Accepted" })))
            .with_priority(1)
            .mount(&server)
            .await;
        assert_eq!(phase(&rest).await.unwrap(), Phase::Accepted);
    }
}

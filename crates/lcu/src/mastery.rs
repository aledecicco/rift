//! The champions the signed-in player plays, from their champion mastery. No Riot API key involved.

use serde::Deserialize;

use crate::import::{Error, Rest};

/// How many champions count as the player's own.
pub const POOL_SIZE: usize = 12;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Mastery {
    champion_id: u32,
    #[serde(default)]
    last_play_time: u64,
}

/// The player's most recently played champions, most recent first.
///
/// # Errors
/// When the client cannot be reached or answers something else.
pub async fn played_champions(rest: &Rest) -> Result<Vec<u32>, Error> {
    let mut masteries: Vec<Mastery> = rest
        .request(reqwest::Method::GET, "/lol-champion-mastery/v1/local-player/champion-mastery")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    masteries.retain(|m| m.last_play_time > 0);
    masteries.sort_by_key(|m| std::cmp::Reverse(m.last_play_time));
    Ok(masteries.into_iter().take(POOL_SIZE).map(|m| m.champion_id).collect())
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::{header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    #[tokio::test]
    async fn lists_recently_played_champions_first() {
        let server = MockServer::start().await;
        let mut masteries: Vec<_> = (1..=20_u64)
            .map(|id| json!({ "championId": id, "championPoints": 1000 * id, "lastPlayTime": 1_700_000_000_000_u64 + id }))
            .collect();
        masteries.push(json!({ "championId": 99, "championPoints": 999_999, "lastPlayTime": 0 }));
        Mock::given(method("GET"))
            .and(path("/lol-champion-mastery/v1/local-player/champion-mastery"))
            .and(header("Authorization", "Basic x"))
            .respond_with(ResponseTemplate::new(200).set_body_json(masteries))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();

        let pool = played_champions(&rest).await.unwrap();

        assert_eq!(pool, (9..=20).rev().collect::<Vec<u32>>(), "the 12 most recent, never-played ones left out");
    }

    #[tokio::test]
    async fn a_client_error_is_reported() {
        let server = MockServer::start().await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        assert!(played_champions(&rest).await.is_err());
    }
}

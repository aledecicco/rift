//! The signed-in player's own card: Riot ID, level, icon and Solo/Duo rank, as the client shows them.
//!
//! Both endpoints are the client's own and need no Riot API key. Their shapes follow the client's
//! documented JSON and have not yet been checked against a recording.

use std::collections::HashMap;

use rift_types::{RiotId, Tier};
use serde::{Deserialize, Serialize};

use crate::import::{Error, Rest};

/// What the home screen shows about the player.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Card {
    /// Riot's id for the account, the same on every computer. Empty when the client gives none.
    #[serde(default)]
    pub puuid: String,
    pub riot_id: RiotId,
    pub level: u32,
    pub profile_icon: u32,
    /// `None` while unranked in Solo/Duo this season.
    pub solo: Option<Standing>,
}

/// A rank in one queue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Standing {
    pub tier: Tier,
    /// 1 to 4, 1 the highest. Always 1 from Master up.
    pub division: u8,
    pub league_points: u16,
    pub wins: u32,
    pub losses: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Summoner {
    #[serde(default)]
    puuid: String,
    game_name: String,
    tag_line: String,
    #[serde(rename = "summonerLevel")]
    level: u32,
    profile_icon_id: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ranked {
    #[serde(default)]
    queue_map: HashMap<String, Queue>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Queue {
    #[serde(default)]
    tier: String,
    #[serde(default)]
    division: String,
    #[serde(default)]
    league_points: u16,
    #[serde(default)]
    wins: u32,
    #[serde(default)]
    losses: u32,
}

impl Queue {
    fn standing(&self) -> Option<Standing> {
        let tier: Tier = serde_json::from_value(self.tier.to_uppercase().into()).ok()?;
        let division = match self.division.as_str() {
            "I" => 1,
            "II" => 2,
            "III" => 3,
            "IV" => 4,
            _ if !tier.has_divisions() => 1,
            _ => return None,
        };
        Some(Standing { tier, division, league_points: self.league_points, wins: self.wins, losses: self.losses })
    }
}

/// `None` before sign-in, when the client knows no Riot ID yet.
///
/// # Errors
/// When the client cannot be reached.
pub async fn card(rest: &Rest) -> Result<Option<Card>, Error> {
    use reqwest::Method;

    let summoner: Summoner =
        rest.request(Method::GET, "/lol-summoner/v1/current-summoner").send().await?.error_for_status()?.json().await?;
    if summoner.game_name.is_empty() {
        return Ok(None);
    }
    let ranked: Ranked = rest
        .request(Method::GET, "/lol-ranked/v1/current-ranked-stats")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(Some(Card {
        puuid: summoner.puuid,
        riot_id: RiotId { game_name: summoner.game_name, tag_line: summoner.tag_line },
        level: summoner.level,
        profile_icon: summoner.profile_icon_id,
        solo: ranked.queue_map.get("RANKED_SOLO_5x5").and_then(Queue::standing),
    }))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    async fn client(summoner: Value, ranked: Value) -> (MockServer, Rest) {
        let server = MockServer::start().await;
        Mock::given(path("/lol-summoner/v1/current-summoner"))
            .respond_with(ResponseTemplate::new(200).set_body_json(summoner))
            .mount(&server)
            .await;
        Mock::given(path("/lol-ranked/v1/current-ranked-stats"))
            .respond_with(ResponseTemplate::new(200).set_body_json(ranked))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        (server, rest)
    }

    fn summoner(name: &str) -> Value {
        json!({ "gameName": name, "tagLine": "EUW", "summonerLevel": 287, "profileIconId": 5367, "puuid": "p" })
    }

    fn queue(tier: &str, division: &str) -> Value {
        json!({ "queueMap": { "RANKED_SOLO_5x5": {
            "tier": tier, "division": division, "leaguePoints": 64, "wins": 88, "losses": 79
        } } })
    }

    #[tokio::test]
    async fn reads_the_riot_id_and_solo_rank() {
        let (_server, rest) = client(summoner("Fennec"), queue("EMERALD", "II")).await;
        let card = card(&rest).await.unwrap().unwrap();
        assert_eq!(card.riot_id, RiotId { game_name: "Fennec".into(), tag_line: "EUW".into() });
        assert_eq!((card.level, card.profile_icon), (287, 5367));
        assert_eq!(
            card.solo,
            Some(Standing { tier: Tier::Emerald, division: 2, league_points: 64, wins: 88, losses: 79 })
        );
    }

    #[tokio::test]
    async fn reads_every_division_and_the_apex_tiers() {
        for (tier, division, expected) in
            [("IRON", "IV", 4), ("GOLD", "III", 3), ("DIAMOND", "I", 1), ("MASTER", "NA", 1), ("CHALLENGER", "", 1)]
        {
            let (_server, rest) = client(summoner("Fennec"), queue(tier, division)).await;
            let solo = card(&rest).await.unwrap().unwrap().solo.unwrap();
            assert_eq!(solo.division, expected, "{tier} {division}");
        }
    }

    #[tokio::test]
    async fn is_unranked_without_a_placed_solo_queue() {
        for ranked in [json!({}), queue("", "NA"), queue("NONE", "NA"), queue("GOLD", "NA")] {
            let (_server, rest) = client(summoner("Fennec"), ranked.clone()).await;
            assert_eq!(card(&rest).await.unwrap().unwrap().solo, None, "{ranked}");
        }
    }

    #[tokio::test]
    async fn is_unknown_before_sign_in() {
        let (_server, rest) = client(summoner(""), queue("GOLD", "I")).await;
        assert_eq!(card(&rest).await.unwrap(), None);
    }
}

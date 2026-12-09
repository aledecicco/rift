//! Who is signed in to the client, so Rift can ask Riot for the player's own games.
//!
//! The platform endpoint's shape comes from the client's login data and has not yet been checked
//! against a recording.

use rift_types::Region;
use serde::{Deserialize, Serialize};

use crate::import::{Error, Rest};

/// The signed-in player.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Identity {
    pub puuid: String,
    /// The platform the account plays on, such as `EUW1`.
    pub region: Region,
}

#[derive(Deserialize)]
struct Summoner {
    puuid: String,
}

/// `None` when the client cannot tell, as before sign-in.
///
/// # Errors
/// When the client cannot be reached.
pub async fn me(rest: &Rest) -> Result<Option<Identity>, Error> {
    use reqwest::Method;

    let summoner: Summoner =
        rest.request(Method::GET, "/lol-summoner/v1/current-summoner").send().await?.error_for_status()?.json().await?;
    let platform: String = rest
        .request(Method::GET, "/lol-platform-config/v1/namespaces/LoginDataPacket/platformId")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let region = serde_json::from_value(platform.to_uppercase().into()).ok();
    Ok(region.filter(|_| !summoner.puuid.is_empty()).map(|region| Identity { puuid: summoner.puuid, region }))
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    async fn client(puuid: &str, platform: &str) -> (MockServer, Rest) {
        let server = MockServer::start().await;
        Mock::given(path("/lol-summoner/v1/current-summoner"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "puuid": puuid, "summonerId": 7 })))
            .mount(&server)
            .await;
        Mock::given(path("/lol-platform-config/v1/namespaces/LoginDataPacket/platformId"))
            .respond_with(ResponseTemplate::new(200).set_body_json(platform))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        (server, rest)
    }

    #[tokio::test]
    async fn reads_the_players_puuid_and_platform() {
        let (_server, rest) = client("puuid-me", "euw1").await;
        let me = me(&rest).await.unwrap();
        assert_eq!(me, Some(Identity { puuid: "puuid-me".into(), region: Region::Euw1 }));
    }

    #[tokio::test]
    async fn is_unknown_before_sign_in_or_on_a_platform_rift_does_not_know() {
        for (puuid, platform) in [("", "EUW1"), ("puuid-me", "PBE1")] {
            let (_server, rest) = client(puuid, platform).await;
            assert_eq!(me(&rest).await.unwrap(), None, "{puuid:?} on {platform}");
        }
    }
}

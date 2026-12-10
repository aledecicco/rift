//! Who is signed in to the client, so Rift can ask Riot for the player's own games.
//!
//! The platform comes from whichever of three client endpoints answers. On a real client (checked
//! on 2026-12-10) the login data's namespace was gone (404), and the Riot Client's region-locale
//! and the chat profile both named the platform.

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
    if summoner.puuid.is_empty() {
        return Ok(None);
    }
    Ok(platform(rest).await.map(|region| Identity { puuid: summoner.puuid, region }))
}

/// The platform the client is signed in to. Clients differ in which of these answers, so each is
/// asked in turn: the login data's platform, the Riot Client's region, then the chat profile's.
pub async fn platform(rest: &Rest) -> Option<Region> {
    let read = |path: &'static str, field: Option<&'static str>| async move {
        let value: serde_json::Value =
            rest.request(reqwest::Method::GET, path).send().await.ok()?.error_for_status().ok()?.json().await.ok()?;
        let name = match field {
            Some(field) => value.get(field)?.as_str()?.to_owned(),
            None => value.as_str()?.to_owned(),
        };
        serde_json::from_value::<Region>(name.to_uppercase().into()).ok()
    };
    if let Some(region) = read("/lol-platform-config/v1/namespaces/LoginDataPacket/platformId", None).await {
        return Some(region);
    }
    if let Some(region) = read("/riotclient/region-locale", Some("region")).await {
        return Some(region);
    }
    read("/lol-chat/v1/me", Some("platformId")).await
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
    async fn asks_the_riot_client_then_chat_when_the_login_data_does_not_say() {
        for (path_, body, expected) in [
            (
                "/riotclient/region-locale",
                json!({ "locale": "es_AR", "region": "LA2", "webRegion": "las" }),
                Region::La2,
            ),
            ("/lol-chat/v1/me", json!({ "platformId": "br1", "gameName": "x" }), Region::Br1),
        ] {
            let server = MockServer::start().await;
            Mock::given(path("/lol-summoner/v1/current-summoner"))
                .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "puuid": "puuid-me" })))
                .mount(&server)
                .await;
            Mock::given(path(path_)).respond_with(ResponseTemplate::new(200).set_body_json(body)).mount(&server).await;
            let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
            assert_eq!(me(&rest).await.unwrap().map(|me| me.region), Some(expected), "{path_}");
        }
    }

    #[tokio::test]
    async fn is_unknown_before_sign_in_or_on_a_platform_rift_does_not_know() {
        for (puuid, platform) in [("", "EUW1"), ("puuid-me", "PBE1")] {
            let (_server, rest) = client(puuid, platform).await;
            assert_eq!(me(&rest).await.unwrap(), None, "{puuid:?} on {platform}");
        }
    }
}

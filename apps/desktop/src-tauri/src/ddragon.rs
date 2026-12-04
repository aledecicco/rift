//! Static game data from Data Dragon, fetched once per app run.

use std::collections::HashMap;

use rift_types::{ChampionId, Patch};
use serde::{Deserialize, Serialize};

use crate::Error;

pub const BASE_URL: &str = "https://ddragon.leagueoflegends.com";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Catalog {
    /// Full Data Dragon version, e.g. `16.23.1`. The UI builds image URLs from it.
    pub version: String,
    pub patch: Patch,
    pub champions: Vec<ChampionSummary>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ChampionSummary {
    pub id: ChampionId,
    /// Data Dragon's string id, e.g. `MonkeyKing`. Names image files.
    pub slug: String,
    pub name: String,
    pub title: String,
}

#[derive(Deserialize)]
struct ChampionFile {
    data: HashMap<String, RawChampion>,
}

#[derive(Deserialize)]
struct RawChampion {
    id: String,
    key: String,
    name: String,
    title: String,
}

pub async fn fetch_catalog(http: &reqwest::Client, base_url: &str) -> Result<Catalog, Error> {
    let versions: Vec<String> =
        http.get(format!("{base_url}/api/versions.json")).send().await?.error_for_status()?.json().await?;
    let version = versions.into_iter().next().ok_or(Error::Malformed("versions.json is empty"))?;
    let patch = Patch::from_ddragon_version(&version).ok_or(Error::Malformed("unexpected version format"))?;

    let file: ChampionFile = http
        .get(format!("{base_url}/cdn/{version}/data/en_US/champion.json"))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let mut champions = file
        .data
        .into_values()
        .map(|c| {
            let key = c.key.parse().map_err(|_| Error::Malformed("champion key is not a number"))?;
            Ok(ChampionSummary { id: ChampionId(key), slug: c.id, name: c.name, title: c.title })
        })
        .collect::<Result<Vec<_>, Error>>()?;
    champions.sort_by(|a, b| a.name.cmp(&b.name));

    Ok(Catalog { version, patch, champions })
}

#[cfg(test)]
pub mod tests {
    use serde_json::json;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    /// Serves a two-champion Data Dragon at patch 16.23.1.
    pub async fn fake_ddragon() -> MockServer {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/versions.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!(["16.23.1", "16.22.1"])))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/cdn/16.23.1/data/en_US/champion.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "data": {
                    "MonkeyKing": { "id": "MonkeyKing", "key": "62", "name": "Wukong", "title": "the Monkey King" },
                    "Ahri": { "id": "Ahri", "key": "103", "name": "Ahri", "title": "the Nine-Tailed Fox" }
                }
            })))
            .mount(&server)
            .await;
        server
    }

    async fn serve_versions(body: serde_json::Value) -> MockServer {
        let server = MockServer::start().await;
        Mock::given(path("/api/versions.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .mount(&server)
            .await;
        server
    }

    #[tokio::test]
    async fn builds_sorted_catalog_from_latest_version() {
        let server = fake_ddragon().await;
        let catalog = fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap();

        assert_eq!(catalog.version, "16.23.1");
        assert_eq!(catalog.patch.as_str(), "16.23");
        assert_eq!(
            catalog.champions,
            vec![
                ChampionSummary {
                    id: ChampionId(103),
                    slug: "Ahri".into(),
                    name: "Ahri".into(),
                    title: "the Nine-Tailed Fox".into()
                },
                ChampionSummary {
                    id: ChampionId(62),
                    slug: "MonkeyKing".into(),
                    name: "Wukong".into(),
                    title: "the Monkey King".into()
                },
            ]
        );
    }

    #[tokio::test]
    async fn rejects_empty_version_list() {
        let server = serve_versions(json!([])).await;
        let err = fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap_err();
        assert!(matches!(err, Error::Malformed("versions.json is empty")));
    }

    #[tokio::test]
    async fn rejects_unknown_version_format() {
        let server = serve_versions(json!(["lolpatch_7.20"])).await;
        let err = fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap_err();
        assert!(matches!(err, Error::Malformed("unexpected version format")));
    }

    #[tokio::test]
    async fn rejects_non_numeric_champion_key() {
        let server = serve_versions(json!(["16.23.1"])).await;
        Mock::given(path("/cdn/16.23.1/data/en_US/champion.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "data": { "Ahri": { "id": "Ahri", "key": "Ahri", "name": "Ahri", "title": "" } }
            })))
            .mount(&server)
            .await;
        let err = fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap_err();
        assert!(matches!(err, Error::Malformed("champion key is not a number")));
    }

    #[tokio::test]
    async fn surfaces_http_errors() {
        let server = MockServer::start().await;
        Mock::given(path("/api/versions.json")).respond_with(ResponseTemplate::new(503)).mount(&server).await;
        let err = fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap_err();
        assert!(matches!(err, Error::Http(_)));
    }
}

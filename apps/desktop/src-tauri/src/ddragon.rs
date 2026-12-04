//! Static game data from Data Dragon, fetched once per app run.

use std::collections::HashMap;

use rift_types::{Ability, ChampionId, Patch};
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

/// One champion's kit, as its page shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ChampionDetail {
    pub id: ChampionId,
    pub slug: String,
    pub name: String,
    pub title: String,
    pub tags: Vec<String>,
    pub blurb: String,
    /// What the champion's spells cost, e.g. `Mana`, `Energy`, or `None`.
    pub resource: String,
    pub passive: Passive,
    pub spells: Vec<Spell>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Passive {
    pub name: String,
    pub description: String,
    /// File name under `img/passive/`.
    pub image: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Spell {
    pub key: Ability,
    pub name: String,
    pub description: String,
    /// Per rank, e.g. `7` or `16/14/12/10/8`.
    pub cooldown: String,
    /// Per rank, absent when the spell is free.
    pub cost: Option<String>,
    pub range: Option<String>,
    /// File name under `img/spell/`.
    pub image: String,
}

#[derive(Deserialize)]
struct DetailFile {
    data: HashMap<String, RawDetail>,
}

#[derive(Deserialize)]
struct RawDetail {
    id: String,
    key: String,
    name: String,
    title: String,
    tags: Vec<String>,
    blurb: String,
    partype: String,
    passive: RawPassive,
    spells: Vec<RawSpell>,
}

#[derive(Deserialize)]
struct RawPassive {
    name: String,
    description: String,
    image: RawImage,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSpell {
    name: String,
    description: String,
    cooldown_burn: String,
    cost_burn: String,
    range_burn: String,
    image: RawImage,
}

#[derive(Deserialize)]
struct RawImage {
    full: String,
}

const SPELL_KEYS: [Ability; 4] = [Ability::Q, Ability::W, Ability::E, Ability::R];

pub async fn fetch_champion(
    http: &reqwest::Client,
    base_url: &str,
    version: &str,
    slug: &str,
) -> Result<ChampionDetail, Error> {
    let file: DetailFile = http
        .get(format!("{base_url}/cdn/{version}/data/en_US/champion/{slug}.json"))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let raw = file.data.into_values().next().ok_or(Error::Malformed("champion file has no champion"))?;
    if raw.spells.len() != SPELL_KEYS.len() {
        return Err(Error::Malformed("champion does not have four spells"));
    }
    let id = raw.key.parse().map_err(|_| Error::Malformed("champion key is not a number"))?;

    Ok(ChampionDetail {
        id: ChampionId(id),
        slug: raw.id,
        name: raw.name,
        title: raw.title,
        tags: raw.tags,
        blurb: plain_text(&raw.blurb),
        resource: raw.partype,
        passive: Passive {
            name: raw.passive.name,
            description: plain_text(&raw.passive.description),
            image: raw.passive.image.full,
        },
        spells: SPELL_KEYS
            .into_iter()
            .zip(raw.spells)
            .map(|(key, s)| Spell {
                key,
                name: s.name,
                description: plain_text(&s.description),
                cooldown: s.cooldown_burn,
                cost: Some(s.cost_burn).filter(|c| c != "0"),
                range: Some(s.range_burn).filter(|r| r != "self" && r != "0"),
                image: s.image.full,
            })
            .collect(),
    })
}

/// Data Dragon text carries markup such as `<br>` and `<magicDamage>`. Keeps line breaks, drops the rest.
fn plain_text(markup: &str) -> String {
    let mut out = String::with_capacity(markup.len());
    let mut rest = markup;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start..].find('>') else {
            rest = &rest[start..];
            break;
        };
        let tag = &rest[start + 1..start + end];
        if tag.trim_end_matches('/').trim().eq_ignore_ascii_case("br") {
            out.push('\n');
        }
        rest = &rest[start + end + 1..];
    }
    out.push_str(rest);
    out.lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_owned()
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

    pub fn ahri_file(spells: usize) -> serde_json::Value {
        let spell = |n: usize| {
            json!({
                "id": format!("AhriSpell{n}"), "name": format!("Spell {n}"),
                "description": "Deals <magicDamage>magic damage</magicDamage>.<br><br>Then   returns.",
                "cooldownBurn": "7", "costBurn": if n == 3 { "0" } else { "55/65/75" }, "rangeBurn": if n == 3 { "self" } else { "970" },
                "image": { "full": format!("Ahri{n}.png") }
            })
        };
        json!({ "data": { "Ahri": {
            "id": "Ahri", "key": "103", "name": "Ahri", "title": "the Nine-Tailed Fox",
            "tags": ["Mage", "Assassin"], "blurb": "A fox-like <i>vastaya</i>.", "partype": "Mana",
            "passive": { "name": "Essence Theft", "description": "Heals.<br/>More on takedowns.", "image": { "full": "Ahri_P.png" } },
            "spells": (0..spells).map(spell).collect::<Vec<_>>()
        }}})
    }

    async fn serve_champion(body: serde_json::Value) -> MockServer {
        let server = MockServer::start().await;
        Mock::given(path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .mount(&server)
            .await;
        server
    }

    #[tokio::test]
    async fn builds_a_champion_kit_with_plain_text() {
        let server = serve_champion(ahri_file(4)).await;
        let ahri = fetch_champion(&reqwest::Client::new(), &server.uri(), "16.23.1", "Ahri").await.unwrap();

        assert_eq!(ahri.id, ChampionId(103));
        assert_eq!(ahri.blurb, "A fox-like vastaya.");
        assert_eq!(ahri.resource, "Mana");
        assert_eq!(
            ahri.passive,
            Passive {
                name: "Essence Theft".into(),
                description: "Heals.\nMore on takedowns.".into(),
                image: "Ahri_P.png".into()
            }
        );
        assert_eq!(
            ahri.spells.iter().map(|s| s.key).collect::<Vec<_>>(),
            [Ability::Q, Ability::W, Ability::E, Ability::R]
        );
        assert_eq!(ahri.spells[0].description, "Deals magic damage.\n\nThen returns.");
        assert_eq!(ahri.spells[0].cost.as_deref(), Some("55/65/75"));
        assert_eq!(ahri.spells[0].range.as_deref(), Some("970"));
        assert_eq!(ahri.spells[3].cost, None);
        assert_eq!(ahri.spells[3].range, None);
    }

    #[tokio::test]
    async fn rejects_a_kit_without_four_spells() {
        let server = serve_champion(ahri_file(3)).await;
        let err = fetch_champion(&reqwest::Client::new(), &server.uri(), "16.23.1", "Ahri").await.unwrap_err();
        assert!(matches!(err, Error::Malformed("champion does not have four spells")));
    }

    #[tokio::test]
    async fn rejects_an_empty_champion_file() {
        let server = serve_champion(json!({ "data": {} })).await;
        let err = fetch_champion(&reqwest::Client::new(), &server.uri(), "16.23.1", "Ahri").await.unwrap_err();
        assert!(matches!(err, Error::Malformed("champion file has no champion")));
    }

    #[test]
    fn plain_text_keeps_breaks_and_drops_markup() {
        assert_eq!(plain_text("a<br>b<BR />c"), "a\nb\nc");
        assert_eq!(plain_text("<status>Stun</status> for 1s"), "Stun for 1s");
        assert_eq!(plain_text("unclosed <tag"), "unclosed <tag");
        assert_eq!(plain_text("  spaced   out  "), "spaced out");
    }

    #[tokio::test]
    async fn surfaces_http_errors() {
        let server = MockServer::start().await;
        Mock::given(path("/api/versions.json")).respond_with(ResponseTemplate::new(503)).mount(&server).await;
        let err = fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap_err();
        assert!(matches!(err, Error::Http(_)));
    }
}

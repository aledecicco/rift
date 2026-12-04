//! Which items count toward a build, from the patch's Data Dragon. The crawler keeps purchases of
//! these, in order, and drops components and consumables.

use std::collections::{HashMap, HashSet};

use serde::Deserialize;

pub const BASE_URL: &str = "https://ddragon.leagueoflegends.com";
/// Item ids above this are mode-specific copies of base items.
const LAST_BASE_ITEM_ID: u32 = 9_999;
const SUMMONERS_RIFT: &str = "11";
/// The cheapest finished item that counts as a legendary.
const LEGENDARY_GOLD: u32 = 2_500;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ItemKinds {
    /// Finished items worth 2,500 gold or more, boots aside.
    pub legendary: HashSet<u32>,
    /// Tier two boots, the ones built from Boots.
    pub boots: HashSet<u32>,
}

impl ItemKinds {
    pub fn is_core(&self, id: u32) -> bool {
        self.legendary.contains(&id) || self.boots.contains(&id)
    }
}

#[derive(Deserialize)]
struct ItemFile {
    data: HashMap<String, RawItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawItem {
    gold: Gold,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    into: Vec<String>,
    depth: Option<u8>,
    #[serde(default)]
    maps: HashMap<String, bool>,
    required_champion: Option<String>,
    required_ally: Option<String>,
    in_store: Option<bool>,
}

#[derive(Deserialize)]
struct Gold {
    total: u32,
    purchasable: bool,
}

/// The newest Data Dragon version, such as `16.23.1`.
///
/// # Errors
/// When Data Dragon cannot be reached or answers something else.
pub async fn latest_version(http: &reqwest::Client, base: &str) -> Result<String, reqwest::Error> {
    let versions: Vec<String> =
        http.get(format!("{base}/api/versions.json")).send().await?.error_for_status()?.json().await?;
    Ok(versions.into_iter().next().unwrap_or_default())
}

/// # Errors
/// When Data Dragon cannot be reached or answers something else.
pub async fn item_kinds(http: &reqwest::Client, base: &str, version: &str) -> Result<ItemKinds, reqwest::Error> {
    let file: ItemFile =
        http.get(format!("{base}/cdn/{version}/data/en_US/item.json")).send().await?.error_for_status()?.json().await?;
    let mut kinds = ItemKinds::default();
    for (id, item) in file.data {
        let Some(id) = id.parse::<u32>().ok().filter(|&id| id <= LAST_BASE_ITEM_ID) else { continue };
        let in_store = item.gold.purchasable
            && item.maps.get(SUMMONERS_RIFT).copied().unwrap_or(false)
            && item.required_champion.is_none()
            && item.required_ally.is_none()
            && item.in_store != Some(false);
        if !in_store {
            continue;
        }
        // Tier two boots still build into tier three, so they count whatever they build into.
        if item.tags.iter().any(|t| t == "Boots") {
            if item.depth == Some(2) {
                kinds.boots.insert(id);
            }
        } else if item.into.is_empty()
            && item.gold.total >= LEGENDARY_GOLD
            && !item.tags.iter().any(|t| t == "Consumable")
        {
            kinds.legendary.insert(id);
        }
    }
    Ok(kinds)
}

#[cfg(test)]
pub mod tests {
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    /// Data Dragon with the desktop app's recorded 16.23.1 items.
    pub async fn fake_ddragon() -> MockServer {
        let server = MockServer::start().await;
        let items = format!("{}/../desktop/src-tauri/fixtures/ddragon/item.json", env!("CARGO_MANIFEST_DIR"));
        Mock::given(path("/api/versions.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(["16.23.1", "16.22.1"]))
            .mount(&server)
            .await;
        Mock::given(path("/cdn/16.23.1/data/en_US/item.json"))
            .respond_with(ResponseTemplate::new(200).set_body_raw(std::fs::read(items).unwrap(), "application/json"))
            .mount(&server)
            .await;
        server
    }

    pub async fn kinds() -> ItemKinds {
        let server = fake_ddragon().await;
        item_kinds(&reqwest::Client::new(), &server.uri(), "16.23.1").await.unwrap()
    }

    #[tokio::test]
    async fn sorts_legendaries_and_upgraded_boots_from_the_rest() {
        let server = fake_ddragon().await;
        let http = reqwest::Client::new();

        assert_eq!(latest_version(&http, &server.uri()).await.unwrap(), "16.23.1");
        let kinds = item_kinds(&http, &server.uri(), "16.23.1").await.unwrap();

        assert!(kinds.legendary.contains(&3089), "Rabadon's Deathcap");
        assert!(kinds.boots.contains(&3020), "Sorcerer's Shoes");
        for not_core in [1001, 1056, 2003, 3340, 1026] {
            assert!(!kinds.is_core(not_core), "{not_core}: basic boots, starters, potions, trinkets, components");
        }
    }
}

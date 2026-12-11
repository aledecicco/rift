//! What a patch changed about ability damage, shields and healing, which Data Dragon does not carry: each champion's
//! abilities read from the game's own files (as `CommunityDragon` unpacks them) on both patches,
//! and compared rank by rank.

use std::collections::HashMap;
use std::sync::Arc;

use futures_util::{StreamExt, stream};
use rift_model::kit::{Part, by_rank};
use rift_model::{Kit, Stats};
use rift_types::{Ability, AbilityChange, ChampionId, Patch, PatchPair};
use serde::Deserialize;
use tokio::sync::{Mutex, OnceCell};

pub const CDRAGON_URL: &str = "https://raw.communitydragon.org";
/// Character files read at once.
const AT_ONCE: usize = 12;
const ABILITIES: [Ability; 4] = [Ability::Q, Ability::W, Ability::E, Ability::R];
/// The level a formula that grows with level is read at.
const LEVEL: u8 = 18;

/// Where the files are read, and what was already compared.
#[derive(Debug)]
pub struct Kits {
    pub http: reqwest::Client,
    pub ddragon_url: String,
    pub cdragon_url: String,
    found: Mutex<HashMap<PatchPair, Arc<OnceCell<Vec<AbilityChange>>>>>,
}

#[derive(Deserialize)]
struct ChampionFile {
    data: HashMap<String, RawChampion>,
}

#[derive(Deserialize)]
struct RawChampion {
    key: String,
    spells: Vec<RawSpell>,
}

#[derive(Deserialize)]
struct RawSpell {
    #[serde(default)]
    tooltip: String,
    maxrank: u8,
}

/// What each number is read with: nothing but the ability's own amount, then what 100 of each
/// stat an ability can scale with adds to it, and 1,000 health.
fn readings() -> [(&'static str, Stats); 6] {
    let none = Stats::default();
    [
        ("", none),
        (" per 100 ability power", Stats { ability_power: 100.0, ..none }),
        (" per 100 attack damage", Stats { attack_damage: 100.0, ..none }),
        (" per 100 armor", Stats { armor: 100.0, ..none }),
        (" per 100 magic resist", Stats { magic_resist: 100.0, ..none }),
        (" per 1000 health", Stats { health: 1_000.0, ..none }),
    ]
}

/// The amounts of an ability a patch can change: the damage its tooltip states first, its shield
/// and its healing.
fn amounts(ability: &rift_model::kit::Ability) -> [(&'static str, Option<&Part>); 3] {
    [
        ("damage", ability.hit.as_ref().map(|(_, part)| part)),
        ("shield", ability.shield.as_ref()),
        ("heal", ability.heal.as_ref()),
    ]
}

/// The numbers of one champion's abilities that differ between two kits.
fn compare(champion: ChampionId, ranks: &[u8], before: &Kit, after: &Kit) -> Vec<AbilityChange> {
    let none = Stats::default();
    let mut changes = Vec::new();
    for (slot, ability) in ABILITIES.into_iter().enumerate() {
        let ranks = ranks.get(slot).copied().unwrap_or(0);
        let both = amounts(&before.abilities[slot]).into_iter().zip(amounts(&after.abilities[slot]));
        for ((amount, old), (_, new)) in both {
            let (Some(old), Some(new)) = (old, new) else { continue };
            let read = |part: &Part, with: &Stats| by_rank(part, ranks, LEVEL, &none, with);
            let (bare_before, bare_after) = (read(old, &none), read(new, &none));
            for (per, with) in readings() {
                let (mut was, mut is) = (read(old, &with), read(new, &with));
                if !per.is_empty() {
                    // What the stat adds on top of the ability's own amount.
                    was.iter_mut().zip(&bare_before).for_each(|(v, bare)| *v -= bare);
                    is.iter_mut().zip(&bare_after).for_each(|(v, bare)| *v -= bare);
                }
                if was.iter().zip(&is).any(|(a, b)| (a - b).abs() > 1e-6) {
                    changes.push(AbilityChange {
                        champion,
                        ability,
                        what: format!("{amount}{per}"),
                        before: was,
                        after: is,
                    });
                }
            }
        }
    }
    changes
}

impl Kits {
    pub fn new(http: reqwest::Client, ddragon_url: String, cdragon_url: String) -> Self {
        Self { http, ddragon_url, cdragon_url, found: Mutex::default() }
    }

    /// What `pair.to` changed about ability damage since `pair.from`, compared once.
    pub async fn changes(&self, pair: &PatchPair) -> Result<Vec<AbilityChange>, reqwest::Error> {
        let cell = Arc::clone(self.found.lock().await.entry(pair.clone()).or_default());
        cell.get_or_try_init(|| self.compare(pair)).await.cloned()
    }

    async fn kit(&self, patch: &Patch, slug: &str, tooltips: &[String]) -> Option<Kit> {
        let name = slug.to_lowercase();
        let url = format!("{}/{}/game/data/characters/{name}/{name}.bin.json", self.cdragon_url, patch.as_str());
        let file = self.http.get(url).send().await.ok()?.error_for_status().ok()?.json().await.ok()?;
        Kit::read(&file, tooltips)
    }

    /// One champion's changes; `None` when its files cannot be read on both patches, as for a
    /// new champion.
    async fn champion(
        &self,
        pair: PatchPair,
        slug: String,
        id: ChampionId,
        tooltips: Vec<String>,
        ranks: Vec<u8>,
    ) -> Option<Vec<AbilityChange>> {
        let (before, after) =
            tokio::join!(self.kit(&pair.from, &slug, &tooltips), self.kit(&pair.to, &slug, &tooltips));
        Some(compare(id, &ranks, &before?, &after?))
    }

    async fn compare(&self, pair: &PatchPair) -> Result<Vec<AbilityChange>, reqwest::Error> {
        let versions: Vec<String> =
            self.http.get(format!("{}/api/versions.json", self.ddragon_url)).send().await?.json().await?;
        let prefix = format!("{}.", pair.to.as_str());
        let Some(version) = versions.iter().find(|v| v.starts_with(&prefix)) else { return Ok(vec![]) };
        let file: ChampionFile = self
            .http
            .get(format!("{}/cdn/{version}/data/en_US/championFull.json", self.ddragon_url))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let jobs: Vec<_> = file
            .data
            .into_iter()
            .filter_map(|(slug, champion)| {
                let id = ChampionId(champion.key.parse().ok()?);
                let tooltips = champion.spells.iter().map(|s| s.tooltip.clone()).collect();
                let ranks = champion.spells.iter().map(|s| s.maxrank).collect();
                Some(self.champion(pair.clone(), slug, id, tooltips, ranks))
            })
            .collect();
        let mut changes: Vec<AbilityChange> =
            stream::iter(jobs).buffer_unordered(AT_ONCE).filter_map(|found| async move { found }).concat().await;
        changes.sort_by_key(|c| (c.champion, c.ability as u8));
        Ok(changes)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn fixture(name: &str) -> Value {
        let path = format!("{}/../../crates/rift-model/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    #[tokio::test]
    async fn tells_the_ability_damage_a_patch_changed_and_compares_once() {
        let server = MockServer::start().await;
        let tooltips = fixture("tooltips.json");
        let spells = |champion: &str| -> Vec<Value> {
            let ranks = [5, 5, 5, 3];
            tooltips[champion]
                .as_array()
                .unwrap()
                .iter()
                .zip(ranks)
                .map(|(t, r)| json!({ "tooltip": t, "maxrank": r }))
                .collect()
        };
        Mock::given(path("/api/versions.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(["16.24.1", "16.23.1"]))
            .mount(&server)
            .await;
        Mock::given(path("/cdn/16.24.1/data/en_US/championFull.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "data": {
                "Ahri": { "key": "103", "spells": spells("Ahri") },
                "Zed": { "key": "238", "spells": spells("Zed") },
                "Garen": { "key": "86", "spells": spells("Garen") },
            }})))
            .mount(&server)
            .await;
        // On 16.24 Ahri's orb deals 5 more at every rank and takes 60% of her ability power, up from 50%.
        let ahri = fixture("ahri-kit.json");
        let mut buffed = ahri.clone();
        let orb = buffed.as_object_mut().unwrap().iter_mut().find(|(k, _)| k.ends_with("/AhriQ")).unwrap().1;
        for value in orb["mSpell"]["DataValues"][0]["values"].as_array_mut().unwrap() {
            *value = json!(value.as_f64().unwrap() + 5.0);
        }
        orb["mSpell"]["mSpellCalculations"]["TotalDamage"]["mFormulaParts"][1]["mCoefficient"] = json!(0.6);
        // Zed is the same on both patches; Garen's files are missing on the older one.
        for (patch, name, file) in [
            ("16.23", "ahri", ahri),
            ("16.24", "ahri", buffed),
            ("16.23", "zed", fixture("zed-kit.json")),
            ("16.24", "zed", fixture("zed-kit.json")),
            ("16.24", "garen", fixture("garen-kit.json")),
        ] {
            Mock::given(path(format!("/{patch}/game/data/characters/{name}/{name}.bin.json")))
                .respond_with(ResponseTemplate::new(200).set_body_json(file))
                .mount(&server)
                .await;
        }
        let kits = Kits::new(reqwest::Client::new(), server.uri(), server.uri());
        let pair = PatchPair {
            from: Patch::from_ddragon_version("16.23.1").unwrap(),
            to: Patch::from_ddragon_version("16.24.1").unwrap(),
        };

        let changes = kits.changes(&pair).await.unwrap();
        assert_eq!(
            changes,
            [
                AbilityChange {
                    champion: ChampionId(103),
                    ability: Ability::Q,
                    what: "damage".into(),
                    before: vec![35.0, 60.0, 85.0, 110.0, 135.0],
                    after: vec![40.0, 65.0, 90.0, 115.0, 140.0],
                },
                AbilityChange {
                    champion: ChampionId(103),
                    ability: Ability::Q,
                    what: "damage per 100 ability power".into(),
                    before: vec![50.0; 5],
                    after: changes.get(1).map_or_default(|c| c.after.clone()),
                },
            ]
        );
        assert!(changes[1].after.iter().all(|v| (v - 60.0).abs() < 1e-4), "{:?}", changes[1].after);
        kits.changes(&pair).await.unwrap();
        let asked = server.received_requests().await.unwrap();
        assert_eq!(asked.iter().filter(|r| r.url.path().ends_with("championFull.json")).count(), 1);

        let unknown = PatchPair { from: pair.from.clone(), to: Patch::from_ddragon_version("17.1.1").unwrap() };
        assert_eq!(kits.changes(&unknown).await.unwrap(), [], "a patch Data Dragon does not have yet");
    }
}

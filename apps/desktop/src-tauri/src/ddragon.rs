//! Static game data from Data Dragon, fetched once per app run.

use std::collections::{BTreeMap, HashMap};

use crit_types::{Ability, ChampionId, Patch};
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
    /// Classes, primary first, e.g. `["Mage", "Assassin"]`.
    pub tags: Vec<String>,
    /// Data Dragon's 0–10 ratings of the kit.
    pub ratings: Ratings,
    /// The champion's stats at level 1 and what each level adds.
    #[serde(skip)]
    pub base: crit_model::Base,
}

/// How much of the kit is physical damage, magic damage and toughness, each 0–10.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ratings {
    #[serde(default)]
    pub attack: u8,
    #[serde(default)]
    pub magic: u8,
    #[serde(default)]
    pub defense: u8,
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
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    info: Ratings,
    #[serde(default)]
    stats: crit_model::Base,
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
    #[serde(skip)]
    pub skins: Skins,
}

/// Each of a champion's skins by its number, with the skin whose art shows it: its own, or for a
/// chroma, which has no art, the skin it colours.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Skins(BTreeMap<u16, u16>);

impl Skins {
    /// The skin whose art shows `skin`; the default skin for one Data Dragon does not list yet.
    #[must_use]
    pub fn art(&self, skin: u16) -> u16 {
        self.0.get(&skin).copied().unwrap_or(0)
    }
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
    /// The in-game tooltip with its markup, which names the damage the ability deals.
    #[serde(skip)]
    pub tooltip: String,
    /// How many ranks the spell has. 0 when Riot's data does not say.
    #[serde(skip)]
    pub max_rank: u8,
}

impl ChampionDetail {
    /// The ranks of the ultimate the champion has without spending a point on them. An ultimate
    /// takes a point at levels 6, 11 and 16, so three ranks. Riot's data gives four to the ones
    /// that start with a rank at level 1 (Elise, Karma, Nidalee), and one to the one that starts
    /// with its only rank (Jayce). An R with more is an ability like the others (Udyr).
    #[must_use]
    pub fn free_ranks(&self) -> u8 {
        let ultimate = self.spells.iter().find(|s| s.key == Ability::R).map_or(0, |s| s.max_rank);
        u8::from(matches!(ultimate, 1 | 4))
    }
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
    #[serde(default)]
    skins: Vec<RawSkin>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSkin {
    num: u16,
    /// Set on chromas: the skin they colour.
    parent_skin: Option<u16>,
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
    #[serde(default)]
    tooltip: String,
    #[serde(default)]
    maxrank: u8,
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
                tooltip: s.tooltip,
                max_rank: s.maxrank,
            })
            .collect(),
        skins: Skins(raw.skins.iter().map(|s| (s.num, s.parent_skin.unwrap_or(s.num))).collect()),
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
            Ok(ChampionSummary {
                id: ChampionId(key),
                slug: c.id,
                name: c.name,
                title: c.title,
                tags: c.tags,
                ratings: c.info,
                base: c.stats,
            })
        })
        .collect::<Result<Vec<_>, Error>>()?;
    champions.sort_by(|a, b| a.name.cmp(&b.name));

    Ok(Catalog { version, patch, champions })
}

/// Runes, Summoner's Rift store items and summoner spells for one patch.
#[derive(Debug, Clone, PartialEq)]
pub struct GameData {
    pub rune_styles: Vec<RuneStyle>,
    pub items: BTreeMap<u32, Item>,
    /// The same items as the store describes them, by ID.
    pub item_details: Vec<ItemDetail>,
    pub summoner_spells: BTreeMap<u32, SummonerSpell>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RuneStyle {
    pub id: u32,
    pub name: String,
    /// Path under `img/`, unversioned.
    pub icon: String,
    /// Row 0 holds the keystones.
    #[serde(skip)]
    pub slots: Vec<Vec<Rune>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Rune {
    pub id: u32,
    pub name: String,
    /// Path under `img/`, unversioned.
    pub icon: String,
    pub summary: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Item {
    pub id: u32,
    pub name: String,
    pub gold: u32,
    #[serde(skip)]
    pub tags: Vec<String>,
    /// Nothing builds out of it.
    #[serde(skip)]
    pub finished: bool,
    #[serde(skip)]
    pub depth: u8,
    /// The components the recipe combines, a repeated one once for each copy.
    #[serde(skip)]
    pub from: Vec<u32>,
    /// What the item adds, from its stat block.
    #[serde(skip)]
    pub stats: crit_model::Stats,
}

/// An item as the store describes it, in plain text.
#[derive(Debug, Clone, PartialEq, Default, Serialize)]
pub struct ItemText {
    /// One line on what the item is for.
    pub blurb: String,
    /// Its stat lines as the store words them: "130 Ability Power".
    pub stats: Vec<String>,
    pub passives: Vec<ItemPassive>,
}

/// One passive or active of an item.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ItemPassive {
    /// Empty where the store gives the effect no name.
    pub name: String,
    /// The player triggers it.
    pub active: bool,
    pub text: String,
}

/// An item with the store's description, for a tooltip.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ItemDetail {
    pub id: u32,
    pub name: String,
    pub gold: u32,
    #[serde(flatten)]
    pub text: ItemText,
}

/// Reads the store's markup for an item: a stat block, then each passive or active under its name.
fn item_text(blurb: &str, description: &str) -> ItemText {
    let (stats, rest) = description
        .split_once("<stats>")
        .and_then(|(_, rest)| rest.split_once("</stats>"))
        .unwrap_or(("", description));
    let stats = plain_text(stats).lines().filter(|line| !line.is_empty()).map(str::to_owned).collect();
    let mut passives: Vec<ItemPassive> = Vec::new();
    for line in rest.replace("<li>", "<br>").split("<br>") {
        let line = line.trim();
        let named = [("<passive>", "</passive>", false), ("<active>", "</active>", true)].into_iter().find_map(
            |(open, close, active)| {
                let (name, text) = line.strip_prefix(open)?.split_once(close)?;
                Some(ItemPassive { name: plain_text(name), active, text: plain_text(text) })
            },
        );
        if let Some(passive) = named {
            passives.push(passive);
            continue;
        }
        let text = plain_text(line);
        if text.is_empty() {
            continue;
        }
        match passives.last_mut() {
            Some(last) if last.text.is_empty() => last.text = text,
            Some(last) => {
                last.text.push(' ');
                last.text.push_str(&text);
            }
            None => passives.push(ItemPassive { name: String::new(), active: false, text }),
        }
    }
    ItemText { blurb: plain_text(blurb), stats, passives }
}

impl Item {
    pub fn has_tag(&self, tag: &str) -> bool {
        self.tags.iter().any(|t| t == tag)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SummonerSpell {
    pub id: u32,
    pub name: String,
    /// File name under `img/spell/`.
    pub image: String,
}

/// Stat shards by row. Data Dragon does not list them, so the client's perk IDs live here.
pub const SHARD_ROWS: [&[(u32, &str, &str)]; 3] = [
    &[
        (5008, "Adaptive Force", "StatModsAdaptiveForceIcon.png"),
        (5005, "Attack Speed", "StatModsAttackSpeedIcon.png"),
        (5007, "Ability Haste", "StatModsCDRScalingIcon.png"),
    ],
    &[
        (5008, "Adaptive Force", "StatModsAdaptiveForceIcon.png"),
        (5010, "Move Speed", "StatModsMovementSpeedIcon.png"),
        (5001, "Health Scaling", "StatModsHealthPlusIcon.png"),
    ],
    &[
        (5011, "Health", "StatModsHealthScalingIcon.png"),
        (5013, "Tenacity and Slow Resist", "StatModsTenacityIcon.png"),
        (5001, "Health Scaling", "StatModsHealthPlusIcon.png"),
    ],
];

/// The shard with this ID in this row, as a rune the UI can show.
pub fn shard(row: usize, id: u32) -> Option<Rune> {
    SHARD_ROWS.get(row)?.iter().find(|(shard, ..)| *shard == id).map(|&(id, name, icon)| Rune {
        id,
        name: name.to_owned(),
        icon: format!("perk-images/StatMods/{icon}"),
        summary: String::new(),
    })
}

#[derive(Deserialize)]
struct RawStyle {
    id: u32,
    name: String,
    icon: String,
    slots: Vec<RawSlot>,
}

#[derive(Deserialize)]
struct RawSlot {
    runes: Vec<RawRune>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawRune {
    id: u32,
    name: String,
    icon: String,
    short_desc: String,
}

#[derive(Deserialize)]
struct ItemFile {
    data: HashMap<String, RawItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawItem {
    name: String,
    #[serde(default)]
    plaintext: String,
    #[serde(default)]
    description: String,
    gold: RawGold,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    maps: HashMap<String, bool>,
    #[serde(default)]
    from: Vec<String>,
    into: Option<Vec<String>>,
    depth: Option<u8>,
    required_champion: Option<String>,
    required_ally: Option<String>,
    in_store: Option<bool>,
}

#[derive(Deserialize)]
struct RawGold {
    total: u32,
    purchasable: bool,
}

/// Data Dragon repeats items for other modes under IDs of six digits or more.
const LAST_BASE_ITEM_ID: u32 = 9_999;
const SUMMONERS_RIFT: &str = "11";

impl RawItem {
    fn in_rift_store(&self) -> bool {
        self.gold.purchasable
            && self.maps.get(SUMMONERS_RIFT).copied().unwrap_or(false)
            && self.required_champion.is_none()
            && self.required_ally.is_none()
            && self.in_store != Some(false)
    }
}

#[derive(Deserialize)]
struct SummonerFile {
    data: HashMap<String, RawSummoner>,
}

#[derive(Deserialize)]
struct RawSummoner {
    key: String,
    name: String,
    modes: Vec<String>,
    image: RawImage,
}

async fn get_json<T: serde::de::DeserializeOwned>(http: &reqwest::Client, url: String) -> Result<T, Error> {
    Ok(http.get(url).send().await?.error_for_status()?.json().await?)
}

pub async fn fetch_game_data(http: &reqwest::Client, base_url: &str, version: &str) -> Result<GameData, Error> {
    let data = format!("{base_url}/cdn/{version}/data/en_US");
    let (styles, items, summoners) = tokio::try_join!(
        get_json::<Vec<RawStyle>>(http, format!("{data}/runesReforged.json")),
        get_json::<ItemFile>(http, format!("{data}/item.json")),
        get_json::<SummonerFile>(http, format!("{data}/summoner.json")),
    )?;

    let rune_styles = styles
        .into_iter()
        .map(|s| RuneStyle {
            id: s.id,
            name: s.name,
            icon: s.icon,
            slots: s
                .slots
                .into_iter()
                .map(|slot| {
                    slot.runes
                        .into_iter()
                        .map(|r| Rune { id: r.id, name: r.name, icon: r.icon, summary: plain_text(&r.short_desc) })
                        .collect()
                })
                .collect(),
        })
        .collect();

    let (items, mut item_details): (BTreeMap<u32, Item>, Vec<ItemDetail>) = items
        .data
        .into_iter()
        .filter_map(|(id, raw)| {
            let id: u32 = id.parse().ok().filter(|&id| id <= LAST_BASE_ITEM_ID)?;
            let from = raw.from.iter().map(|part| part.parse().ok()).collect::<Option<_>>()?;
            raw.in_rift_store().then(|| {
                let detail = ItemDetail {
                    id,
                    name: raw.name.clone(),
                    gold: raw.gold.total,
                    text: item_text(&raw.plaintext, &raw.description),
                };
                let item = Item {
                    id,
                    name: raw.name,
                    gold: raw.gold.total,
                    tags: raw.tags,
                    finished: raw.into.is_none_or(|into| into.is_empty()),
                    depth: raw.depth.unwrap_or(1),
                    from,
                    stats: crit_model::item_stats(&raw.description),
                };
                ((id, item), detail)
            })
        })
        .unzip();
    item_details.sort_by_key(|item| item.id);

    let summoner_spells = summoners
        .data
        .into_values()
        .filter(|s| s.modes.iter().any(|m| m == "CLASSIC"))
        .map(|s| {
            let id = s.key.parse().map_err(|_| Error::Malformed("summoner spell key is not a number"))?;
            Ok((id, SummonerSpell { id, name: s.name, image: s.image.full }))
        })
        .collect::<Result<_, Error>>()?;

    Ok(GameData { rune_styles, items, item_details, summoner_spells })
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
                    "MonkeyKing": { "id": "MonkeyKing", "key": "62", "name": "Wukong", "title": "the Monkey King", "tags": ["Fighter", "Tank"], "info": { "attack": 8, "defense": 5, "magic": 2, "difficulty": 3 } },
                    "Ahri": { "id": "Ahri", "key": "103", "name": "Ahri", "title": "the Nine-Tailed Fox", "tags": ["Mage", "Assassin"], "info": { "attack": 3, "defense": 4, "magic": 8, "difficulty": 5 } }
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
                    title: "the Nine-Tailed Fox".into(),
                    tags: vec!["Mage".into(), "Assassin".into()],
                    ratings: Ratings { attack: 3, magic: 8, defense: 4 },
                    base: crit_model::Base::default(),
                },
                ChampionSummary {
                    id: ChampionId(62),
                    slug: "MonkeyKing".into(),
                    name: "Wukong".into(),
                    title: "the Monkey King".into(),
                    tags: vec!["Fighter".into(), "Tank".into()],
                    ratings: Ratings { attack: 8, magic: 2, defense: 5 },
                    base: crit_model::Base::default(),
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
            "spells": (0..spells).map(spell).collect::<Vec<_>>(),
            "skins": [
                { "id": "103000", "num": 0, "name": "default", "chromas": false },
                { "id": "103004", "num": 4, "name": "Popstar Ahri", "chromas": true },
                { "id": "103008", "num": 8, "name": "Popstar Ahri (Amethyst)", "chromas": false, "parentSkin": 4 },
                { "id": "103014", "num": 14, "name": "Star Guardian Ahri", "chromas": false }
            ]
        }}})
    }

    /// Ahri's kit as `fetch_champion` returns it from `ahri_file(4)`.
    pub fn ahri() -> ChampionDetail {
        let raw: DetailFile = serde_json::from_value(ahri_file(4)).unwrap();
        let raw = raw.data.into_values().next().unwrap();
        ChampionDetail {
            id: ChampionId(103),
            slug: raw.id,
            name: raw.name,
            title: raw.title,
            tags: raw.tags,
            blurb: String::new(),
            resource: raw.partype,
            passive: Passive { name: raw.passive.name, description: String::new(), image: raw.passive.image.full },
            spells: vec![],
            skins: Skins::default(),
        }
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
        // An ultimate takes three points; a fourth rank, or an only one, came free at level 1.
        let free = |ultimate: u8| {
            let mut champion = ahri.clone();
            champion.spells[3].max_rank = ultimate;
            champion.free_ranks()
        };
        assert_eq!([3, 4, 1, 6, 0].map(free), [0, 1, 1, 0, 0], "Ahri, Elise, Jayce, Udyr, unknown");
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
    async fn shows_a_chroma_in_its_skins_art() {
        let server = serve_champion(ahri_file(4)).await;
        let skins = fetch_champion(&reqwest::Client::new(), &server.uri(), "16.23.1", "Ahri").await.unwrap().skins;

        assert_eq!([0, 4, 8, 14].map(|s| skins.art(s)), [0, 4, 4, 14]);
        assert_eq!(skins.art(99), 0, "a skin newer than the data shows the default");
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

    #[test]
    fn item_text_reads_stats_and_named_effects() {
        let text = item_text(
            "Dealing physical damage to enemy champions reduces their Armor",
            "<mainText><stats><attention>45</attention> Attack Damage<br><attention>400</attention> Health</stats>\
             <br><br><passive>Carve</passive><br>Dealing <physicalDamage>physical damage</physicalDamage> to champions \
             reduces the target's <scaleArmor>Armor by 6%</scaleArmor>.<br><br><active>Time Stop</active> (120s)<br>Enter \
             <keyword>Stasis</keyword>.<br></mainText>",
        );
        assert_eq!(text.blurb, "Dealing physical damage to enemy champions reduces their Armor");
        assert_eq!(text.stats, ["45 Attack Damage", "400 Health"]);
        let passive = |name: &str, active, text: &str| ItemPassive { name: name.into(), active, text: text.into() };
        assert_eq!(
            text.passives,
            [
                passive("Carve", false, "Dealing physical damage to champions reduces the target's Armor by 6%."),
                passive("Time Stop", true, "(120s) Enter Stasis."),
            ]
        );
    }

    #[test]
    fn item_text_keeps_an_unnamed_effect_and_survives_no_markup() {
        assert_eq!(item_text("", ""), ItemText::default());
        let text = item_text("", "<mainText><stats></stats><br><br>Grants vision.</mainText>");
        assert_eq!(text.stats, [] as [&str; 0]);
        assert_eq!(text.passives, [ItemPassive { name: String::new(), active: false, text: "Grants vision.".into() }]);
    }

    #[tokio::test]
    async fn surfaces_http_errors() {
        let server = MockServer::start().await;
        Mock::given(path("/api/versions.json")).respond_with(ResponseTemplate::new(503)).mount(&server).await;
        let err = fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap_err();
        assert!(matches!(err, Error::Http(_)));
    }

    /// Mounts the trimmed 16.23.1 rune, item and summoner files from `fixtures/ddragon`.
    pub async fn serve_game_data(server: &MockServer) {
        for file in ["runesReforged.json", "item.json", "summoner.json"] {
            let body = std::fs::read(format!("{}/fixtures/ddragon/{file}", env!("CARGO_MANIFEST_DIR"))).unwrap();
            Mock::given(path(format!("/cdn/16.23.1/data/en_US/{file}")))
                .respond_with(ResponseTemplate::new(200).set_body_raw(body, "application/json"))
                .mount(server)
                .await;
        }
    }

    pub async fn game_data() -> GameData {
        let server = MockServer::start().await;
        serve_game_data(&server).await;
        fetch_game_data(&reqwest::Client::new(), &server.uri(), "16.23.1").await.unwrap()
    }

    #[tokio::test]
    async fn game_data_keeps_the_rift_store_and_classic_spells() {
        let data = game_data().await;

        let precision = data.rune_styles.iter().find(|s| s.id == 8000).unwrap();
        assert_eq!(precision.name, "Precision");
        assert_eq!(precision.slots.len(), 4);
        assert!(precision.slots[0].iter().any(|r| r.name == "Conqueror"));
        assert!(precision.slots.iter().flatten().all(|r| !r.summary.contains('<')));

        assert_eq!(data.items[&3089].name, "Rabadon's Deathcap");
        let deathcap = data.item_details.iter().find(|item| item.id == 3089).unwrap();
        assert_eq!((deathcap.name.as_str(), deathcap.gold), ("Rabadon's Deathcap", data.items[&3089].gold));
        assert_eq!(deathcap.text.stats, ["130 Ability Power"]);
        assert!(data.items[&3089].finished);
        assert!(!data.items[&1001].finished, "Boots build into other boots");
        assert_eq!(data.items[&3089].from, [1058, 1058], "two Needlessly Large Rods");
        assert_eq!(data.items[&3020].from, [1001]);
        assert!(!data.items.contains_key(&323_003), "Arena copies are left out");
        assert!(data.items.keys().all(|&id| id <= LAST_BASE_ITEM_ID));

        assert_eq!(data.summoner_spells[&4].name, "Flash");
        assert_eq!(data.summoner_spells[&4].image, "SummonerFlash.png");
        assert!(!data.summoner_spells.contains_key(&74), "mode-only copies are left out");
    }

    #[test]
    fn rift_store_filter() {
        let item = |maps: bool, champion: Option<&str>, in_store: Option<bool>| RawItem {
            name: String::new(),
            plaintext: String::new(),
            description: String::new(),
            gold: RawGold { total: 0, purchasable: true },
            tags: vec![],
            maps: HashMap::from([(SUMMONERS_RIFT.to_owned(), maps)]),
            from: vec![],
            into: None,
            depth: None,
            required_champion: champion.map(str::to_owned),
            required_ally: None,
            in_store,
        };
        assert!(item(true, None, None).in_rift_store());
        assert!(!item(false, None, None).in_rift_store());
        assert!(!item(true, Some("Gangplank"), None).in_rift_store());
        assert!(!item(true, None, Some(false)).in_rift_store());
    }

    #[tokio::test]
    async fn game_data_rejects_a_bad_summoner_key() {
        let server = MockServer::start().await;
        serve_game_data(&server).await;
        Mock::given(path("/cdn/16.23.1/data/en_US/summoner.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "data": { "SummonerFlash": {
                "key": "four", "name": "Flash", "modes": ["CLASSIC"], "image": { "full": "SummonerFlash.png" }
            }}})))
            .with_priority(1)
            .mount(&server)
            .await;
        let err = fetch_game_data(&reqwest::Client::new(), &server.uri(), "16.23.1").await.unwrap_err();
        assert!(matches!(err, Error::Malformed("summoner spell key is not a number")));
    }

    #[test]
    fn shards_are_found_by_row() {
        assert_eq!(shard(0, 5008).unwrap().icon, "perk-images/StatMods/StatModsAdaptiveForceIcon.png");
        assert_eq!(shard(2, 5013).unwrap().name, "Tenacity and Slow Resist");
        assert!(shard(0, 5011).is_none(), "health is a defense shard");
        assert!(shard(3, 5008).is_none());
    }
}

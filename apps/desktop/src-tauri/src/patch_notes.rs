//! What changed in a patch since the one before it, read off Data Dragon: exact numbers where
//! Data Dragon has them (cooldowns, costs, ranges, base stats, item gold and stats), and "text
//! changed" where it only has text.

use std::collections::{BTreeMap, HashMap};

use crit_types::{AbilityChange, ChampionId, Patch};
use serde::{Deserialize, Serialize};

use crate::Error;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PatchNotes {
    pub from: Patch,
    pub to: Patch,
    /// Patches before `to`, newest first, each with notes of its own.
    pub earlier: Vec<Patch>,
    pub champions: Vec<ChampionNotes>,
    pub items: Vec<ItemNotes>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ChampionNotes {
    pub id: ChampionId,
    pub slug: String,
    pub name: String,
    /// Added this patch.
    pub new: bool,
    pub changes: Vec<Change>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ItemNotes {
    pub id: u32,
    pub name: String,
    pub new: bool,
    pub changes: Vec<Change>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Change {
    /// What changed, such as `Q cooldown` or `Base armor`.
    pub what: String,
    /// Both absent when only the text changed.
    pub before: Option<String>,
    pub after: Option<String>,
    pub verdict: Verdict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Buff,
    Nerf,
    /// Mixed, or text only.
    Changed,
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
    stats: BTreeMap<String, f64>,
    passive: RawText,
    spells: Vec<RawSpell>,
}

#[derive(Deserialize)]
struct RawText {
    description: String,
}

#[derive(Deserialize)]
struct RawSpell {
    description: String,
    tooltip: String,
    cooldown: Vec<f64>,
    cost: Vec<f64>,
    range: Vec<f64>,
}

#[derive(Deserialize)]
struct ItemFile {
    data: HashMap<String, RawItem>,
}

#[derive(Deserialize)]
struct RawItem {
    name: String,
    description: String,
    gold: RawGold,
    #[serde(default)]
    stats: BTreeMap<String, f64>,
    #[serde(default)]
    maps: HashMap<String, bool>,
}

#[derive(Deserialize)]
struct RawGold {
    total: u32,
    purchasable: bool,
}

/// Earlier patches listed under a patch's notes.
const EARLIER: usize = 10;
/// Item ids above this are mode-specific copies of base items.
const LAST_BASE_ITEM_ID: u32 = 9_999;
const SUMMONERS_RIFT: &str = "11";
const SPELL_KEYS: [&str; 4] = ["Q", "W", "E", "R"];

/// Base stats in the order players read them, with their labels. Higher is better for all of them.
const STATS: [(&str, &str); 18] = [
    ("hp", "Base health"),
    ("hpperlevel", "Health per level"),
    ("mp", "Base mana"),
    ("mpperlevel", "Mana per level"),
    ("armor", "Base armor"),
    ("armorperlevel", "Armor per level"),
    ("spellblock", "Base magic resist"),
    ("spellblockperlevel", "Magic resist per level"),
    ("attackdamage", "Base attack damage"),
    ("attackdamageperlevel", "Attack damage per level"),
    ("attackspeed", "Base attack speed"),
    ("attackspeedperlevel", "Attack speed per level"),
    ("movespeed", "Move speed"),
    ("attackrange", "Attack range"),
    ("hpregen", "Health regen"),
    ("hpregenperlevel", "Health regen per level"),
    ("mpregen", "Mana regen"),
    ("mpregenperlevel", "Mana regen per level"),
];

/// Item stats players know by name. Others still show, under Data Dragon's own key.
const ITEM_STATS: [(&str, &str); 12] = [
    ("FlatPhysicalDamageMod", "Attack damage"),
    ("FlatMagicDamageMod", "Ability power"),
    ("FlatHPPoolMod", "Health"),
    ("FlatMPPoolMod", "Mana"),
    ("FlatArmorMod", "Armor"),
    ("FlatSpellBlockMod", "Magic resist"),
    ("PercentAttackSpeedMod", "Attack speed"),
    ("FlatCritChanceMod", "Critical strike chance"),
    ("PercentMovementSpeedMod", "Move speed"),
    ("FlatMovementSpeedMod", "Move speed"),
    ("PercentLifeStealMod", "Life steal"),
    ("FlatHPRegenMod", "Health regen"),
];

/// Each patch in Data Dragon's version list once, newest first, with its newest version.
fn patches(versions: &[String]) -> Vec<(Patch, &str)> {
    let mut all: Vec<(Patch, &str)> = Vec::new();
    for version in versions {
        let Some(patch) = Patch::from_ddragon_version(version) else { continue };
        if all.iter().all(|(seen, _)| *seen != patch) {
            all.push((patch, version));
        }
    }
    all
}

/// The notes of `patch` against the patch before it.
///
/// # Errors
/// When Data Dragon cannot be reached, has neither `patch` nor one before it, or answers something else.
pub async fn fetch(http: &reqwest::Client, base_url: &str, patch: &Patch) -> Result<PatchNotes, Error> {
    let get = |path: String| async move {
        http.get(format!("{base_url}{path}")).send().await?.error_for_status()?.bytes().await
    };
    let versions: Vec<String> = serde_json::from_slice(&get("/api/versions.json".into()).await?)?;
    let all = patches(&versions);
    let at = all.iter().position(|(p, _)| p == patch).ok_or(Error::Malformed("no such patch"))?;
    let [(_, version), (from, previous), ..] = &all[at..] else {
        return Err(Error::Malformed("no earlier patch to compare with"));
    };
    // An earlier patch is listed only when it has one before it to compare with.
    let earlier = all[at + 1..].windows(2).take(EARLIER).map(|pair| pair[0].0.clone()).collect();
    let (before, after, items_before, items_after) = tokio::try_join!(
        get(format!("/cdn/{previous}/data/en_US/championFull.json")),
        get(format!("/cdn/{version}/data/en_US/championFull.json")),
        get(format!("/cdn/{previous}/data/en_US/item.json")),
        get(format!("/cdn/{version}/data/en_US/item.json")),
    )?;
    let (champions, items) = diff(
        &serde_json::from_slice(&before)?,
        &serde_json::from_slice(&after)?,
        &serde_json::from_slice(&items_before)?,
        &serde_json::from_slice(&items_after)?,
    )?;
    Ok(PatchNotes { from: from.clone(), to: patch.clone(), earlier, champions, items })
}

/// Adds what the patch changed about ability damage, which Data Dragon does not carry, to the
/// champions' notes: after an ability's other changes, and in place of its text-only change.
/// A champion Data Dragon showed no change for joins the list, named by `named`.
pub fn add_abilities(
    notes: &mut PatchNotes,
    changes: &[AbilityChange],
    named: impl Fn(ChampionId) -> Option<(String, String)>,
) {
    for found in changes {
        let key = format!("{:?}", found.ability);
        let Some(change) = compare(&format!("{key} {}", found.what), &found.before, &found.after, Better::Higher)
        else {
            continue;
        };
        let at = if let Some(at) = notes.champions.iter().position(|c| c.id == found.champion) {
            at
        } else {
            let Some((slug, name)) = named(found.champion) else { continue };
            notes.champions.push(ChampionNotes { id: found.champion, slug, name, new: false, changes: vec![] });
            notes.champions.len() - 1
        };
        let listed = &mut notes.champions[at].changes;
        listed.retain(|c| c.what != format!("{key} text"));
        // After the ability's last change; abilities keep the order Q, W, E, R, behind base stats.
        let rank = |what: &str| ["Q", "W", "E", "R"].iter().position(|k| what.starts_with(&format!("{k} ")));
        let slot = rank(&change.what);
        let after = listed.iter().rposition(|c| rank(&c.what).is_some_and(|r| Some(r) <= slot));
        let at = after.map_or_else(|| listed.iter().take_while(|c| rank(&c.what).is_none()).count(), |i| i + 1);
        listed.insert(at, change);
    }
    notes.champions.sort_by(|a, b| a.name.cmp(&b.name));
}

fn diff(
    before: &ChampionFile,
    after: &ChampionFile,
    items_before: &ItemFile,
    items_after: &ItemFile,
) -> Result<(Vec<ChampionNotes>, Vec<ItemNotes>), Error> {
    let mut champions = Vec::new();
    for (key, now) in &after.data {
        let id = now.key.parse().map_err(|_| Error::Malformed("champion key is not a number"))?;
        let (new, changes) = match before.data.get(key) {
            Some(old) => (false, champion_changes(old, now)),
            None => (true, Vec::new()),
        };
        if new || !changes.is_empty() {
            champions.push(ChampionNotes {
                id: ChampionId(id),
                slug: now.id.clone(),
                name: now.name.clone(),
                new,
                changes,
            });
        }
    }
    champions.sort_by(|a, b| a.name.cmp(&b.name));

    let mut items = Vec::new();
    for (key, now) in &items_after.data {
        let Some(id) = key.parse::<u32>().ok().filter(|&id| id <= LAST_BASE_ITEM_ID) else { continue };
        if !now.gold.purchasable || !now.maps.get(SUMMONERS_RIFT).copied().unwrap_or(false) {
            continue;
        }
        let (new, changes) = match items_before.data.get(key) {
            Some(old) => (false, item_changes(old, now)),
            None => (true, Vec::new()),
        };
        if new || !changes.is_empty() {
            items.push(ItemNotes { id, name: now.name.clone(), new, changes });
        }
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));

    Ok((champions, items))
}

fn champion_changes(old: &RawChampion, now: &RawChampion) -> Vec<Change> {
    let mut changes = Vec::new();
    for (key, label) in STATS {
        if let (Some(&a), Some(&b)) = (old.stats.get(key), now.stats.get(key)) {
            changes.extend(compare(label, &[a], &[b], Better::Higher));
        }
    }
    if old.passive.description != now.passive.description {
        changes.push(text_change("Passive"));
    }
    for ((key, a), b) in SPELL_KEYS.iter().zip(&old.spells).zip(&now.spells) {
        let before = changes.len();
        changes.extend(compare(&format!("{key} cooldown"), &a.cooldown, &b.cooldown, Better::Lower));
        changes.extend(compare(&format!("{key} cost"), &a.cost, &b.cost, Better::Lower));
        changes.extend(compare(&format!("{key} range"), &a.range, &b.range, Better::Higher));
        // Numbers inside the text only show as a text change, and only when nothing above says more.
        if changes.len() == before && (a.tooltip != b.tooltip || a.description != b.description) {
            changes.push(text_change(key));
        }
    }
    changes
}

fn item_changes(old: &RawItem, now: &RawItem) -> Vec<Change> {
    let mut changes = Vec::new();
    changes.extend(compare("Cost", &[f64::from(old.gold.total)], &[f64::from(now.gold.total)], Better::Lower));
    let keys: std::collections::BTreeSet<&String> = old.stats.keys().chain(now.stats.keys()).collect();
    for key in keys {
        let label = ITEM_STATS.iter().find(|(k, _)| k == key).map_or(key.as_str(), |(_, l)| l);
        let (a, b) = (old.stats.get(key).copied().unwrap_or(0.0), now.stats.get(key).copied().unwrap_or(0.0));
        let percent = key.starts_with("Percent") || key.contains("Chance");
        let scale = if percent { 100.0 } else { 1.0 };
        changes.extend(compare(label, &[a * scale], &[b * scale], Better::Higher).map(|mut c| {
            if percent {
                c.before = c.before.map(|v| format!("{v}%"));
                c.after = c.after.map(|v| format!("{v}%"));
            }
            c
        }));
    }
    if changes.is_empty() && old.description != now.description {
        changes.push(text_change("Effect"));
    }
    changes
}

#[derive(Clone, Copy)]
enum Better {
    Higher,
    Lower,
}

fn compare(what: &str, before: &[f64], after: &[f64], better: Better) -> Option<Change> {
    if before == after {
        return None;
    }
    let ups = before.iter().zip(after).filter(|(a, b)| b > a).count();
    let downs = before.iter().zip(after).filter(|(a, b)| b < a).count();
    let verdict = match (ups > 0, downs > 0, better) {
        (true, false, Better::Higher) | (false, true, Better::Lower) => Verdict::Buff,
        (false, true, Better::Higher) | (true, false, Better::Lower) => Verdict::Nerf,
        _ => Verdict::Changed,
    };
    Some(Change { what: what.to_owned(), before: Some(ranks(before)), after: Some(ranks(after)), verdict })
}

fn text_change(what: &str) -> Change {
    Change { what: format!("{what} text"), before: None, after: None, verdict: Verdict::Changed }
}

/// `15` when every rank is the same, else `17/16.5/16/15.5/15`.
fn ranks(values: &[f64]) -> String {
    let shown: Vec<String> = values.iter().map(|v| format!("{}", (v * 1000.0).round() / 1000.0)).collect();
    match shown.as_slice() {
        [first, rest @ ..] if rest.iter().all(|v| v == first) => first.clone(),
        _ => shown.join("/"),
    }
}

#[cfg(test)]
pub mod tests {
    use serde_json::{Value, json};
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn spell(cooldown: &Value, cost: &Value, tooltip: &str) -> Value {
        json!({ "description": "d", "tooltip": tooltip, "cooldown": cooldown, "cost": cost, "range": [800, 800, 800, 800, 800] })
    }

    fn champion(id: &str, key: &str, armor: f64, e: &Value, r_tooltip: &str) -> Value {
        json!({
            "id": id, "key": key, "name": id,
            "stats": { "hp": 600, "armor": armor, "attackrange": 550 },
            "passive": { "description": "p" },
            "spells": [
                spell(&json!([7, 7, 7, 7, 7]), &json!([60, 60, 60, 60, 60]), "q"),
                spell(&json!([12, 12, 12, 12, 12]), &json!([40, 40, 40, 40, 40]), "w"),
                e,
                spell(&json!([100, 85, 70]), &json!([100, 100, 100]), r_tooltip),
            ],
        })
    }

    pub fn champions(patch: u8) -> Value {
        let syndra_e = if patch == 22 {
            spell(&json!([15, 15, 15, 15, 15]), &json!([50, 50, 50, 50, 50]), "e")
        } else {
            spell(&json!([17, 16.5, 16, 15.5, 15]), &json!([60, 60, 60, 60, 60]), "e")
        };
        let plain_e = || spell(&json!([10, 10, 10, 10, 10]), &json!([0, 0, 0, 0, 0]), "e");
        let mut data = json!({
            "Syndra": champion("Syndra", "134", 25.0, &syndra_e, "r"),
            "Ahri": champion("Ahri", "103", if patch == 22 { 21.0 } else { 18.0 }, &plain_e(), "r"),
            "Velkoz": champion("Velkoz", "161", 22.0, &plain_e(), if patch == 22 { "r" } else { "r, reworded" }),
            "Zed": champion("Zed", "238", 32.0, &plain_e(), "r"),
        });
        if patch == 23 {
            data["Newcomer"] = champion("Newcomer", "999", 30.0, &plain_e(), "r");
        }
        json!({ "data": data })
    }

    pub fn items(patch: u8) -> Value {
        let item = |name: &str, gold: u32, stats: Value| json!({ "name": name, "description": "x", "gold": { "total": gold, "purchasable": true }, "stats": stats, "maps": { "11": true } });
        let mut data = json!({
            "3089": item("Rabadon's Deathcap", if patch == 22 { 3600 } else { 3500 }, json!({ "FlatMagicDamageMod": 130 })),
            "3020": item("Sorcerer's Shoes", 1100, if patch == 22 { json!({ "FlatMovementSpeedMod": 45 }) } else { json!({ "FlatMovementSpeedMod": 45, "PercentAttackSpeedMod": 0.1 }) }),
            "3157": item("Zhonya's Hourglass", 3250, json!({ "FlatMagicDamageMod": 105 })),
            "223089": item("Arena copy", 1, json!({})),
        });
        if patch == 23 {
            data["6700"] = item("New Item", 3000, json!({}));
            data["3157"]["description"] = json!("y");
        }
        json!({ "data": data })
    }

    fn patch(version: &str) -> Patch {
        Patch::from_ddragon_version(version).unwrap()
    }

    fn notes() -> PatchNotes {
        let file = |v: Value| -> ChampionFile { serde_json::from_value(v).unwrap() };
        let store = |v: Value| -> ItemFile { serde_json::from_value(v).unwrap() };
        let (champions, items) =
            diff(&file(champions(22)), &file(champions(23)), &store(items(22)), &store(items(23))).unwrap();
        PatchNotes { from: patch("16.22"), to: patch("16.23"), earlier: Vec::new(), champions, items }
    }

    fn change(what: &str, before: &str, after: &str, verdict: Verdict) -> Change {
        Change { what: what.into(), before: Some(before.into()), after: Some(after.into()), verdict }
    }

    #[test]
    fn ability_damage_joins_the_notes_where_the_ability_is() {
        use crit_types::Ability;
        let text =
            |what: &str| Change { what: format!("{what} text"), before: None, after: None, verdict: Verdict::Changed };
        let mut notes = PatchNotes {
            from: Patch::from_ddragon_version("16.22.1").unwrap(),
            to: Patch::from_ddragon_version("16.23.1").unwrap(),
            earlier: vec![],
            champions: vec![ChampionNotes {
                id: ChampionId(103),
                slug: "Ahri".into(),
                name: "Ahri".into(),
                new: false,
                changes: vec![
                    change("Base armor", "21", "23", Verdict::Buff),
                    change("Q cooldown", "7", "6.5", Verdict::Buff),
                    text("W"),
                    change("R cooldown", "140/120/100", "130/115/100", Verdict::Buff),
                ],
            }],
            items: vec![],
        };
        let found = |champion: u32, ability: Ability, what: &str, before: Vec<f64>, after: Vec<f64>| AbilityChange {
            champion: ChampionId(champion),
            ability,
            what: what.into(),
            before,
            after,
        };
        add_abilities(
            &mut notes,
            &[
                found(103, Ability::Q, "damage", vec![35.0, 60.0], vec![40.0, 65.0]),
                found(103, Ability::W, "damage per 100 ability power", vec![30.0; 5], vec![25.0; 5]),
                found(238, Ability::E, "damage", vec![65.0, 85.0], vec![60.0, 85.0]),
                found(999, Ability::Q, "damage", vec![1.0], vec![2.0]),
            ],
            |id| (id == ChampionId(238)).then(|| ("Zed".to_owned(), "Zed".to_owned())),
        );
        let told = |c: &ChampionNotes| c.changes.iter().map(|c| (c.what.clone(), c.verdict)).collect::<Vec<_>>();
        assert_eq!(
            told(&notes.champions[0]),
            [
                ("Base armor".to_owned(), Verdict::Buff),
                ("Q cooldown".to_owned(), Verdict::Buff),
                ("Q damage".to_owned(), Verdict::Buff),
                ("W damage per 100 ability power".to_owned(), Verdict::Nerf),
                ("R cooldown".to_owned(), Verdict::Buff),
            ],
            "W's text change gives way to what changed in it"
        );
        assert_eq!(notes.champions[0].changes[2].after.as_deref(), Some("40/65"));
        assert_eq!(
            (notes.champions[1].name.as_str(), told(&notes.champions[1])),
            ("Zed", vec![("E damage".to_owned(), Verdict::Nerf)])
        );
        assert_eq!(notes.champions.len(), 2, "a champion the catalog does not know is left out");
    }

    #[test]
    fn lists_only_champions_that_changed() {
        let notes = notes();
        assert_eq!((notes.from.as_str(), notes.to.as_str()), ("16.22", "16.23"));
        let names: Vec<_> = notes.champions.iter().map(|c| (c.name.as_str(), c.new)).collect();
        assert_eq!(names, [("Ahri", false), ("Newcomer", true), ("Syndra", false), ("Velkoz", false)]);
    }

    #[test]
    fn reads_numbers_and_judges_them() {
        let notes = notes();
        let syndra = notes.champions.iter().find(|c| c.name == "Syndra").unwrap();
        assert_eq!(
            syndra.changes,
            [
                change("E cooldown", "15", "17/16.5/16/15.5/15", Verdict::Nerf),
                change("E cost", "50", "60", Verdict::Nerf),
            ],
            "a cost change says more than the reworded text, so the text change is left out"
        );
        let ahri = notes.champions.iter().find(|c| c.name == "Ahri").unwrap();
        assert_eq!(ahri.changes, [change("Base armor", "21", "18", Verdict::Nerf)]);
        let velkoz = notes.champions.iter().find(|c| c.name == "Velkoz").unwrap();
        assert_eq!(
            velkoz.changes,
            [Change { what: "R text".into(), before: None, after: None, verdict: Verdict::Changed }]
        );
    }

    #[test]
    fn reads_rift_store_items() {
        let notes = notes();
        let summary: Vec<_> = notes.items.iter().map(|i| (i.name.as_str(), i.new, i.changes.clone())).collect();
        assert_eq!(
            summary,
            [
                ("New Item", true, vec![]),
                ("Rabadon's Deathcap", false, vec![change("Cost", "3600", "3500", Verdict::Buff)]),
                ("Sorcerer's Shoes", false, vec![change("Attack speed", "0%", "10%", Verdict::Buff)]),
                (
                    "Zhonya's Hourglass",
                    false,
                    vec![Change { what: "Effect text".into(), before: None, after: None, verdict: Verdict::Changed }]
                ),
            ],
            "the Arena copy is left out"
        );
    }

    #[test]
    fn mixed_changes_are_neither_buff_nor_nerf() {
        let c = compare("R cooldown", &[100.0, 85.0, 70.0], &[110.0, 85.0, 60.0], Better::Lower).unwrap();
        assert_eq!(c.verdict, Verdict::Changed);
        assert_eq!(ranks(&[0.625, 0.1]), "0.625/0.1");
    }

    #[test]
    fn lists_each_patch_once_with_its_newest_version() {
        let versions: Vec<String> =
            ["16.23.1", "16.22.2", "16.22.1", "nonsense", "16.21.1"].into_iter().map(String::from).collect();
        let all: Vec<_> = patches(&versions).into_iter().map(|(p, v)| (p.as_str().to_owned(), v)).collect();
        assert_eq!(all, [("16.23".into(), "16.23.1"), ("16.22".into(), "16.22.2"), ("16.21".into(), "16.21.1")]);
    }

    pub async fn serve(server: &MockServer) {
        for (version, patch) in [("16.22.1", 22), ("16.23.1", 23)] {
            Mock::given(path(format!("/cdn/{version}/data/en_US/championFull.json")))
                .respond_with(ResponseTemplate::new(200).set_body_json(champions(patch)))
                .mount(server)
                .await;
            Mock::given(path(format!("/cdn/{version}/data/en_US/item.json")))
                .respond_with(ResponseTemplate::new(200).set_body_json(items(patch)))
                .mount(server)
                .await;
        }
    }

    async fn versions(server: &MockServer, versions: &[String]) {
        Mock::given(path("/api/versions.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(versions))
            .mount(server)
            .await;
    }

    #[tokio::test]
    async fn fetches_both_patches() {
        let server = MockServer::start().await;
        versions(&server, &["16.23.1".into(), "16.22.1".into()]).await;
        serve(&server).await;

        let notes = fetch(&reqwest::Client::new(), &server.uri(), &patch("16.23")).await.unwrap();
        assert_eq!(notes, self::notes());

        let err = fetch(&reqwest::Client::new(), &server.uri(), &patch("16.22")).await.unwrap_err();
        assert!(err.to_string().contains("no earlier patch"), "{err}");
        let err = fetch(&reqwest::Client::new(), &server.uri(), &patch("16.30")).await.unwrap_err();
        assert!(err.to_string().contains("no such patch"), "{err}");
    }

    #[tokio::test]
    async fn reads_an_older_patch_and_lists_the_ones_before_it() {
        let server = MockServer::start().await;
        let season: Vec<String> = (10..=24).rev().map(|minor| format!("16.{minor}.1")).collect();
        versions(&server, &season).await;
        serve(&server).await;

        let notes = fetch(&reqwest::Client::new(), &server.uri(), &patch("16.23")).await.unwrap();
        assert_eq!((notes.from.as_str(), notes.to.as_str()), ("16.22", "16.23"));
        assert_eq!(notes.champions, self::notes().champions);
        let earlier: Vec<_> = notes.earlier.iter().map(Patch::as_str).collect();
        assert_eq!(earlier, ["16.22", "16.21", "16.20", "16.19", "16.18", "16.17", "16.16", "16.15", "16.14", "16.13"]);
    }
}

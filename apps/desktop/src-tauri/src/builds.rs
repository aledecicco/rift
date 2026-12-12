//! Champion builds: a mock generator over real Data Dragon IDs, and the step that resolves a
//! build's IDs into what the champion page shows.

use crit_types::{Ability, Build, ChampionBuild, ChampionId, Patch, RankFilter, Role, RunePage};
use serde::Serialize;

use crate::Error;
use crate::ddragon::{self, GameData, Item, Rune, RuneStyle, SummonerSpell};
use crate::stats::splitmix64;

/// A champion's builds in a role with every ID resolved: the main build, whose fields sit at the
/// top level, and its alternatives, most played first.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BuildView {
    pub role: Role,
    pub rank: RankFilter,
    #[serde(flatten)]
    pub main: BuildChoice,
    pub alternatives: Vec<BuildChoice>,
}

impl BuildView {
    /// Every core item of the build by id, the main build's first, then its alternatives'.
    pub fn items(&self) -> impl Iterator<Item = u32> {
        self.main.core_items.iter().chain(self.alternatives.iter().flat_map(|b| &b.core_items)).map(|item| item.id)
    }

    /// The build the player picked: 0 for the main build, then the alternatives in order.
    pub fn choice(&self, index: usize) -> Result<&BuildChoice, Error> {
        match index.checked_sub(1) {
            None => Ok(&self.main),
            Some(alternative) => self.alternatives.get(alternative).ok_or(Error::Malformed("no such build")),
        }
    }
}

/// One build with every ID resolved. `page` keeps the IDs for importing into the client.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BuildChoice {
    pub games: u32,
    pub wins: u32,
    pub page: RunePage,
    pub primary: StyleView,
    pub secondary: StyleView,
    pub shards: Vec<Rune>,
    pub summoner_spells: Vec<SummonerSpell>,
    pub skill_order: Vec<Ability>,
    pub starting_items: Vec<Item>,
    pub core_items: Vec<Item>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StyleView {
    pub id: u32,
    pub name: String,
    pub icon: String,
    /// In page order: the keystone first for the primary style.
    pub runes: Vec<Rune>,
}

/// The runes a player wears in a game, looked up.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RunesView {
    pub primary: StyleView,
    pub secondary: StyleView,
    pub shards: Vec<Rune>,
}

/// The runes the game says the player wears, each in the style it belongs to, the keystone first.
/// `None` when the game names a style this patch's data does not have.
pub fn worn(runes: &lcu::live::Runes, data: &GameData) -> Option<RunesView> {
    let style = |id| data.rune_styles.iter().find(|s| s.id == id);
    let (primary, secondary) = (style(runes.primary_style)?, style(runes.sub_style)?);
    let of = |style: &RuneStyle| {
        let mut found: Vec<(usize, Rune)> = runes.runes.iter().filter_map(|&id| find_row(style, id)).collect();
        found.sort_by_key(|(row, _)| *row);
        style_view(style, found.into_iter().map(|(_, rune)| rune).collect())
    };
    let shards = runes.shards.iter().enumerate().filter_map(|(row, &id)| ddragon::shard(row, id)).collect();
    Some(RunesView { primary: of(primary), secondary: of(secondary), shards })
}

/// Checks every page is one the client accepts and looks up every ID.
pub fn resolve(build: &ChampionBuild, data: &GameData) -> Result<BuildView, Error> {
    Ok(BuildView {
        role: build.role,
        rank: build.rank,
        main: resolve_one(&build.main, data)?,
        alternatives: build.alternatives.iter().map(|b| resolve_one(b, data)).collect::<Result<_, _>>()?,
    })
}

fn resolve_one(build: &Build, data: &GameData) -> Result<BuildChoice, Error> {
    let page = &build.runes;
    let style = |id| data.rune_styles.iter().find(|s| s.id == id).ok_or(Error::Malformed("unknown rune style"));
    let primary = style(page.primary_style)?;
    let secondary = style(page.sub_style)?;
    if primary.id == secondary.id {
        return Err(Error::Malformed("secondary style repeats the primary"));
    }

    let primary_runes = (0..4)
        .map(|row| find_in_row(primary, row, page.perks[row]).ok_or(Error::Malformed("primary rune not in its row")))
        .collect::<Result<Vec<_>, _>>()?;
    let (Some(a), Some(b)) = (find_row(secondary, page.perks[4]), find_row(secondary, page.perks[5])) else {
        return Err(Error::Malformed("unknown secondary rune"));
    };
    if a.0 == 0 || b.0 == 0 || a.0 == b.0 {
        return Err(Error::Malformed("secondary runes must come from two different non-keystone rows"));
    }
    let shards = (0..3)
        .map(|row| ddragon::shard(row, page.perks[6 + row]).ok_or(Error::Malformed("shard not in its row")))
        .collect::<Result<Vec<_>, _>>()?;

    let lookup = |ids: &[u32]| {
        ids.iter()
            .map(|id| data.items.get(id).cloned().ok_or(Error::Malformed("build references an unknown item")))
            .collect::<Result<Vec<_>, _>>()
    };
    let summoner_spells = build
        .summoner_spells
        .iter()
        .map(|id| data.summoner_spells.get(id).cloned().ok_or(Error::Malformed("unknown summoner spell")))
        .collect::<Result<_, _>>()?;

    Ok(BuildChoice {
        games: build.games,
        wins: build.wins,
        page: page.clone(),
        primary: style_view(primary, primary_runes),
        secondary: style_view(secondary, vec![a.1, b.1]),
        shards,
        summoner_spells,
        skill_order: build.skill_order.clone(),
        starting_items: lookup(&build.starting_items)?,
        core_items: lookup(&build.core_items)?,
    })
}

fn style_view(style: &RuneStyle, runes: Vec<Rune>) -> StyleView {
    StyleView { id: style.id, name: style.name.clone(), icon: style.icon.clone(), runes }
}

fn find_in_row(style: &RuneStyle, row: usize, id: u32) -> Option<Rune> {
    style.slots.get(row)?.iter().find(|r| r.id == id).cloned()
}

fn find_row(style: &RuneStyle, id: u32) -> Option<(usize, Rune)> {
    style.slots.iter().enumerate().find_map(|(row, runes)| Some((row, runes.iter().find(|r| r.id == id)?.clone())))
}

const FLASH: u32 = 4;

/// Flash plus the spell the role usually takes with it.
const fn role_spell(role: Role) -> u32 {
    match role {
        Role::Top => 12,    // Teleport
        Role::Jungle => 11, // Smite
        Role::Middle => 14, // Ignite
        Role::Bottom => 7,  // Heal
        Role::Utility => 3, // Exhaust
    }
}

/// Item tags a finished item must all carry to suit a champion's class.
fn class_tags(class: &str, role: Role) -> &'static [&'static str] {
    if role == Role::Utility {
        return &["ManaRegen"];
    }
    match class {
        "Mage" => &["SpellDamage"],
        "Marksman" => &["CriticalStrike"],
        "Assassin" => &["Damage", "ArmorPenetration"],
        "Tank" => &["Health", "Armor"],
        "Support" => &["ManaRegen"],
        _ => &["Damage", "Health"],
    }
}

fn starting_item(class: &str, role: Role, seed: u64) -> u32 {
    match role {
        Role::Jungle => [1101, 1102, 1103][(seed % 3) as usize],
        Role::Utility => 3865,
        _ => match class {
            "Mage" => 1056,
            "Tank" => 1054,
            _ => 1055,
        },
    }
}

const HEALTH_POTION: u32 = 2003;
const LEGENDARY_GOLD: u32 = 2_500;

/// Plausible builds for a champion in a role that stay the same across runs, built only from IDs
/// the patch's Data Dragon lists, so they resolve and import like real ones: a main build, one
/// alternative on another keystone and one on another first legendary.
#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo bounds below u32::MAX")]
pub fn mock(
    champion: ChampionId,
    class: &str,
    role: Role,
    patch: &Patch,
    rank: RankFilter,
    data: &GameData,
) -> Result<ChampionBuild, Error> {
    let mut seed = splitmix64(u64::from(champion.0) ^ ((role as u64) << 40) ^ ((rank as u64) << 48));
    let mut next = |bound: usize| {
        seed = splitmix64(seed);
        (seed % bound as u64) as usize
    };

    let styles = &data.rune_styles;
    if styles.len() < 2 || styles.iter().any(|s| s.slots.len() != 4 || s.slots.iter().any(Vec::is_empty)) {
        return Err(Error::Malformed("rune styles do not have four filled rows"));
    }
    let primary = &styles[next(styles.len())];
    let others: Vec<_> = styles.iter().filter(|s| s.id != primary.id).collect();
    let secondary = others[next(others.len())];
    let skipped_row = 1 + next(3);
    let secondary_rows = (1..4).filter(|&row| row != skipped_row);

    let mut perks = [0; 9];
    for (row, perk) in perks[..4].iter_mut().enumerate() {
        *perk = primary.slots[row][next(primary.slots[row].len())].id;
    }
    for (row, perk) in secondary_rows.zip(&mut perks[4..6]) {
        *perk = secondary.slots[row][next(secondary.slots[row].len())].id;
    }
    for (row, perk) in ddragon::SHARD_ROWS.iter().zip(&mut perks[6..]) {
        *perk = row[next(row.len())].0;
    }

    let mut priority = [Ability::Q, Ability::W, Ability::E];
    priority.rotate_left(next(3));
    if next(2) == 1 {
        priority.swap(1, 2);
    }

    let wanted = class_tags(class, role);
    let legendaries: Vec<&Item> = data
        .items
        .values()
        .filter(|i| i.finished && i.gold >= LEGENDARY_GOLD && !i.has_tag("Boots"))
        .filter(|i| wanted.iter().all(|t| i.has_tag(t)))
        .collect();
    let boots: Vec<&Item> = data.items.values().filter(|i| i.has_tag("Boots") && i.depth == 2).collect();
    if legendaries.len() < 3 || boots.is_empty() {
        return Err(Error::Malformed("not enough items to build from"));
    }
    let mut core_items = vec![boots[next(boots.len())].id];
    while core_items.len() < 4 {
        let pick = legendaries[next(legendaries.len())].id;
        if !core_items.contains(&pick) {
            core_items.push(pick);
        }
    }
    core_items.swap(0, 1);

    let starting_items: Vec<u32> = [starting_item(class, role, next(3) as u64), HEALTH_POTION]
        .into_iter()
        .filter(|id| data.items.contains_key(id))
        .collect();
    let games = 500 + next(7_500) as u32;
    // Each alternative is played in a share of the main build's games, so in at least 100.
    let [keystone_share, legendary_share] = [30 + next(20), 20 + next(10)].map(|percent| percent as u32);
    // Win rates between 48% and 54%.
    let mut played = |games: u32| (games, (u64::from(games) * (4_800 + next(600) as u64) / 10_000) as u32);
    let (games, wins) = played(games);
    let main = Build {
        games,
        wins,
        runes: RunePage { primary_style: primary.id, sub_style: secondary.id, perks },
        summoner_spells: [FLASH, role_spell(role)],
        skill_order: crit_types::skill_order(priority),
        starting_items,
        core_items,
    };

    let keystones = &primary.slots[0];
    let other_keystone = keystones.iter().find(|k| k.id != perks[0]).map(|keystone| {
        let (games, wins) = played(games * keystone_share / 100);
        let mut runes = main.runes.clone();
        runes.perks[0] = keystone.id;
        Build { games, wins, runes, ..main.clone() }
    });
    let other_legendary = legendaries.iter().find(|i| !main.core_items.contains(&i.id)).map(|legendary| {
        let (games, wins) = played(games * legendary_share / 100);
        let mut core_items = main.core_items.clone();
        core_items[0] = legendary.id;
        Build { games, wins, core_items, ..main.clone() }
    });

    Ok(ChampionBuild {
        champion,
        role,
        patch: patch.clone(),
        rank,
        main,
        alternatives: other_keystone.into_iter().chain(other_legendary).collect(),
    })
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::ddragon::tests::game_data;

    fn patch() -> Patch {
        Patch::from_ddragon_version("16.23.1").unwrap()
    }

    const CLASSES: [&str; 6] = ["Mage", "Marksman", "Assassin", "Tank", "Support", "Fighter"];

    #[tokio::test]
    async fn every_mock_build_resolves_against_real_data() {
        let data = game_data().await;
        for champion in 1..=60u32 {
            for (role, class) in Role::ALL.into_iter().zip(CLASSES.iter().cycle().skip(champion as usize)) {
                let build = mock(ChampionId(champion), class, role, &patch(), RankFilter::All, &data).unwrap();
                let view = resolve(&build, &data).unwrap();

                for choice in std::iter::once(&view.main).chain(&view.alternatives) {
                    assert_eq!(choice.primary.runes.len(), 4);
                    assert_eq!(choice.summoner_spells[0].name, "Flash");
                    assert_eq!(choice.core_items.len(), 4);
                    assert_eq!(choice.core_items.iter().filter(|i| i.has_tag("Boots")).count(), 1);
                    assert_eq!(choice.starting_items.len(), 2);
                    assert!((0.47..0.55).contains(&(f64::from(choice.wins) / f64::from(choice.games))));
                    assert!(choice.games <= view.main.games);
                }
                let keystone = &view.alternatives[0];
                assert_ne!(keystone.page.perks[0], view.main.page.perks[0], "another keystone");
                assert_eq!(keystone.core_items, view.main.core_items);
                // A class with three legendaries in the shop has no other first legendary.
                if let Some(legendary) = view.alternatives.get(1) {
                    assert_ne!(legendary.core_items[0], view.main.core_items[0], "another first legendary");
                    assert_eq!(legendary.page, view.main.page);
                    assert!(keystone.games > legendary.games, "most played first");
                }
            }
        }
    }

    #[tokio::test]
    async fn a_choice_is_the_main_build_then_each_alternative() {
        let data = game_data().await;
        let build = mock(ChampionId(103), "Mage", Role::Middle, &patch(), RankFilter::All, &data).unwrap();
        let view = resolve(&build, &data).unwrap();

        assert_eq!(view.choice(0).unwrap(), &view.main);
        assert_eq!(view.choice(2).unwrap(), &view.alternatives[1]);
        assert!(matches!(view.choice(3), Err(Error::Malformed("no such build"))));
    }

    #[tokio::test]
    async fn a_build_the_server_crawled_resolves() {
        let golden = format!("{}/../../server/fixtures/riot/crawled-build.json", env!("CARGO_MANIFEST_DIR"));
        let build: ChampionBuild = serde_json::from_str(&std::fs::read_to_string(golden).unwrap()).unwrap();
        let view = resolve(&build, &game_data().await).unwrap();

        assert_eq!(view.main.primary.runes[0].name, "Electrocute");
        assert_eq!(view.main.summoner_spells[0].name, "Flash");
        assert_eq!(view.main.core_items.iter().filter(|i| i.has_tag("Boots")).count(), 1);
    }

    #[tokio::test]
    async fn the_runes_a_player_wears_resolve_in_page_order_whatever_order_the_game_names_them_in() {
        let data = game_data().await;
        let build = mock(ChampionId(103), "Mage", Role::Middle, &patch(), RankFilter::All, &data).unwrap();
        let main = resolve(&build, &data).unwrap().main;
        let perks = main.page.perks;
        let worn = |runes: &[u32]| lcu::live::Runes {
            primary_style: main.page.primary_style,
            sub_style: main.page.sub_style,
            runes: runes.to_vec(),
            shards: perks[6..].to_vec(),
        };

        let view = super::worn(&worn(&[perks[5], perks[2], perks[0], perks[3], perks[1], perks[4]]), &data).unwrap();
        assert_eq!(view.primary, main.primary);
        assert_eq!(view.shards, main.shards);
        let ids = |runes: &[Rune]| runes.iter().map(|r| r.id).collect::<Vec<_>>();
        let mut secondary = ids(&main.secondary.runes);
        secondary.sort_unstable();
        let mut seen = ids(&view.secondary.runes);
        seen.sort_unstable();
        assert_eq!(seen, secondary);

        let unknown = lcu::live::Runes { primary_style: 1, ..worn(&perks[..6]) };
        assert_eq!(super::worn(&unknown, &data), None, "a style this patch does not have");
    }

    #[tokio::test]
    async fn mock_builds_suit_the_role_and_class() {
        let data = game_data().await;
        let build = |class, role| mock(ChampionId(103), class, role, &patch(), RankFilter::All, &data).unwrap();

        let jungle = resolve(&build("Fighter", Role::Jungle), &data).unwrap().main;
        assert_eq!(jungle.summoner_spells[1].name, "Smite");
        assert!([1101, 1102, 1103].contains(&jungle.starting_items[0].id));

        let mage = resolve(&build("Mage", Role::Middle), &data).unwrap();
        assert_eq!(mage.main.starting_items[0].name, "Doran's Ring");
        for choice in std::iter::once(&mage.main).chain(&mage.alternatives) {
            assert!(choice.core_items.iter().filter(|i| !i.has_tag("Boots")).all(|i| i.has_tag("SpellDamage")));
        }

        assert_eq!(build("Mage", Role::Middle), build("Mage", Role::Middle));
        assert_ne!(build("Mage", Role::Middle).main.runes, build("Mage", Role::Top).main.runes);
    }

    #[tokio::test]
    async fn resolve_rejects_pages_the_client_would_refuse() {
        let data = game_data().await;
        let good = mock(ChampionId(1), "Mage", Role::Middle, &patch(), RankFilter::All, &data).unwrap();
        let broken = |edit: fn(&mut ChampionBuild)| {
            let mut build = good.clone();
            edit(&mut build);
            match resolve(&build, &data) {
                Err(Error::Malformed(why)) => why,
                other => panic!("expected a refusal, got {other:?}"),
            }
        };

        assert_eq!(broken(|b| b.main.runes.primary_style = 1), "unknown rune style");
        assert_eq!(
            broken(|b| b.main.runes.sub_style = b.main.runes.primary_style),
            "secondary style repeats the primary"
        );
        assert_eq!(broken(|b| b.main.runes.perks.swap(0, 1)), "primary rune not in its row");
        assert_eq!(broken(|b| b.main.runes.perks[4] = 1), "unknown secondary rune");
        assert_eq!(
            broken(|b| b.main.runes.perks[5] = b.main.runes.perks[4]),
            "secondary runes must come from two different non-keystone rows"
        );
        assert_eq!(broken(|b| b.main.runes.perks[8] = 5008), "shard not in its row");
        assert_eq!(broken(|b| b.main.core_items.push(1)), "build references an unknown item");
        assert_eq!(broken(|b| b.main.summoner_spells[1] = 999), "unknown summoner spell");
        assert_eq!(broken(|b| b.alternatives[1].core_items[0] = 1), "build references an unknown item");
    }

    #[tokio::test]
    async fn resolve_rejects_a_keystone_used_as_secondary() {
        let data = game_data().await;
        let mut build = mock(ChampionId(1), "Mage", Role::Middle, &patch(), RankFilter::All, &data).unwrap();
        let secondary = data.rune_styles.iter().find(|s| s.id == build.main.runes.sub_style).unwrap();
        build.main.runes.perks[4] = secondary.slots[0][0].id;
        assert!(matches!(resolve(&build, &data), Err(Error::Malformed(_))));
    }

    #[test]
    fn mock_refuses_data_it_cannot_build_from() {
        let empty = GameData {
            rune_styles: vec![],
            items: BTreeMap::default(),
            item_details: vec![],
            summoner_spells: BTreeMap::default(),
        };
        let err = mock(ChampionId(1), "Mage", Role::Middle, &patch(), RankFilter::All, &empty).unwrap_err();
        assert!(matches!(err, Error::Malformed("rune styles do not have four filled rows")));
    }

    #[tokio::test]
    async fn mock_refuses_a_store_without_items() {
        let mut data = game_data().await;
        data.items.clear();
        let err = mock(ChampionId(1), "Mage", Role::Middle, &patch(), RankFilter::All, &data).unwrap_err();
        assert!(matches!(err, Error::Malformed("not enough items to build from")));
    }
}

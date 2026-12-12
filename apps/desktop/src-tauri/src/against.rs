//! The build's next items against the enemy team as it stands: what each one changes about the
//! damage the player deals and takes, worked out from every player's level and items as the Tab
//! scoreboard shows them.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use lcu::live::LiveGame;
use lcu::scoreboard::Line;
use rift_model::{Casting, Effect, Foe, Kit, Stats, effect, ranks_at};
use serde::Serialize;

use crate::ddragon::{Catalog, Item};

/// Items told at once: choices to weigh, never one to buy.
const MAX_OPTIONS: usize = 4;

/// What the build's items change against the enemy team now.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Against {
    /// The enemy team's armor and magic resist from level and items, averaged, in whole points.
    pub armor: u32,
    pub magic_resist: u32,
    /// The build's items the player does not hold, the main build's first, then its alternatives'.
    pub options: Vec<Choice>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    pub item: Item,
    pub effect: Effect,
}

/// A champion's stats at `level` with `items`; `None` for a champion the catalog does not hold.
fn fighter(champion: &str, level: u8, items: &[u32], catalog: &Catalog, store: &BTreeMap<u32, Item>) -> Option<Stats> {
    let base = catalog.champions.iter().find(|c| c.slug == champion)?.base;
    Some(base.at(level) + items.iter().filter_map(|id| store.get(id)).map(|item| item.stats).sum())
}

#[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a resist of a few hundred at most")]
fn whole(value: f64) -> u32 {
    value.round().max(0.0) as u32
}

/// What each of `candidates`, items by id in the order to tell them, changes for the player against
/// the enemy team. With the champions' abilities in `kits`, by champion, also what it changes
/// about the damage of the player's abilities and attacks, and of the enemy team's on the player,
/// whose ranks the game does not show and are taken from their levels. `None` until the scoreboard
/// shows that team, and when no candidate changes anything.
pub fn read(
    game: &LiveGame,
    held: &[u32],
    store: &BTreeMap<u32, Item>,
    catalog: &Catalog,
    kits: &HashMap<String, Arc<Kit>>,
    candidates: impl Iterator<Item = u32>,
) -> Option<Against> {
    let theirs = game.teams.iter().find(|team| !team.players.is_empty() && team.players.iter().all(|p| !p.me))?;
    let own = |champion: &str| catalog.champions.iter().find(|c| c.slug == champion).map(|c| c.base);
    let mut enemies: Vec<Stats> = Vec::new();
    let mut foes: Vec<Foe> = Vec::new();
    for line in &theirs.players {
        let line: &Line = line;
        let Some(stats) = fighter(&line.champion, line.level, &line.items, catalog, store) else { continue };
        let stats = stats.resolved();
        enemies.push(stats);
        if let (Some(kit), Some(base)) = (kits.get(&line.champion), own(&line.champion)) {
            let casting = Casting {
                kit,
                base: base.at(line.level),
                level: line.level,
                ranks: ranks_at(kit, &base, line.level),
                attack_speed: base.attack_speed,
            };
            foes.push(Foe { stats, casting });
        }
    }
    if enemies.is_empty() {
        return None;
    }
    let me = fighter(&game.champion, game.level, held, catalog, store)?;
    let mine = own(&game.champion)?;
    let casting = kits.get(&game.champion).map(|kit| Casting {
        kit,
        base: mine.at(game.level),
        level: game.level,
        ranks: game.ranks,
        attack_speed: mine.attack_speed,
    });
    let mut options: Vec<Choice> = Vec::new();
    for id in candidates {
        if held.contains(&id) || options.iter().any(|o| o.item.id == id) {
            continue;
        }
        let Some(item) = store.get(&id) else { continue };
        let effect = effect(&me, &item.stats, &enemies, casting.as_ref(), &foes);
        if !effect.is_empty() {
            options.push(Choice { item: item.clone(), effect });
        }
    }
    options.truncate(MAX_OPTIONS);
    if options.is_empty() {
        return None;
    }
    #[expect(clippy::cast_precision_loss, reason = "a team of five")]
    let mean = |of: fn(&Stats) -> f64| enemies.iter().map(of).sum::<f64>() / enemies.len() as f64;
    Some(Against { armor: whole(mean(|e| e.armor)), magic_resist: whole(mean(|e| e.magic_resist)), options })
}

#[cfg(test)]
mod tests {
    use lcu::scoreboard::Team;
    use rift_types::{ChampionId, Patch};
    use serde_json::json;

    use super::*;
    use crate::ddragon::{self, ChampionSummary, Ratings};

    const VOID_STAFF: u32 = 3135;
    const ZHONYAS: u32 = 3157;
    const FORCE_OF_NATURE: u32 = 4401;
    const POTION: u32 = 2003;

    /// Ahri and Malphite with their patch 16.23 stats, from Data Dragon.
    fn catalog() -> Catalog {
        let champion = |id: u32, slug: &str, stats: serde_json::Value| ChampionSummary {
            id: ChampionId(id),
            slug: slug.into(),
            name: slug.into(),
            title: String::new(),
            tags: vec![],
            ratings: Ratings { attack: 0, magic: 0, defense: 0 },
            base: serde_json::from_value(stats).unwrap(),
        };
        Catalog {
            version: "16.23.1".into(),
            patch: Patch::from_ddragon_version("16.23.1").unwrap(),
            champions: vec![
                champion(
                    103,
                    "Ahri",
                    json!({ "hp": 590, "hpperlevel": 104, "armor": 21, "armorperlevel": 4.2, "spellblock": 30,
                        "spellblockperlevel": 1.3, "attackdamage": 53, "attackdamageperlevel": 3 }),
                ),
                champion(
                    54,
                    "Malphite",
                    json!({ "hp": 665, "hpperlevel": 104, "armor": 37, "armorperlevel": 4.95, "spellblock": 28,
                        "spellblockperlevel": 2.05, "attackdamage": 62, "attackdamageperlevel": 4 }),
                ),
            ],
        }
    }

    fn line(champion: &str, level: u8, items: &[u32], me: bool) -> Line {
        let mut slots = [0; 7];
        slots[..items.len()].copy_from_slice(items);
        Line {
            riot_id: None,
            champion: champion.into(),
            role: None,
            level,
            kills: 0,
            deaths: 0,
            assists: 0,
            cs: 0,
            gold: None,
            damage: None,
            damage_taken: None,
            damage_turrets: None,
            damage_objectives: None,
            vision: None,
            wards_placed: None,
            wards_killed: None,
            items: slots,
            spells: None,
            skin: None,
            me,
        }
    }

    /// Ahri at level 1 against `enemies`.
    fn game(enemies: Vec<Line>) -> LiveGame {
        LiveGame {
            champion: "Ahri".into(),
            level: 1,
            teams: [
                Team { won: None, players: vec![line("Ahri", 1, &[], true)] },
                Team { won: None, players: enemies },
            ],
            ..LiveGame::default()
        }
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-6
    }

    #[tokio::test]
    async fn tells_what_each_item_changes_against_the_enemy_team_as_it_stands() {
        let store = ddragon::tests::game_data().await.items;
        let game = game(vec![line("Malphite", 1, &[], false), line("Malphite", 1, &[FORCE_OF_NATURE], false)]);
        let force = store[&FORCE_OF_NATURE].stats.magic_resist;
        assert!(force > 0.0, "the fixture holds the item's stat block");
        let found = read(
            &game,
            &[],
            &store,
            &catalog(),
            &HashMap::new(),
            [VOID_STAFF, ZHONYAS, POTION, VOID_STAFF].into_iter(),
        )
        .unwrap();
        assert_eq!((found.armor, found.magic_resist), (37, whole(28.0 + force / 2.0)));
        assert_eq!(found.options.iter().map(|o| o.item.id).collect::<Vec<_>>(), [VOID_STAFF, ZHONYAS]);

        // 95 ability power, 40% of their magic resist ignored: 28, and 28 with Force of Nature's.
        let staff = found.options[0].effect.magic_dealt.unwrap();
        let landed = 95.0 * (100.0 / (100.0 + 28.0 * 0.6) + 100.0 / (100.0 + (28.0 + force) * 0.6)) / 2.0;
        assert!(staff.before == 0.0 && close(staff.after, landed), "{staff:?} against {landed}");
        assert_eq!(found.options[0].effect.physical_taken, None);

        // Zhonya's armor takes off both Malphites' 62 attack damage: 21 armor before it.
        let hourglass = found.options[1].effect.physical_taken.unwrap();
        let armor = store[&ZHONYAS].stats.armor;
        assert!(close(hourglass.before, 2.0 * 62.0 * 100.0 / 121.0));
        assert!(close(hourglass.after, 2.0 * 62.0 * 100.0 / (121.0 + armor)));
    }

    #[tokio::test]
    async fn says_nothing_without_an_enemy_team_or_an_item_that_changes_anything() {
        let store = ddragon::tests::game_data().await.items;
        assert_eq!(read(&game(vec![]), &[], &store, &catalog(), &HashMap::new(), [VOID_STAFF].into_iter()), None);
        let enemies = || vec![line("Malphite", 3, &[], false)];
        assert_eq!(read(&game(enemies()), &[], &store, &catalog(), &HashMap::new(), [POTION].into_iter()), None);
        assert_eq!(
            read(&game(enemies()), &[VOID_STAFF], &store, &catalog(), &HashMap::new(), [VOID_STAFF].into_iter()),
            None
        );
        assert_eq!(
            read(
                &game(vec![line("Nobody", 3, &[], false)]),
                &[],
                &store,
                &catalog(),
                &HashMap::new(),
                [VOID_STAFF].into_iter()
            ),
            None
        );
    }
}

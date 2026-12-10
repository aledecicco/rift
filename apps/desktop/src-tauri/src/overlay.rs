//! What the in-game overlay shows: the build chosen before the game, checked against the player's
//! levels and items. It repeats the build's own plan and adds nothing the game does not show.

use std::collections::BTreeMap;

use lcu::live::LiveGame;
use rift_types::{Ability, Benchmark, Role, Spread};
use serde::Serialize;

use crate::builds::BuildView;
use crate::ddragon::Item;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Overlay {
    /// Data Dragon version, for icons.
    pub version: String,
    pub champion: String,
    pub role: Role,
    pub cs_per_minute: f64,
    pub next_skill: Option<NextSkill>,
    /// The build's skill points, level by level.
    pub skill_order: Vec<Ability>,
    pub items: Vec<BuildItem>,
    /// The first item of `items` the player does not own. `None` once they own the whole path, or
    /// when the store data cannot price it.
    pub next_item: Option<NextItem>,
    /// The player's focus goal, filled in by the caller.
    pub goal: Option<crate::goals::Progress>,
    /// The player's CS against players on the same champion, role and patch at this minute.
    pub pace: Option<Pace>,
    /// The jungle clear against the player's fastest, filled in by the caller.
    pub clear: Option<crate::clear::Split>,
    /// When the jungle clear's camps come back, soonest first, filled in by the caller.
    pub respawns: Vec<crate::clear::Respawn>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Pace {
    pub cs: u32,
    /// Where CS usually stands at this point of the game.
    pub typical: Spread,
    pub standing: Standing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Standing {
    /// Above the middle half of players.
    Ahead,
    Even,
    /// Below the middle half of players.
    Behind,
}

/// Pace is quiet until lanes settle, and stops where the benchmark's data does.
const PACE_FROM_MINUTE: f64 = 3.0;

/// The benchmark at `time` seconds, between its minute marks. Minute 0 is no CS at all.
fn typical_at(spreads: &[Spread], time: f64) -> Option<Spread> {
    let minute = time / 60.0;
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a game's minute count")]
    let whole = minute.floor() as usize;
    let mark =
        |m: usize| if m == 0 { Some(Spread { low: 0.0, mid: 0.0, high: 0.0 }) } else { spreads.get(m - 1).copied() };
    let (before, after) = (mark(whole)?, mark(whole + 1)?);
    let t = minute.fract();
    let mix = |a: f64, b: f64| a + (b - a) * t;
    Some(Spread {
        low: mix(before.low, after.low),
        mid: mix(before.mid, after.mid),
        high: mix(before.high, after.high),
    })
}

#[must_use]
pub fn pace(game: &LiveGame, benchmark: &Benchmark) -> Option<Pace> {
    if game.game_time < PACE_FROM_MINUTE * 60.0 {
        return None;
    }
    let typical = typical_at(&benchmark.cs, game.game_time)?;
    let cs = f64::from(game.creep_score);
    let standing = if cs > typical.high {
        Standing::Ahead
    } else if cs < typical.low {
        Standing::Behind
    } else {
        Standing::Even
    };
    Some(Pace { cs: game.creep_score, typical, standing })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct NextSkill {
    pub ability: Ability,
    /// A skill point is waiting for it now, rather than at a later level.
    pub now: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BuildItem {
    pub item: Item,
    pub owned: bool,
}

/// The build's next item, as the shop prices it for the player.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct NextItem {
    /// Gold still missing for it, once the parts the player holds are counted.
    pub gold: u32,
    /// Its recipe's parts: those the player lacks, cheapest first, then those they hold.
    pub parts: Vec<Part>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Part {
    pub item: Item,
    /// What the shop asks for it, less any of its own parts the player holds. `None` when held.
    pub price: Option<u32>,
    /// The gold in hand covers `price`.
    pub affordable: bool,
}

/// `store` is every item in the shop, by ID, to price the next item's components.
#[must_use]
pub fn derive(
    game: &LiveGame,
    version: &str,
    champion: &str,
    build: &BuildView,
    store: &BTreeMap<u32, Item>,
    benchmark: Option<&Benchmark>,
) -> Overlay {
    let main = &build.main;
    let next_item = main.core_items.iter().find(|item| !game.items.contains(&item.id));
    Overlay {
        version: version.to_owned(),
        champion: champion.to_owned(),
        role: build.role,
        cs_per_minute: game.cs_per_minute(),
        next_skill: next_skill(&main.skill_order, game.ranks, game.level),
        skill_order: main.skill_order.clone(),
        items: main
            .core_items
            .iter()
            .map(|item| BuildItem { item: item.clone(), owned: game.items.contains(&item.id) })
            .collect(),
        next_item: next_item.and_then(|item| priced(item.id, game, store)),
        goal: None,
        clear: None,
        respawns: Vec::new(),
        pace: benchmark.and_then(|b| pace(game, b)),
    }
}

/// Item `id` as the shop prices it for the player in `game`, part by part. `None` when a part of
/// its recipe is not in `store`.
fn priced(id: u32, game: &LiveGame, store: &BTreeMap<u32, Item>) -> Option<NextItem> {
    let mut held = game.items.clone();
    let mut parts = store
        .get(&id)?
        .from
        .iter()
        .map(|&part| {
            let price = if let Some(at) = held.iter().position(|&h| h == part) {
                held.swap_remove(at);
                None
            } else {
                Some(shop_price(part, &mut held, store)?)
            };
            let affordable = price.is_some_and(|p| p <= game.current_gold);
            Some(Part { item: store.get(&part)?.clone(), price, affordable })
        })
        .collect::<Option<Vec<_>>>()?;
    parts.sort_by_key(|p| p.price.map_or((true, 0), |price| (false, price)));
    let gold = shop_price(id, &mut game.items.clone(), store)?.saturating_sub(game.current_gold);
    Some(NextItem { gold, parts })
}

/// What the shop asks for item `id` from a player holding `held`: its full price less each
/// component in `held`, which buying it uses up. A part not held is priced the same way from its
/// own parts. `None` when a part of the recipe is not in `store`.
fn shop_price(id: u32, held: &mut Vec<u32>, store: &BTreeMap<u32, Item>) -> Option<u32> {
    let item = store.get(&id)?;
    item.from.iter().try_fold(item.gold, |price, &part| {
        let full = store.get(&part)?.gold;
        let paid = if let Some(at) = held.iter().position(|&h| h == part) {
            held.swap_remove(at);
            full
        } else {
            full.checked_sub(shop_price(part, held, store)?)?
        };
        price.checked_sub(paid)
    })
}

/// The first point of `order` the player has not spent. A player who strays from the order keeps
/// getting the build's next point for each skill, so one early mistake does not stall the advice.
fn next_skill(order: &[Ability], ranks: [u8; 4], level: u8) -> Option<NextSkill> {
    let mut planned = [0u8; 4];
    order.iter().enumerate().find_map(|(i, &ability)| {
        planned[ability as usize] += 1;
        (planned[ability as usize] > ranks[ability as usize])
            .then(|| NextSkill { ability, now: i < usize::from(level) })
    })
}

#[cfg(test)]
mod tests {
    use rift_types::RankFilter;

    use super::*;
    use crate::{builds, ddragon};

    use Ability::{E, Q, R, W};

    fn game(level: u8, ranks: [u8; 4], items: &[u32]) -> LiveGame {
        LiveGame {
            game_time: 600.0,
            champion: "Ahri".into(),
            position: Some(Role::Middle),
            level,
            ranks,
            creep_score: 75,
            deaths: 0,
            items: items.to_vec(),
            ..LiveGame::default()
        }
    }

    async fn build() -> BuildView {
        let data = ddragon::tests::game_data().await;
        let patch = rift_types::Patch::from_ddragon_version("16.23.1").unwrap();
        let build = builds::mock(ddragon::tests::ahri().id, "Mage", Role::Middle, &patch, RankFilter::Emerald, &data);
        builds::resolve(&build.unwrap(), &data).unwrap()
    }

    #[test]
    fn follows_the_skill_order_one_point_at_a_time() {
        let order = [Q, W, E, Q, Q, R];
        assert_eq!(next_skill(&order, [0, 0, 0, 0], 1), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 0, 0, 0], 1), Some(NextSkill { ability: W, now: false }), "for level 2");
        assert_eq!(next_skill(&order, [2, 1, 1, 0], 5), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 0], 6), Some(NextSkill { ability: R, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 1], 6), None, "the order is done");
    }

    #[test]
    fn a_player_off_the_order_gets_the_points_still_missing() {
        let order = [Q, W, E, Q, Q, R];
        // W at level 1 instead of Q: Q is still owed.
        assert_eq!(next_skill(&order, [0, 1, 0, 0], 2), Some(NextSkill { ability: Q, now: true }));
        // Two points in E: the build's points in Q come next, then R.
        assert_eq!(next_skill(&order, [1, 1, 2, 0], 4), Some(NextSkill { ability: Q, now: true }));
    }

    fn benchmark() -> Benchmark {
        let spread = |mid: f64| Spread { low: mid - 10.0, mid, high: mid + 10.0 };
        Benchmark {
            champion: rift_types::ChampionId(103),
            role: Role::Middle,
            patch: rift_types::Patch::from_ddragon_version("16.23.1").unwrap(),
            rank: RankFilter::All,
            games: 500,
            cs: (1..=20).map(|m| spread(f64::from(m) * 7.0)).collect(),
            gold: vec![],
            core_item_times: vec![],
        }
    }

    fn at(minutes: f64, cs: u32) -> LiveGame {
        LiveGame { game_time: minutes * 60.0, creep_score: cs, ..game(6, [3, 1, 1, 1], &[]) }
    }

    #[test]
    fn pace_compares_cs_with_the_middle_half_of_players() {
        let benchmark = benchmark();
        let even = pace(&at(10.0, 75), &benchmark).unwrap();
        assert_eq!((even.typical.mid, even.standing), (70.0, Standing::Even));
        assert_eq!(pace(&at(10.0, 81), &benchmark).unwrap().standing, Standing::Ahead);
        assert_eq!(pace(&at(10.0, 59), &benchmark).unwrap().standing, Standing::Behind);

        let between = pace(&at(9.5, 66), &benchmark).unwrap();
        assert!((between.typical.mid - 66.5).abs() < 1e-9, "half way between minutes 9 and 10");
    }

    #[test]
    fn pace_waits_for_lanes_and_stops_where_the_data_does() {
        let benchmark = benchmark();
        assert_eq!(pace(&at(2.5, 10), &benchmark), None);
        assert!(pace(&at(3.0, 21), &benchmark).is_some());
        assert!(pace(&at(19.5, 140), &benchmark).is_some());
        assert_eq!(pace(&at(20.0, 140), &benchmark), None, "no minute 21 to reach towards");
        assert_eq!(typical_at(&benchmark.cs, 30.0).map(|s| s.mid), Some(3.5), "from nothing at the start");
    }

    #[tokio::test]
    async fn checks_off_the_core_items_the_player_owns() {
        let build = build().await;
        let store = ddragon::tests::game_data().await.items;
        let first = build.main.core_items[0].id;

        let overlay = derive(&game(9, [5, 1, 3, 0], &[first, 1055, 3340]), "16.23.1", "Ahri", &build, &store, None);

        assert_eq!(overlay.items.len(), build.main.core_items.len());
        assert!(overlay.items[0].owned);
        assert!(overlay.items[1..].iter().all(|i| !i.owned));
        assert_eq!(overlay.role, Role::Middle);
        assert!((overlay.cs_per_minute - 7.5).abs() < 1e-9);
        assert_eq!(overlay.skill_order, build.main.skill_order);
    }

    #[tokio::test]
    async fn prices_the_next_item_with_the_components_the_player_holds() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Luden's Echo, Sorcerer's Shoes, Rabadon's Deathcap.
        build.main.core_items = [6655, 3020, 3089].map(|id| store[&id].clone()).to_vec();
        let gold_for = |items: &[u32], gold: u32| {
            let game = LiveGame { current_gold: gold, ..game(9, [5, 1, 3, 0], items) };
            derive(&game, "16.23.1", "Ahri", &build, &store, None).next_item.map(|next| next.gold)
        };

        assert_eq!(gold_for(&[3340], 412), Some(2750 - 412), "nothing of it built yet");
        // Lost Chapter, and Hextech Alternator's two Amplifying Tomes: 2750 - 1200 - 2 * 400 - 412.
        assert_eq!(gold_for(&[3802, 1052, 1052, 3340], 412), Some(338));
        assert_eq!(gold_for(&[6655, 1001], 500), Some(1100 - 300 - 500), "Sorcerer's Shoes over the Boots");
        assert_eq!(gold_for(&[6655, 1001], 900), Some(0), "the gold is there");
        assert_eq!(gold_for(&[6655, 3020, 1058], 0), Some(3500 - 1200), "one of the two rods held");
        assert_eq!(gold_for(&[6655, 3020, 3089], 0), None, "the path is done");

        // Bloodsong upgrades a support item the shop does not sell.
        build.main.core_items = vec![store[&3877].clone()];
        assert_eq!(derive(&game(9, [5, 1, 3, 0], &[]), "16.23.1", "Ahri", &build, &store, None).next_item, None);
    }

    #[tokio::test]
    async fn lists_the_next_item_s_parts_cheapest_first_marking_those_in_reach_and_those_held() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Black Cleaver: Phage (Ruby Crystal, Long Sword), Kindlegem, Pickaxe.
        build.main.core_items = vec![store[&3071].clone()];
        let parts_for = |items: &[u32], gold: u32| {
            let game = LiveGame { current_gold: gold, ..game(9, [5, 1, 3, 0], items) };
            let next = derive(&game, "16.23.1", "Ahri", &build, &store, None).next_item.unwrap();
            next.parts.into_iter().map(|p| (p.item.id, p.price, p.affordable)).collect::<Vec<_>>()
        };

        assert_eq!(
            parts_for(&[], 850),
            [(3067, Some(800), true), (1037, Some(875), false), (3044, Some(1100), false)],
            "cheapest first, and only Kindlegem in reach"
        );
        assert_eq!(
            parts_for(&[1036, 3067], 700),
            [(3044, Some(750), false), (1037, Some(875), false), (3067, None, false)],
            "Phage less the Long Sword held, and the Kindlegem held last"
        );
    }

    #[tokio::test]
    async fn the_recorded_game_has_a_skill_to_level_at_every_snapshot_until_the_order_ends() {
        let build = build().await;
        let store = ddragon::tests::game_data().await.items;
        for name in ["early", "mid", "late"] {
            let path = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
            let data = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
            let game = lcu::live::parse(&data).unwrap();
            let overlay = derive(&game, "16.23.1", "Viego", &build, &store, None);
            if game.level < 18 {
                assert!(overlay.next_skill.is_some(), "{name}");
            }
        }
    }
}

//! What the in-game overlay shows: the build chosen before the game, checked against the player's
//! levels and items, the player's own numbers, and the lane opponent as the Tab scoreboard shows
//! them. It repeats the build's own plan and adds nothing the game does not show.

use std::collections::BTreeMap;

use crit_types::{Ability, Benchmark, Role, Spread};
use lcu::live::LiveGame;
use serde::Serialize;

use crate::builds::BuildView;
use crate::ddragon::Item;
use crate::history::Death;

/// The overlay's widgets, each a window of its own over the game, so the player puts each where
/// they look for it. All hear the same `Overlay` and draw their own lines of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Widget {
    /// The player's own numbers.
    Pace,
    /// The player's level and CS against the lane opponent's.
    Lane,
    /// A jungler's first clear and when its camps come back.
    Jungle,
    /// The skill to level, the next item and the build path.
    Build,
    /// The death recap, while the player is dead.
    Death,
    /// The lane opponent's power spikes, for a few seconds after each.
    Spikes,
}

impl Widget {
    /// Top to bottom within each column, as they stack until the player moves them.
    pub const ALL: [Self; 6] = [Self::Pace, Self::Lane, Self::Jungle, Self::Build, Self::Death, Self::Spikes];
    /// Every widget's width.
    pub const WIDTH: f64 = 220.0;

    /// Which column it stands in until the player moves it, from the right: the widgets that show
    /// all game in the first, the ones that come and go in the second, so the first ends above the
    /// minimap.
    #[must_use]
    pub const fn column(self) -> u8 {
        match self {
            Self::Pace | Self::Lane | Self::Jungle | Self::Build => 0,
            Self::Death | Self::Spikes => 1,
        }
    }

    /// Its window's label, by which the page knows which widget to draw.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::Pace => "overlay-pace",
            Self::Lane => "overlay-lane",
            Self::Build => "overlay-build",
            Self::Death => "overlay-death",
            Self::Jungle => "overlay-jungle",
            Self::Spikes => "overlay-spikes",
        }
    }

    /// Its window's height: room for every line it can show at once, as measured in the preview.
    #[must_use]
    pub const fn height(self) -> f64 {
        match self {
            // Four lines each (145px): CS a minute, the goal, CS and vision; a finished item and an
            // ultimate at once, two lines each.
            Self::Pace | Self::Spikes => 148.0,
            // Level and CS against the lane opponent's: two lines (87px).
            Self::Lane => 90.0,
            // The first clear, the next camp and the next buff: three lines (116px).
            Self::Jungle => 119.0,
            // The respawn, the killer, three causes and the goal: six lines (203px).
            Self::Death => 206.0,
            // Skill, max, next item, gold, its parts on two rows, and path (225px).
            Self::Build => 228.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Overlay {
    /// Data Dragon version, for icons.
    pub version: String,
    pub champion: String,
    pub role: Role,
    /// Whole seconds since the game started, for the countdowns to `respawns`.
    pub time: u32,
    /// The player's minions and monsters. The game counts them in tens; `CsCount` counts on between.
    pub cs: u32,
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
    /// The player's level, for the lane opponent's.
    pub level: u8,
    /// The player's vision score, filled in by the caller.
    pub vision: Option<Vision>,
    /// The enemy in the player's role, filled in by the caller.
    pub opponent: Option<Opponent>,
    /// What just made the lane opponent stronger, filled in by the caller.
    pub spikes: Vec<Spike>,
    /// While the player is dead, filled in by the caller.
    pub dead: Option<Dead>,
}

/// What the game's record says about the moment, for the overlay to fill itself in with.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Seen {
    pub clear: Option<crate::clear::Split>,
    pub respawns: Vec<crate::clear::Respawn>,
    /// Each death so far, as the after-game review keeps them.
    pub deaths: Vec<Death>,
    /// The items the lane opponent got in the last `FINISHED_FOR` seconds, the latest first.
    pub opponent_got: Vec<u32>,
    /// The level (6, 11 or 16) the lane opponent reached in the last `FINISHED_FOR` seconds.
    pub opponent_ultimate: Option<u8>,
    /// The player's own vision score by this moment in their games in the role, once enough say.
    pub usual_vision: Option<Spread>,
    /// The player's CS and the lane opponent's, counted on between the game's tens.
    pub cs: Option<u32>,
    pub opponent_cs: Option<u32>,
}

/// The most a player's CS is counted on past the ten the game last showed.
const PAST_A_TEN: u32 = 9;

/// A player's CS between the tens the game counts it in: the ten it last showed, and on from
/// there at the pace the ten before took. It never passes the next ten before the game shows it.
#[derive(Debug, Clone, Copy, Default)]
pub struct CsCount {
    shown: u32,
    /// When the game first showed `shown`; `None` when it already stood there as the count began.
    since: Option<f64>,
    /// CS a second over the latest ten.
    pace: Option<f64>,
    started: bool,
}

impl CsCount {
    pub fn update(&mut self, shown: u32, at: f64) {
        if !self.started {
            // A count that begins at nothing knows when that was: the game's start.
            *self = Self { shown, since: (shown == 0).then_some(0.0), pace: None, started: true };
        } else if shown > self.shown {
            self.pace =
                self.since.filter(|&since| at > since).map(|since| f64::from(shown - self.shown) / (at - since));
            (self.shown, self.since) = (shown, Some(at));
        }
    }

    #[must_use]
    pub fn at(&self, at: f64) -> u32 {
        let (Some(since), Some(pace)) = (self.since, self.pace) else { return self.shown };
        #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "clamped to nine")]
        let past = (pace * (at - since)).clamp(0.0, f64::from(PAST_A_TEN)) as u32;
        self.shown + past
    }
}

impl Overlay {
    /// The overlay with what the game's record has seen of the moment. `name` names a champion by
    /// its Data Dragon id.
    #[must_use]
    pub fn seen(self, game: &LiveGame, seen: Seen, store: &BTreeMap<u32, Item>, name: impl Fn(&str) -> String) -> Self {
        let cs = seen.cs.unwrap_or(self.cs);
        Self {
            cs,
            cs_per_minute: if game.game_time < 60.0 { 0.0 } else { f64::from(cs) / (game.game_time / 60.0) },
            pace: self.pace.map(|pace| Pace { cs, standing: Standing::of(f64::from(cs), pace.typical), ..pace }),
            clear: seen.clear,
            respawns: seen.respawns,
            vision: Some(vision(game, seen.usual_vision)),
            opponent: opponent(game, &name)
                .map(|o| Opponent { cs: o.cs.map(|cs| seen.opponent_cs.unwrap_or(cs)), ..o }),
            spikes: spikes(game, &seen.opponent_got, seen.opponent_ultimate, store, &name),
            dead: dead(game, &seen.deaths, &name),
            ..self
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Vision {
    pub score: u32,
    /// The player's own usual by this moment, `None` until enough of their games say.
    pub usual: Option<Usual>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Usual {
    pub typical: Spread,
    pub standing: Standing,
}

/// The enemy in the player's role, as the Tab scoreboard shows them.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Opponent {
    /// Their champion's name.
    pub champion: String,
    pub level: u8,
    /// Their minions and monsters. The game counts them in tens; `CsCount` counts on between.
    /// `None` for an enemy jungler: the game tells only part of theirs, leaving out the camps they
    /// clear out of the player's team's sight. It told 30 for a Kha'Zix the Tab scoreboard showed
    /// at 106.
    pub cs: Option<u32>,
}

/// Something the Tab scoreboard just showed that makes the lane opponent stronger.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Spike {
    /// They finished a legendary item.
    Item {
        /// Their champion's name.
        champion: String,
        item: Item,
    },
    /// Their ultimate came, or grew a rank.
    Ultimate { champion: String, level: u8 },
}

/// The player waiting to respawn, and the death they are waiting out.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Dead {
    /// Seconds until the player is back.
    pub respawn: f64,
    /// The death as the after-game review keeps it. `None` until the game announces it.
    pub death: Option<Death>,
    /// The killer's champion name. `None` for a turret, minion or monster.
    pub killer: Option<String>,
}

/// Seconds the overlay warns of a power spike of the lane opponent's.
pub const FINISHED_FOR: f64 = 20.0;
/// Gold from which an item that builds into nothing is a legendary. Data Dragon marks no rarity.
/// Every legendary costs 2,200 or more (support items are the cheapest), and no other finished
/// item more than 1,500 (Mejai's Soulstealer). Recipe depth would not do: Infinity Edge and
/// Rabadon's Deathcap are built from basic items only, and the tier-3 boots are as deep as any
/// legendary.
const LEGENDARY_GOLD: u32 = 2_000;

fn legendary(item: &Item) -> bool {
    item.finished && item.gold >= LEGENDARY_GOLD
}

/// The lane opponent, as the Tab scoreboard shows them.
fn opponent(game: &LiveGame, name: impl Fn(&str) -> String) -> Option<Opponent> {
    let line = game.lane_opponent()?;
    let cs = (game.position != Some(Role::Jungle)).then_some(line.cs);
    Some(Opponent { champion: name(&line.champion), level: line.level, cs })
}

/// The lane opponent's power spikes of the last `FINISHED_FOR` seconds: the latest item of `got`
/// that is a legendary they still hold, then the level `ultimate` at which their ultimate came or
/// grew.
fn spikes(
    game: &LiveGame,
    got: &[u32],
    ultimate: Option<u8>,
    store: &BTreeMap<u32, Item>,
    name: impl Fn(&str) -> String,
) -> Vec<Spike> {
    let Some(line) = game.lane_opponent() else { return Vec::new() };
    let finished =
        got.iter().filter(|id| line.items.contains(id)).filter_map(|id| store.get(id)).find(|i| legendary(i));
    let item = finished.map(|item| Spike::Item { champion: name(&line.champion), item: item.clone() });
    let level = ultimate.map(|level| Spike::Ultimate { champion: name(&line.champion), level });
    item.into_iter().chain(level).collect()
}

/// While the player is dead: the countdown, and the latest of `deaths` once the game has announced
/// the one they are waiting out.
fn dead(game: &LiveGame, deaths: &[Death], name: impl Fn(&str) -> String) -> Option<Dead> {
    let respawn = game.respawn?;
    let death = deaths.last().filter(|_| deaths.len() == game.deaths as usize).cloned();
    let killer = death.as_ref().and_then(|d| d.killer.as_deref()).map(name);
    Some(Dead { respawn, death, killer })
}

/// The player's vision score, and from when lanes settle where it stands against `usual`, their
/// own by this moment.
fn vision(game: &LiveGame, usual: Option<Spread>) -> Vision {
    let usual = usual.filter(|_| game.game_time >= SETTLED_MINUTE * 60.0);
    Vision {
        score: game.vision_score,
        usual: usual.map(|typical| Usual { typical, standing: Standing::of(f64::from(game.vision_score), typical) }),
    }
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

impl Standing {
    /// Where `value` stands against the middle half of `typical`.
    fn of(value: f64, typical: Spread) -> Self {
        if value > typical.high {
            Self::Ahead
        } else if value < typical.low {
            Self::Behind
        } else {
            Self::Even
        }
    }
}

/// Vision has no usual to stand against until lanes settle.
const SETTLED_MINUTE: f64 = 3.0;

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
    let typical = typical_at(&benchmark.cs, game.game_time)?;
    // Quiet until there is CS to speak of: the player's first, or the first players usually have by
    // now. It stops where the benchmark's data does.
    if game.creep_score == 0 && typical.mid < 1.0 {
        return None;
    }
    Some(Pace { cs: game.creep_score, typical, standing: Standing::of(f64::from(game.creep_score), typical) })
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

/// `store` is every item in the shop, by ID, to price the next item's components. `free_ranks` is
/// how many ranks of the ultimate the champion has without spending a point.
#[must_use]
pub fn derive(
    game: &LiveGame,
    version: &str,
    champion: &str,
    free_ranks: u8,
    build: &BuildView,
    store: &BTreeMap<u32, Item>,
    benchmark: Option<&Benchmark>,
) -> Overlay {
    let main = &build.main;
    let items = path(&main.core_items, &game.items, store);
    let next_item = items.iter().find(|step| !step.owned).and_then(|step| priced(step.item.id, game, store));
    Overlay {
        version: version.to_owned(),
        champion: champion.to_owned(),
        role: build.role,
        time: crate::live_view::whole(game.game_time),
        cs: game.creep_score,
        cs_per_minute: game.cs_per_minute(),
        next_skill: next_skill(&main.skill_order, game.ranks, game.level, free_ranks),
        skill_order: main.skill_order.clone(),
        items,
        next_item,
        goal: None,
        clear: None,
        respawns: Vec::new(),
        pace: benchmark.and_then(|b| pace(game, b)),
        level: game.level,
        vision: None,
        opponent: None,
        spikes: Vec::new(),
        dead: None,
    }
}

/// The build's items as the player follows them. The player wears one pair of boots, so whichever
/// pair they upgraded to takes the place of the build's: another pair is their answer to this
/// game, not a step still to buy. The first pair, which every pair is built from, takes no place.
fn path(core: &[Item], held: &[u32], store: &BTreeMap<u32, Item>) -> Vec<BuildItem> {
    let worn = held.iter().filter_map(|id| store.get(id)).find(|item| item.has_tag("Boots") && !item.from.is_empty());
    core.iter()
        .map(|item| match worn {
            Some(boots) if item.has_tag("Boots") && !held.contains(&item.id) => {
                BuildItem { item: boots.clone(), owned: true }
            }
            _ => BuildItem { item: item.clone(), owned: held.contains(&item.id) },
        })
        .collect()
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
/// A point waits for it now only while the player has one unspent: fewer points spent than levels
/// gained. Spending it on another skill than the one named uses it up all the same. `free_ranks`
/// of the ultimate came without a point, so they count as neither spent nor planned.
fn next_skill(order: &[Ability], mut ranks: [u8; 4], level: u8, free_ranks: u8) -> Option<NextSkill> {
    let ultimate = &mut ranks[Ability::R as usize];
    *ultimate = ultimate.saturating_sub(free_ranks);
    let spent: u32 = ranks.iter().map(|&r| u32::from(r)).sum();
    let now = spent < u32::from(level);
    let mut planned = [0u8; 4];
    order.iter().find_map(|&ability| {
        planned[ability as usize] += 1;
        (planned[ability as usize] > ranks[ability as usize]).then_some(NextSkill { ability, now })
    })
}

#[cfg(test)]
mod tests {
    use crit_types::RankFilter;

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
        let patch = crit_types::Patch::from_ddragon_version("16.23.1").unwrap();
        let build = builds::mock(ddragon::tests::ahri().id, "Mage", Role::Middle, &patch, RankFilter::Emerald, &data);
        builds::resolve(&build.unwrap(), &data).unwrap()
    }

    #[test]
    fn follows_the_skill_order_one_point_at_a_time() {
        let order = [Q, W, E, Q, Q, R];
        assert_eq!(next_skill(&order, [0, 0, 0, 0], 1, 0), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 0, 0, 0], 1, 0), Some(NextSkill { ability: W, now: false }), "for level 2");
        assert_eq!(next_skill(&order, [2, 1, 1, 0], 5, 0), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 0], 6, 0), Some(NextSkill { ability: R, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 1], 6, 0), None, "the order is done");
    }

    #[test]
    fn a_player_off_the_order_gets_the_points_still_missing() {
        let order = [Q, W, E, Q, Q, R];
        // W at level 1 instead of Q: Q is still owed, for the point of level 2.
        assert_eq!(next_skill(&order, [0, 1, 0, 0], 1, 0), Some(NextSkill { ability: Q, now: false }));
        assert_eq!(next_skill(&order, [0, 1, 0, 0], 2, 0), Some(NextSkill { ability: Q, now: true }));
        // Two points in E: the build's points in Q come next, then R.
        assert_eq!(next_skill(&order, [1, 1, 2, 0], 4, 0), Some(NextSkill { ability: Q, now: false }));
        assert_eq!(next_skill(&order, [1, 1, 2, 0], 5, 0), Some(NextSkill { ability: Q, now: true }));
    }

    #[test]
    fn a_point_spent_on_another_skill_than_the_one_named_is_spent() {
        let order = [Q, W, E, Q, Q, R];
        // Level 4 names Q; the player takes W instead. No point waits, so nothing glows.
        assert_eq!(next_skill(&order, [1, 1, 1, 0], 4, 0), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 2, 1, 0], 4, 0), Some(NextSkill { ability: Q, now: false }));
        // Two levels gained without spending: a point still waits after the first is spent.
        assert_eq!(next_skill(&order, [1, 2, 1, 0], 6, 0).map(|s| s.now), Some(true));
    }

    #[test]
    fn an_ultimate_that_starts_with_a_rank_took_no_point() {
        // Elise, Karma, Nidalee and Jayce have R at rank 1 from the first level.
        let order = [Q, W, E, Q, Q, R];
        assert_eq!(next_skill(&order, [0, 0, 0, 1], 1, 1), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 0, 0, 1], 1, 1), Some(NextSkill { ability: W, now: false }));
        // At 6 the ultimate's point is the first it takes.
        assert_eq!(next_skill(&order, [3, 1, 1, 1], 6, 1), Some(NextSkill { ability: R, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 2], 6, 1), None);
    }

    fn benchmark() -> Benchmark {
        let spread = |mid: f64| Spread { low: mid - 10.0, mid, high: mid + 10.0 };
        Benchmark {
            champion: crit_types::ChampionId(103),
            role: Role::Middle,
            patch: crit_types::Patch::from_ddragon_version("16.23.1").unwrap(),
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
    fn pace_waits_for_the_first_cs_and_stops_where_the_data_does() {
        let benchmark = benchmark();
        assert_eq!(pace(&at(0.1, 0), &benchmark), None, "nobody has CS yet");
        assert!(pace(&at(0.1, 4), &benchmark).is_some(), "the player's first");
        assert!(pace(&at(1.0, 0), &benchmark).is_some(), "players usually have some by now");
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

        let overlay = derive(&game(9, [5, 1, 3, 0], &[first, 1055, 3340]), "16.23.1", "Ahri", 0, &build, &store, None);

        assert_eq!(overlay.items.len(), build.main.core_items.len());
        assert!(overlay.items[0].owned);
        assert!(overlay.items[1..].iter().all(|i| !i.owned));
        assert_eq!(overlay.role, Role::Middle);
        assert!((overlay.cs_per_minute - 7.5).abs() < 1e-9);
        assert_eq!(overlay.skill_order, build.main.skill_order);
    }

    #[tokio::test]
    async fn another_pair_of_boots_takes_the_place_of_the_builds() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Luden's Echo, Sorcerer's Shoes, Rabadon's Deathcap; the player buys Mercury's Treads.
        build.main.core_items = [6655, 3020, 3089].map(|id| store[&id].clone()).to_vec();
        let path = |items: &[u32]| {
            let overlay = derive(&game(9, [5, 1, 3, 0], items), "16.23.1", "Ahri", 0, &build, &store, None);
            let next = overlay.items.iter().find(|i| !i.owned).map(|i| i.item.id);
            (overlay.items.iter().map(|i| (i.item.id, i.owned)).collect::<Vec<_>>(), next)
        };

        assert_eq!(path(&[6655, 3111]), (vec![(6655, true), (3111, true), (3089, false)], Some(3089)));
        assert_eq!(path(&[6655, 3020]).0[1], (3020, true), "the build's own pair stays itself");
        assert_eq!(
            path(&[6655, 1001]),
            (vec![(6655, true), (3020, false), (3089, false)], Some(3020)),
            "the first pair is a part of the build's, not another pair"
        );
    }

    #[tokio::test]
    async fn prices_the_next_item_with_the_components_the_player_holds() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Luden's Echo, Sorcerer's Shoes, Rabadon's Deathcap.
        build.main.core_items = [6655, 3020, 3089].map(|id| store[&id].clone()).to_vec();
        let gold_for = |items: &[u32], gold: u32| {
            let game = LiveGame { current_gold: gold, ..game(9, [5, 1, 3, 0], items) };
            derive(&game, "16.23.1", "Ahri", 0, &build, &store, None).next_item.map(|next| next.gold)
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
        assert_eq!(derive(&game(9, [5, 1, 3, 0], &[]), "16.23.1", "Ahri", 0, &build, &store, None).next_item, None);
    }

    #[tokio::test]
    async fn lists_the_next_item_s_parts_cheapest_first_marking_those_in_reach_and_those_held() {
        let store = ddragon::tests::game_data().await.items;
        let mut build = build().await;
        // Black Cleaver: Phage (Ruby Crystal, Long Sword), Kindlegem, Pickaxe.
        build.main.core_items = vec![store[&3071].clone()];
        let parts_for = |items: &[u32], gold: u32| {
            let game = LiveGame { current_gold: gold, ..game(9, [5, 1, 3, 0], items) };
            let next = derive(&game, "16.23.1", "Ahri", 0, &build, &store, None).next_item.unwrap();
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
            let overlay = derive(&game, "16.23.1", "Viego", 0, &build, &store, None);
            if game.level < 18 {
                assert!(overlay.next_skill.is_some(), "{name}");
            }
        }
    }

    fn live(name: &str) -> LiveGame {
        let path = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
        lcu::live::parse(&serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()).unwrap()
    }

    /// Names a champion the way Data Dragon does, for the few the fixtures hold.
    fn name(slug: &str) -> String {
        match slug {
            "KogMaw" => "Kog'Maw".into(),
            "JarvanIV" => "Jarvan IV".into(),
            other => other.into(),
        }
    }

    /// The recorded game a second after the player's second death, as the overlay fills it in.
    async fn recorded_death(seen: impl FnOnce(&crate::history::Tape) -> Seen) -> Overlay {
        let build = build().await;
        let store = ddragon::tests::game_data().await.items;
        let game = live("dead");
        let mut tape = crate::history::Tape::default();
        tape.update(&game);
        derive(&game, "16.23.1", "Viego", 0, &build, &store, None).seen(&game, seen(&tape), &store, name)
    }

    #[tokio::test]
    async fn while_dead_the_overlay_counts_down_to_the_respawn_and_explains_the_death_as_the_review_does() {
        let overlay = recorded_death(|tape| Seen { deaths: tape.deaths().to_vec(), ..Seen::default() }).await;
        let dead = overlay.dead.unwrap();
        assert!((dead.respawn - 23.73).abs() < 0.01, "{}", dead.respawn);
        let death = dead.death.unwrap();
        assert_eq!(
            (death.at, death.killer.as_deref(), death.killer_level, death.level, death.enemies),
            (753, Some("KogMaw"), Some(8), 8, 3),
            "Kog'Maw, with Jarvan IV and Teemo"
        );
        assert_eq!(dead.killer.as_deref(), Some("Kog'Maw"));

        let unannounced = recorded_death(|tape| Seen { deaths: tape.deaths()[..1].to_vec(), ..Seen::default() }).await;
        assert_eq!(unannounced.dead.map(|d| (d.death, d.killer)), Some((None, None)), "the countdown alone");

        let alive = LiveGame { respawn: None, ..live("dead") };
        assert_eq!(super::dead(&alive, &[], name), None);
    }

    #[test]
    fn cs_counts_on_between_the_games_tens_at_the_pace_of_the_last_ten() {
        let mut count = CsCount::default();
        count.update(0, 5.0);
        assert_eq!(count.at(80.0), 0, "no ten yet, no pace");
        // The first ten at 1:40: ten CS in a hundred seconds.
        count.update(10, 100.0);
        assert_eq!((count.at(100.0), count.at(130.0), count.at(175.0)), (10, 13, 17));
        assert_eq!(count.at(400.0), 19, "never past the next ten before the game shows it");
        // The next ten came faster: ten in fifty seconds.
        count.update(20, 150.0);
        assert_eq!(count.at(170.0), 24);

        // Crit opened mid-game: the ten already stood, so its pace is unknown until one more passes.
        let mut late = CsCount::default();
        late.update(80, 600.0);
        late.update(90, 630.0);
        assert_eq!(late.at(645.0), 90);
        late.update(100, 690.0);
        assert_eq!(late.at(720.0), 105);
    }

    #[tokio::test]
    async fn the_overlay_takes_the_counted_cs_for_the_player_and_the_lane_opponent() {
        let shown = recorded_death(|_| Seen::default()).await;
        let overlay = recorded_death(|_| Seen { cs: Some(86), opponent_cs: Some(33), ..Seen::default() }).await;
        assert_eq!(shown.cs, 80, "the game's tens, without a count");
        assert_eq!((overlay.cs, overlay.opponent.unwrap().cs), (86, None), "an enemy jungler's CS is not told");
        assert!(overlay.cs_per_minute > shown.cs_per_minute);
        // In a lane the opponent's CS is told, and counted on.
        let laning = LiveGame { position: Some(Role::Middle), ..live("dead") };
        let theirs = laning.lane_opponent().unwrap().cs;
        assert_eq!(opponent(&laning, name).unwrap().cs, Some(theirs));
    }

    #[tokio::test]
    async fn names_the_lane_opponent_and_their_power_spikes() {
        let seen = |got: Vec<u32>, ultimate: Option<u8>| async move {
            let overlay =
                recorded_death(|_| Seen { opponent_got: got, opponent_ultimate: ultimate, ..Seen::default() }).await;
            (overlay.opponent.unwrap(), overlay.spikes)
        };
        let (quiet, spikes) = seen(vec![], None).await;
        assert_eq!((quiet.champion.as_str(), quiet.level, spikes), ("Jarvan IV", 8, vec![]));
        assert_eq!(quiet.cs, None, "the game tells only part of an enemy jungler's CS");
        // Profane Hydra, then a Long Sword: the latest legendary is named, then the ultimate.
        let (_, spikes) = seen(vec![1036, 6698], Some(6)).await;
        assert!(
            matches!(&spikes[..], [Spike::Item { champion, item }, Spike::Ultimate { level: 6, .. }]
                if champion == "Jarvan IV" && item.name == "Profane Hydra"),
            "{spikes:?}"
        );
        assert_eq!(seen(vec![1036], None).await.1, vec![], "a component is no legendary");
        assert_eq!(seen(vec![3031], None).await.1, vec![], "no longer on the scoreboard");
    }

    #[tokio::test]
    async fn a_legendary_is_any_finished_item_of_2000_gold_or_more() {
        let store = ddragon::tests::game_data().await.items;
        let legendaries = |ids: &[u32]| ids.iter().map(|id| legendary(&store[id])).collect::<Vec<_>>();
        // Infinity Edge and Rabadon's Deathcap are built from basic items alone; Zeke's Convergence
        // is a support's legendary.
        assert_eq!(legendaries(&[3031, 3089, 3050, 6698]), [true; 4]);
        // Swiftmarch is tier-3 boots, Mejai's a stacking item, Phage a component, Doran's a start.
        assert_eq!(legendaries(&[3170, 3041, 3044, 1056]), [false; 4]);
    }

    #[tokio::test]
    async fn vision_stands_against_the_players_own_usual_once_lanes_settle() {
        let usual = Spread { low: 8.0, mid: 10.0, high: 12.0 };
        let vision = |minutes: f64, score: u32, usual: Option<Spread>| {
            let game = LiveGame { game_time: minutes * 60.0, vision_score: score, ..game(6, [3, 1, 1, 1], &[]) };
            super::vision(&game, usual)
        };
        assert_eq!(vision(2.9, 1, Some(usual)), Vision { score: 1, usual: None }, "no usual before 3:00");
        assert_eq!(vision(12.0, 9, None), Vision { score: 9, usual: None }, "the number alone");
        let standing = |score| vision(12.0, score, Some(usual)).usual.map(|u| u.standing);
        assert_eq!(
            [standing(13), standing(10), standing(7)],
            [Some(Standing::Ahead), Some(Standing::Even), Some(Standing::Behind)]
        );

        let overlay = recorded_death(|_| Seen { usual_vision: Some(usual), ..Seen::default() }).await;
        assert_eq!(overlay.vision.map(|v| v.score), Some(10));
        assert_eq!(overlay.level, 8);
    }
}

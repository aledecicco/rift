//! The live screen: what the main window shows of the running game, for a second monitor beside
//! it. It follows the same snapshots as the overlay, sends one view a game second, and shows only
//! what the game shows the player: their own numbers and items, the kill feed and the scoreboard.

use std::collections::BTreeMap;
use std::sync::{Mutex, PoisonError};

use crit_types::{Badge, Benchmark, RankFilter, Role, Spread, badges};
use lcu::live::{LiveGame, Moment};
use serde::Serialize;
use tauri::{Emitter, Manager};
use tokio::sync::watch;

use crate::AppState;
use crate::against::{self, Against};
use crate::builds::{self, BuildView};
use crate::ddragon::Item;
use crate::history::Death;
use crate::overlay::{self, NextItem, Standing};

/// The running game as the live screen shows it at one second.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LiveView {
    /// Whole seconds since the game started.
    pub at: u32,
    /// Whole seconds until the player is back, while they are dead.
    pub respawn: Option<u32>,
    pub score: Score,
    /// The player's CS and gold over the game so far, against the middle of players.
    pub pace: Pace,
    /// The kill feed from the player's side, oldest first. Their deaths are `deaths`.
    pub feed: Vec<Moment>,
    /// Each finished item the player holds that they got while Crit watched, oldest first.
    pub built: Vec<Built>,
    /// Each death so far, as the after-game review keeps them.
    pub deaths: Vec<Death>,
    /// The badges the game has proven for good so far, in the order badges show.
    pub badges: Vec<Badge>,
    /// The build path the overlay follows, each item with when the player got it.
    pub path: Vec<Step>,
    /// The path's next item, as the shop prices it for the player, as the overlay shows it.
    pub next: Option<NextItem>,
    /// The runes the player wears, as the game names them; `None` when it does not say.
    pub runes: Option<builds::RunesView>,
    /// What the build's items the player does not hold change against the enemy team as it stands.
    pub against: Option<Against>,
}

/// The player's own numbers now.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Score {
    pub level: u8,
    pub kills: u16,
    pub deaths: u16,
    pub assists: u16,
    pub cs: u32,
    pub vision: u32,
    /// Gold earned: the gold in hand and the shop's price of every item held, plus every rise of
    /// the two since Crit began watching. Spending, selling and using up an item lower them, so
    /// only what the player earns adds up.
    pub gold: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pace {
    pub cs: Track,
    pub gold: Track,
}

/// One of the player's numbers over the game.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Track {
    /// At the end of each minute so far, then now.
    pub you: Vec<Point>,
    /// The middle of players on the champion and role at the same moments, as far as the
    /// benchmark goes. Empty without one.
    pub usual: Vec<Point>,
    /// Where the player stands now against the middle half of players, from when lanes settle.
    pub standing: Option<Standing>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Point {
    /// Whole seconds since the game started.
    pub at: u32,
    pub value: u32,
}

/// A finished item, and the second it first showed in the player's slots.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Built {
    pub at: u32,
    pub item: Item,
}

/// An item of the build path.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Step {
    pub item: Item,
    pub owned: bool,
    /// When it first showed in the player's slots; `None` when not owned, or already held when Crit
    /// began watching.
    pub at: Option<u32>,
}

/// Minutes of CS and gold kept for the line, as the game's record keeps CS.
const MINUTES: usize = 60;
/// Standings are quiet until lanes settle, as on the overlay.
const SETTLED: f64 = 3.0 * 60.0;
/// Seconds of game time before a build the server did not give is asked for again.
const ASK_AGAIN: u32 = 30;

/// What the live screen keeps across the snapshots of one game.
#[derive(Debug, Default)]
pub struct Screen {
    /// Each item in the player's slots, with when it first showed: `None` for those held when the
    /// screen began, as when Crit opens mid-game.
    held: Vec<(u32, Option<u32>)>,
    /// The gold in hand and the shop's price of the items held, at the last snapshot.
    worth: Option<u32>,
    earned: u32,
    /// CS and gold earned at the end of each minute, from minute 1.
    minutes: Vec<(u32, u32)>,
    deaths: Vec<Death>,
}

/// Whole seconds from a game time.
pub fn whole(seconds: f64) -> u32 {
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "game time is positive and small")]
    let whole = seconds.max(0.0) as u32;
    whole
}

/// An item the timeline counts as built: one made from a recipe that builds into nothing, or
/// boots past the first pair, which may still upgrade.
fn finished(item: &Item) -> bool {
    !item.from.is_empty() && (item.finished || item.has_tag("Boots"))
}

impl Screen {
    /// Follows one snapshot, as the player's own through a possession. `store` prices the items, by
    /// the shop's full price.
    pub fn update(&mut self, game: &LiveGame, store: &BTreeMap<u32, Item>) {
        let at = self.worth.is_some().then(|| whole(game.game_time));
        let mut before = std::mem::take(&mut self.held);
        self.held = game
            .items
            .iter()
            .filter(|&&id| id != 0)
            .map(|&id| match before.iter().position(|&(held, _)| held == id) {
                Some(kept) => before.swap_remove(kept),
                None => (id, at),
            })
            .collect();
        let items: u32 = self.held.iter().filter_map(|(id, _)| store.get(id)).map(|item| item.gold).sum();
        let worth = game.current_gold + items;
        self.earned += self.worth.map_or(worth, |before| worth.saturating_sub(before));
        self.worth = Some(worth);
        // A missed second of polling leaves the same numbers on each minute it skipped.
        #[expect(clippy::cast_precision_loss, reason = "minute counts are tiny")]
        while self.minutes.len() < MINUTES && game.game_time >= (self.minutes.len() + 1) as f64 * 60.0 {
            self.minutes.push((game.creep_score, self.earned));
        }
        for death in game.my_deaths.iter().skip(self.deaths.len()) {
            self.deaths.push(Death::seen(death, game));
        }
    }

    /// The live screen at `game`'s moment, once `update` has followed it. `plan` is the build and
    /// benchmark the overlay follows.
    #[must_use]
    pub fn view(&self, game: &LiveGame, store: &BTreeMap<u32, Item>, plan: Option<&Plan>) -> LiveView {
        let at = whole(game.game_time);
        let line = game.teams.iter().flat_map(|t| &t.players).find(|p| p.me);
        let since = |id: u32| self.held.iter().find(|&&(held, _)| held == id).and_then(|&(_, at)| at);
        let mut built: Vec<Built> = self
            .held
            .iter()
            .filter_map(|&(id, at)| Some(Built { at: at?, item: store.get(&id).filter(|i| finished(i))?.clone() }))
            .collect();
        built.sort_by_key(|b| b.at);
        let (path, next) = plan.and_then(|p| p.build.as_ref()).map_or_else(Default::default, |build| {
            let own = LiveGame { items: self.held.iter().map(|&(id, _)| id).collect(), ..game.clone() };
            let shown = overlay::derive(&own, "", "", 0, build, store, None);
            let path = shown
                .items
                .into_iter()
                .map(|b| Step { at: if b.owned { since(b.item.id) } else { None }, owned: b.owned, item: b.item })
                .collect();
            (path, shown.next_item)
        });
        let benchmark = plan.and_then(|p| p.benchmark.as_ref());
        let points = |value: fn(&(u32, u32)) -> u32, now: u32| -> Vec<Point> {
            (1..)
                .zip(&self.minutes)
                .map(|(minute, mark)| Point { at: minute * 60, value: value(mark) })
                .chain((game.game_time >= 60.0).then_some(Point { at, value: now }))
                .collect()
        };
        LiveView {
            at,
            respawn: game.respawn.map(|s| whole(s.ceil())),
            score: Score {
                level: game.level,
                kills: line.map_or(0, |l| l.kills),
                deaths: line.map_or(0, |l| l.deaths),
                assists: line.map_or(0, |l| l.assists),
                cs: game.creep_score,
                vision: game.vision_score,
                gold: self.earned,
            },
            pace: Pace {
                cs: track(points(|m| m.0, game.creep_score), benchmark.map(|b| b.cs.as_slice())),
                gold: track(points(|m| m.1, self.earned), benchmark.map(|b| b.gold.as_slice())),
            },
            feed: game.feed.clone(),
            built,
            deaths: self.deaths.clone(),
            badges: badges::secured(&game.feats),
            path,
            next,
            runes: None,
            against: None,
        }
    }
}

/// `you` against `spreads`, the benchmark at the end of each minute from minute 1.
fn track(you: Vec<Point>, spreads: Option<&[Spread]>) -> Track {
    let usual_at = |at: u32| spreads.and_then(|s| usual_at(s, f64::from(at)));
    let usual = you.iter().map_while(|p| Some(Point { at: p.at, value: rounded(usual_at(p.at)?.mid) })).collect();
    let standing = you
        .last()
        .filter(|now| f64::from(now.at) >= SETTLED)
        .and_then(|now| Some(standing(now.value, usual_at(now.at)?)));
    Track { you, usual, standing }
}

/// The benchmark at `seconds`, between its minute marks, from the first minute to its last.
fn usual_at(spreads: &[Spread], seconds: f64) -> Option<Spread> {
    let minute = seconds / 60.0;
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a game's minute count")]
    let whole = minute.floor() as usize;
    let before = spreads.get(whole.checked_sub(1)?)?;
    let t = minute.fract();
    if t == 0.0 {
        return Some(*before);
    }
    let after = spreads.get(whole)?;
    let mix = |a: f64, b: f64| a + (b - a) * t;
    Some(Spread {
        low: mix(before.low, after.low),
        mid: mix(before.mid, after.mid),
        high: mix(before.high, after.high),
    })
}

fn rounded(value: f64) -> u32 {
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "CS and gold are small and positive")]
    let rounded = value.max(0.0).round() as u32;
    rounded
}

/// Where `value` stands against the middle half of `typical`, as the overlay reads its gaps.
fn standing(value: u32, typical: Spread) -> Standing {
    let value = f64::from(value);
    if value > typical.high {
        Standing::Ahead
    } else if value < typical.low {
        Standing::Behind
    } else {
        Standing::Even
    }
}

/// The build and benchmark the overlay follows for one champion and role.
#[derive(Debug)]
pub struct Plan {
    champion: String,
    role: Role,
    /// When it was asked for, in whole game seconds.
    asked_at: u32,
    build: Option<BuildView>,
    benchmark: Option<Benchmark>,
}

impl Plan {
    async fn ask(state: &AppState, champion: &str, role: Role, at: u32) -> Self {
        let rank = RankFilter::default();
        Self {
            champion: champion.to_owned(),
            role,
            asked_at: at,
            build: state.build(champion, role, rank).await.ok(),
            benchmark: state.benchmark(champion, role, rank).await.ok().flatten(),
        }
    }

    /// Whether it still answers for `champion` in `role` at `at`: a build the server did not give
    /// is asked for again after a while.
    fn answers(&self, champion: &str, role: Role, at: u32) -> bool {
        self.champion == champion && self.role == role && (self.build.is_some() || at < self.asked_at + ASK_AGAIN)
    }
}

/// The latest live screen, for the main window to read when it opens.
#[derive(Debug, Default)]
pub struct Latest(Mutex<Option<LiveView>>);

impl Latest {
    /// Keeps `view` and says whether to send it: once a game second, and when a game starts or ends.
    fn keep(&self, view: Option<LiveView>) -> bool {
        let mut latest = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let due = latest.as_ref().map(|v| v.at) != view.as_ref().map(|v| v.at);
        *latest = view;
        due
    }
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
pub fn live_view(latest: tauri::State<'_, Latest>) -> Option<LiveView> {
    latest.0.lock().unwrap_or_else(PoisonError::into_inner).clone()
}

/// Follows each snapshot of the running game for the live screen, and calls `send` with the view
/// once a game second, and with `None` once when the game ends.
pub async fn follow(
    state: &AppState,
    latest: &Latest,
    mut snapshots: watch::Receiver<Option<LiveGame>>,
    mut send: impl FnMut(&Option<LiveView>),
) {
    let mut screen = Screen::default();
    let mut plan: Option<Plan> = None;
    while snapshots.changed().await.is_ok() {
        let game = snapshots.borrow_and_update().clone();
        let view = if let Some(game) = game {
            let Ok(data) = state.game_data().await else { continue };
            screen.update(&game, &data.items);
            let at = whole(game.game_time);
            if let Some(role) = game.position
                && !plan.as_ref().is_some_and(|p| p.answers(&game.champion, role, at))
            {
                plan = Some(Plan::ask(state, &game.champion, role, at).await);
            }
            let runes = game.runes.as_ref().and_then(|worn| builds::worn(worn, data));
            let held: Vec<u32> = screen.held.iter().map(|&(id, _)| id).collect();
            let against = match (plan.as_ref().and_then(|p| p.build.as_ref()), state.catalog().await) {
                (Some(build), Ok(catalog)) => {
                    // The player's abilities and the enemy team's, each champion's read once.
                    let mut kits = std::collections::HashMap::new();
                    let theirs = game.teams.iter().filter(|team| team.players.iter().all(|p| !p.me));
                    let theirs = theirs.flat_map(|team| &team.players);
                    for champion in theirs.map(|p| p.champion.as_str()).chain([game.champion.as_str()]) {
                        if let Some(kit) = state.kit(champion).await {
                            kits.insert(champion.to_owned(), kit);
                        }
                    }
                    against::read(&game, &held, &data.items, catalog, &kits, build.items())
                }
                _ => None,
            };
            Some(LiveView { runes, against, ..screen.view(&game, &data.items, plan.as_ref()) })
        } else {
            screen = Screen::default();
            plan = None;
            None
        };
        if latest.keep(view.clone()) {
            send(&view);
        }
    }
}

/// Sends the main window the live screen as `live-view`, for the app's life.
pub async fn run(handle: tauri::AppHandle, snapshots: watch::Receiver<Option<LiveGame>>) {
    let send = |view: &Option<LiveView>| {
        // Only fails once the app is closing.
        let _ = handle.emit_to("main", "live-view", view);
    };
    follow(&handle.state::<AppState>(), &handle.state::<Latest>(), snapshots, send).await;
}

#[cfg(test)]
mod tests {
    use crit_types::badges::Feats;
    use lcu::live::{DeathEvent, Objective};
    use wiremock::matchers::path;
    use wiremock::{Mock, ResponseTemplate};

    use super::*;
    use crate::stats::StatsSource;
    use crate::{builds, ddragon, history};

    const LONG_SWORD: u32 = 1036;
    const POTION: u32 = 2003;
    const KRAKEN: u32 = 6672;
    const BOOTS: u32 = 1001;
    const GREAVES: u32 = 3006;

    async fn store() -> BTreeMap<u32, Item> {
        ddragon::tests::game_data().await.items
    }

    /// Ahri in the middle lane at `time`, with `gold` in hand and `items`.
    fn at(time: f64, gold: u32, items: &[u32]) -> LiveGame {
        LiveGame {
            game_time: time,
            champion: "Ahri".into(),
            position: Some(Role::Middle),
            level: 6,
            current_gold: gold,
            items: items.to_vec(),
            ..LiveGame::default()
        }
    }

    fn follow_all(games: &[LiveGame], store: &BTreeMap<u32, Item>) -> Screen {
        let mut screen = Screen::default();
        for game in games {
            screen.update(game, store);
        }
        screen
    }

    #[tokio::test]
    async fn gold_earned_counts_only_what_the_player_earns() {
        let store = store().await;
        let screen = follow_all(
            &[
                at(0.0, 0, &[]),
                at(5.0, 500, &[]),
                // Buys a Long Sword and a potion, drinks it, earns 120, then sells the sword for 245.
                at(10.0, 100, &[LONG_SWORD, POTION]),
                at(70.0, 100, &[LONG_SWORD]),
                at(80.0, 220, &[LONG_SWORD]),
                at(90.0, 465, &[]),
                // Undoes a purchase: the gold comes back with the item gone.
                at(91.0, 115, &[LONG_SWORD]),
                at(92.0, 465, &[]),
                at(95.0, 475, &[0]),
            ],
            &store,
        );
        assert_eq!(
            screen.earned, 630,
            "500 to start, then 120 and 10; buying, drinking, selling and undoing earn nothing"
        );
        assert_eq!(screen.minutes, [(0, 500)], "CS and gold at the end of the first minute");

        let opened = follow_all(&[at(600.0, 300, &[KRAKEN, BOOTS])], &store);
        assert_eq!(opened.earned, 3_600, "opened mid-game: what the gold in hand and the items are worth");
    }

    #[tokio::test]
    async fn a_possession_lends_items_that_are_not_the_players() {
        let store = store().await;
        let possessed = LiveGame { champion: "Brand".into(), ..at(130.0, 420, &[KRAKEN]) };
        // As the game watcher reports them.
        let mut own = lcu::live::Own::default();
        let games = [at(0.0, 0, &[]), at(120.0, 400, &[LONG_SWORD]), possessed, at(140.0, 440, &[LONG_SWORD])]
            .map(|game| own.follow(game));
        let screen = follow_all(&games, &store);
        assert_eq!(screen.held, [(LONG_SWORD, Some(120))]);
        assert_eq!(screen.earned, 400 + 350 + 40, "the possessed champion's Kraken Slayer is not earned");
    }

    #[tokio::test]
    async fn built_items_are_finished_ones_held_with_when_they_showed() {
        let store = store().await;
        let game = at(1_000.0, 0, &[KRAKEN, GREAVES, LONG_SWORD]);
        let screen = follow_all(
            &[at(300.0, 0, &[BOOTS]), at(400.0, 0, &[GREAVES]), at(900.0, 0, &[GREAVES, KRAKEN]), game.clone()],
            &store,
        );
        let built: Vec<_> = screen.view(&game, &store, None).built.iter().map(|b| (b.at, b.item.id)).collect();
        assert_eq!(built, [(400, GREAVES), (900, KRAKEN)], "boots that may still upgrade count; a component does not");

        let opened = follow_all(std::slice::from_ref(&game), &store);
        assert_eq!(opened.view(&game, &store, None).built, [], "items held when Crit began have no time to show");
    }

    #[tokio::test]
    async fn the_view_holds_the_players_numbers_deaths_and_secured_badges() {
        let store = store().await;
        let death = DeathEvent { at: 400, killer: Some("Zed".into()), killer_level: Some(9), enemies: 2 };
        let mut me = history::tests::line("Ahri", 4);
        me.me = true;
        let mut game = LiveGame {
            level: 8,
            creep_score: 70,
            vision_score: 9,
            respawn: Some(11.2),
            my_deaths: vec![death.clone()],
            feats: Feats { pentas: 1, deaths: 0, seconds: 1_300, ..Feats::default() },
            feed: vec![Moment::Objective { at: 300, objective: Objective::Tower, ours: true, stolen: false, count: 1 }],
            ..at(401.0, 1_450, &[])
        };
        game.teams[0].players.push(history::tests::line("Zed", 9));
        game.teams[1].players.push(me);
        let screen = follow_all(std::slice::from_ref(&game), &store);
        let view = screen.view(&game, &store, None);
        assert_eq!(view.at, 401);
        assert_eq!(view.respawn, Some(12), "the countdown as the game rounds it up");
        assert_eq!(
            view.score,
            Score { level: 8, kills: 4, deaths: 2, assists: 6, cs: 70, vision: 9, gold: 1_450 },
            "the scoreboard's own line"
        );
        assert_eq!((view.deaths[0].level, view.deaths[0].unspent_gold), (8, 1_450), "seen with the death");
        assert_eq!(view.deaths, [history::Death::seen(&death, &game)]);
        let badges: Vec<_> = view.badges.iter().map(|b| b.id.as_str()).collect();
        assert_eq!(badges, ["penta"], "Immortal waits for the end");
        assert_eq!(view.feed, game.feed);
        assert_eq!((view.path, view.next), (vec![], None), "no build to follow");
    }

    fn benchmark() -> Benchmark {
        let per_minute = |each: f64| {
            (1..=10).map(|m| f64::from(m) * each).map(|mid| Spread { low: mid * 0.9, mid, high: mid * 1.1 }).collect()
        };
        Benchmark {
            champion: crit_types::ChampionId(103),
            role: Role::Middle,
            patch: crit_types::Patch::from_ddragon_version("16.23.1").unwrap(),
            rank: RankFilter::All,
            games: 1_000,
            cs: per_minute(8.0),
            gold: per_minute(400.0),
            core_item_times: vec![],
        }
    }

    fn plan(build: Option<BuildView>, benchmark: Option<Benchmark>) -> Plan {
        Plan { champion: "Ahri".into(), role: Role::Middle, asked_at: 0, build, benchmark }
    }

    fn points(points: &[Point]) -> Vec<(u32, u32)> {
        points.iter().map(|p| (p.at, p.value)).collect()
    }

    #[tokio::test]
    async fn cs_and_gold_go_against_the_middle_of_players_minute_by_minute() {
        let store = store().await;
        let games: Vec<_> = (0..=12)
            .map(|s| LiveGame { creep_score: s * 9, ..at(f64::from(s) * 15.0 + 1.0, 500 + s * 100, &[]) })
            .collect();
        let screen = follow_all(&games, &store);
        let now = games.last().unwrap();

        let view = screen.view(now, &store, Some(&plan(None, Some(benchmark()))));
        assert_eq!(
            points(&view.pace.cs.you),
            [(60, 36), (120, 72), (180, 108), (181, 108)],
            "each minute's end, then now"
        );
        assert_eq!(
            points(&view.pace.cs.usual),
            [(60, 8), (120, 16), (180, 24), (181, 24)],
            "now between two minute marks"
        );
        assert_eq!(view.pace.cs.standing, Some(Standing::Ahead), "above the middle half");
        assert_eq!(points(&view.pace.gold.you), [(60, 900), (120, 1_300), (180, 1_700), (181, 1_700)]);
        assert_eq!(view.pace.gold.standing, Some(Standing::Ahead), "above 1,327, the top of the middle half");

        let early = follow_all(&games[..=8], &store).view(&games[8], &store, Some(&plan(None, Some(benchmark()))));
        assert_eq!(early.pace.cs.standing, None, "quiet until lanes settle");
        let alone = screen.view(now, &store, None);
        assert_eq!((alone.pace.cs.usual, alone.pace.cs.standing), (vec![], None), "nothing to stand against");
        let first = follow_all(&games[..2], &store).view(&games[1], &store, None);
        assert_eq!(first.pace.cs.you, [], "no line in the first minute");

        let late = LiveGame { creep_score: 80, ..at(700.0, 0, &[]) };
        let past =
            follow_all(std::slice::from_ref(&late), &store).view(&late, &store, Some(&plan(None, Some(benchmark()))));
        assert_eq!(past.pace.cs.standing, None, "past the benchmark's last minute");
        let even = Spread { low: 72.0, mid: 80.0, high: 88.0 };
        assert_eq!((standing(80, even), standing(70, even)), (Standing::Even, Standing::Behind));
    }

    #[tokio::test]
    async fn the_path_shows_when_each_item_came_and_the_next_one_as_the_overlay_prices_it() {
        let data = ddragon::tests::game_data().await;
        let patch = crit_types::Patch::from_ddragon_version("16.23.1").unwrap();
        let build =
            builds::mock(ddragon::tests::ahri().id, "Mage", Role::Middle, &patch, RankFilter::All, &data).unwrap();
        let build = builds::resolve(&build, &data).unwrap();
        let core: Vec<u32> = build.main.core_items.iter().map(|i| i.id).collect();
        let first_part = data.items[&core[1]].from[0];
        let games = [at(0.0, 0, &[]), at(600.0, 0, &[core[0]]), at(700.0, 100, &[core[0], first_part])];
        let screen = follow_all(&games, &data.items);
        let view = screen.view(&games[2], &data.items, Some(&plan(Some(build), None)));

        let steps: Vec<_> = view.path.iter().map(|s| (s.item.id, s.owned, s.at)).collect();
        assert_eq!(steps[..2], [(core[0], true, Some(600)), (core[1], false, None)]);
        assert_eq!(steps.len(), core.len());
        let next = view.next.unwrap();
        let mut parts: Vec<u32> = next.parts.iter().map(|p| p.item.id).collect();
        let mut recipe = data.items[&core[1]].from.clone();
        parts.sort_unstable();
        recipe.sort_unstable();
        assert_eq!(parts, recipe, "the second item's parts");
        assert!(next.parts.iter().any(|p| p.item.id == first_part && p.price.is_none()), "the part held");
    }

    #[test]
    fn a_view_is_sent_once_a_game_second_and_when_a_game_starts_or_ends() {
        let latest = Latest::default();
        let track = || Track { you: vec![], usual: vec![], standing: None };
        let view = |at: u32| LiveView {
            at,
            respawn: None,
            score: Score { level: 1, kills: 0, deaths: 0, assists: 0, cs: 0, vision: 0, gold: 0 },
            pace: Pace { cs: track(), gold: track() },
            feed: vec![],
            built: vec![],
            deaths: vec![],
            badges: vec![],
            runes: None,
            against: None,
            path: vec![],
            next: None,
        };
        let sent: Vec<bool> = [Some(0), Some(1), Some(1), Some(2), None, None, Some(0)]
            .into_iter()
            .map(|at| latest.keep(at.map(view)))
            .collect();
        assert_eq!(sent, [true, true, false, true, true, false, true]);
        assert_eq!(latest.0.lock().unwrap().as_ref().map(|v| v.at), Some(0), "the latest is kept to read");
    }

    #[tokio::test]
    async fn follows_the_game_with_the_build_the_overlay_follows_and_says_when_it_ends() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        Mock::given(path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .mount(&server)
            .await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        let latest = Latest::default();
        let (games, snapshots) = watch::channel(None);
        let (to_test, mut heard) = tokio::sync::mpsc::unbounded_channel();
        let drive = async {
            games.send_replace(Some(at(61.0, 500, &[])));
            let first: Option<LiveView> = heard.recv().await.unwrap();
            games.send_replace(Some(LiveGame { position: None, ..at(62.0, 520, &[]) }));
            let unplaced = heard.recv().await.unwrap();
            games.send_replace(None);
            let ended = heard.recv().await.unwrap();
            drop(games);
            (first, unplaced, ended)
        };
        let send = |view: &Option<LiveView>| {
            let _ = to_test.send(view.clone());
        };
        let ((first, unplaced, ended), ()) = tokio::join!(drive, follow(&state, &latest, snapshots, send));
        let first = first.unwrap();
        assert_eq!((first.at, first.score.gold), (61, 500));
        assert!(!first.path.is_empty() && first.pace.cs.usual.len() == 2, "the mock build and benchmark for Ahri");
        assert_eq!(unplaced.unwrap().path, first.path, "the plan stays while the game names no role");
        assert_eq!(ended, None);
        assert!(!plan(None, None).answers("Ahri", Role::Middle, ASK_AGAIN), "a missing build is asked for again");
        assert!(plan(None, None).answers("Ahri", Role::Middle, ASK_AGAIN - 1));
    }
}

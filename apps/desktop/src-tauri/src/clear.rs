//! Times a jungler's first clear to a fraction of a second.
//!
//! The game's Live Client Data API reports no camp kills. A kill does show as a jump in the
//! player's gold, though, and the game reads that four times a second while a clear can still be
//! running (see `FAST_POLL`). Each kill is placed halfway between the readings on either side of
//! it, so its time is off by an eighth of a second at most. Kills a few seconds apart, such as the
//! small monsters of a camp, are one camp, timed at the last.
//!
//! Only the first clear counts: six camps in a row from the first. Going back to buy, dying or
//! taking part in a champion kill ends it early, and gold from that kill is not a camp. The
//! thresholds are checked against one recorded game, a full clear from red buff.
//!
//! Buffs are followed all game. A buff is one monster worth 90 gold that dies alone, which no
//! minion and no other monster is, so its gold tells it apart at any minute.

use std::time::Duration;

use crit_types::Role;
use lcu::live::LiveGame;
use serde::{Deserialize, Serialize};

/// Game time by which any first clear is over.
pub const CLEAR_WINDOW: f64 = 6.0 * 60.0;
/// How often the game is read while a clear can be running.
pub const FAST_POLL: Duration = Duration::from_millis(250);
/// No camp is up this early, so gold gained before it is the gold every player starts with.
const CAMPS_UP: f64 = 30.0;
/// Gold beyond passive income, gained between two readings, that means a monster died.
const KILL_GOLD: f64 = 10.0;
/// Passive income per second, which an early reading must not take for a kill.
const PASSIVE_GOLD: f64 = 2.1;
/// Kills closer together than this, in seconds, belong to the same camp. The last krug of a camp
/// can die seven seconds after the one before; the next camp's first kill comes later than this.
const CAMP_GAP: f64 = 8.0;
/// Camps in a full clear.
pub const FULL_CLEAR: usize = 6;
/// Riot's respawn times, from the League of Legends Wiki's pages for Blue Sentinel, Red
/// Brambleback, Gromp, the Murk Wolf camp and the Krug camp (patch history through V26.01): a buff
/// comes back five minutes after it dies, every other camp two minutes fifteen.
const BUFF_RESPAWN: f64 = 300.0;
const CAMP_RESPAWN: f64 = 135.0;
/// A buff is one monster worth 90 gold, the same pages say. A reading holds whole gold and
/// passive income comes in halves of a second, so a buff reads as 88 to 92. No other monster gives
/// as much at once: Gromp gives 80, and all three wolves dying together 85.
const BUFF_GOLD: std::ops::RangeInclusive<f64> = 88.0..=92.5;
/// A buff dies alone: no other kill within this many seconds of it. A wave of minions dying to one
/// ability can add up to a buff's gold, but its minions never all die in the same instant.
const BUFF_ALONE: f64 = 2.0;
/// Readings further apart than this, in seconds, hide too much passive income to tell a buff's gold.
const BUFF_READING: f64 = 1.5;

/// Whether the game needs reading fast: the player jungles and a clear can still be running.
#[must_use]
pub fn needs_precision(game: &LiveGame) -> bool {
    game.position == Some(Role::Jungle) && game.game_time < CLEAR_WINDOW
}

/// What the timer reads of one snapshot.
#[derive(Debug, Clone, Copy)]
struct Reading {
    at: f64,
    gold: u32,
    deaths: u32,
    /// The player's kills and assists.
    takedowns: u32,
}

impl Reading {
    fn of(game: &LiveGame) -> Self {
        let me = game.teams.iter().flat_map(|t| &t.players).find(|l| l.me);
        Self {
            at: game.game_time,
            gold: game.current_gold,
            deaths: game.deaths,
            takedowns: me.map_or(0, |l| u32::from(l.kills) + u32::from(l.assists)),
        }
    }
}

/// One camp of the clear.
#[derive(Debug, Clone, Copy)]
struct Camp {
    /// When its last monster died.
    at: f64,
    kills: u32,
    /// Gold beyond passive income.
    gold: f64,
}

impl Camp {
    /// A buff, which `ClearTimer::buffs` follows instead.
    fn buff(&self) -> bool {
        self.kills == 1 && BUFF_GOLD.contains(&self.gold)
    }
}

/// When a camp the player cleared comes back.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Respawn {
    /// Game time, in whole seconds.
    pub at: f64,
    /// Blue or red buff; any other camp otherwise.
    pub buff: bool,
}

/// Each camp of the player's first clear, by game time, from the readings of one game.
#[derive(Debug, Clone, Default)]
pub struct ClearTimer {
    last: Option<Reading>,
    /// At most `FULL_CLEAR`.
    camps: Vec<Camp>,
    /// No more camps count: the sixth is done, or the clear ended before it.
    over: bool,
    /// The game has shown the player in the jungle.
    jungling: bool,
    /// When each buff the player killed died, all game.
    buffs: Vec<f64>,
    /// A kill worth a buff's gold, until `BUFF_ALONE` passes with no other kill.
    buff_seen: Option<f64>,
    /// The latest kill of any monster or minion.
    last_kill: Option<f64>,
}

impl ClearTimer {
    pub fn update(&mut self, game: &LiveGame) {
        if game.position != Some(Role::Jungle) {
            return;
        }
        self.jungling = true;
        let now = Reading::of(game);
        // A game first seen past the window has no first clear to time.
        self.over |= now.at >= CLEAR_WINDOW;
        let Some(then) = self.last.replace(now) else { return };
        let fought = now.deaths > then.deaths || now.takedowns > then.takedowns;
        self.follow_buffs(then, now, fought);
        if self.over {
            return;
        }
        let started = !self.camps.is_empty();
        let last_camp_done = self.camps.len() == FULL_CLEAR && now.at - self.camps[FULL_CLEAR - 1].at >= CAMP_GAP;
        if now.at >= CLEAR_WINDOW || last_camp_done || started && (fought || now.gold < then.gold) {
            self.over = true;
            return;
        }
        let gained = f64::from(now.gold) - f64::from(then.gold) - PASSIVE_GOLD * (now.at - then.at);
        if fought || then.at < CAMPS_UP || gained < KILL_GOLD {
            return;
        }
        // Within `CAMP_GAP` of the sixth camp, a kill is that camp's: the check above ends the clear
        // before a seventh could start.
        let at = f64::midpoint(then.at, now.at);
        match self.camps.last_mut() {
            Some(last) if at - last.at < CAMP_GAP => {
                *last = Camp { at, kills: last.kills + 1, gold: last.gold + gained }
            }
            _ => self.camps.push(Camp { at, kills: 1, gold: gained }),
        }
    }

    /// Buffs, all game: a kill worth a buff's gold with no other kill around it.
    fn follow_buffs(&mut self, then: Reading, now: Reading, fought: bool) {
        if self.buff_seen.is_some_and(|seen| now.at - seen >= BUFF_ALONE) {
            self.buffs.extend(self.buff_seen.take());
        }
        let gained = f64::from(now.gold) - f64::from(then.gold) - PASSIVE_GOLD * (now.at - then.at);
        if then.at < CAMPS_UP || gained < KILL_GOLD {
            return;
        }
        let at = f64::midpoint(then.at, now.at);
        let alone = self.last_kill.replace(at).is_none_or(|last| at - last >= BUFF_ALONE);
        let trusted = !fought && now.at - then.at <= BUFF_READING;
        // Another kill this close to one worth a buff's gold makes that one a minion or a small monster.
        self.buff_seen = (alone && trusted && BUFF_GOLD.contains(&gained)).then_some(at);
    }

    /// The first clear's camps, rounded to tenths of a second: six for a full clear, fewer for
    /// one still running or ended early.
    #[must_use]
    pub fn camps(&self) -> Vec<f64> {
        self.camps.iter().map(|c| (c.at * 10.0).round() / 10.0).collect()
    }

    /// What comes back after game time `now`, soonest first: every buff the player killed, all
    /// game, and the small camps of the first clear, each from the moment it dies. Only the first
    /// clear's small camps: later on, their gold cannot be told from gold from minions, plates or
    /// wards.
    #[must_use]
    pub fn respawns(&self, now: f64) -> Vec<Respawn> {
        let camps = self.camps.iter().filter(|c| !c.buff()).map(|c| (c.at + CAMP_RESPAWN, false));
        let buffs = self.buffs.iter().map(|at| (at + BUFF_RESPAWN, true));
        let mut respawns: Vec<Respawn> =
            camps.chain(buffs).map(|(at, buff)| Respawn { at: at.round(), buff }).filter(|r| r.at > now).collect();
        respawns.sort_by(|a, b| a.at.total_cmp(&b.at));
        respawns
    }

    /// Whether the game has shown the player in the jungle: the overlay then keeps their first
    /// clear all game, from before its first camp to its result.
    #[must_use]
    pub const fn jungling(&self) -> bool {
        self.jungling
    }

    /// Whether no more camps count: the sixth is done, or the clear ended before it.
    #[must_use]
    pub const fn over(&self) -> bool {
        self.over
    }
}

/// Where the clear stands against the player's fastest full clear on the champion.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Split {
    /// Camps cleared so far: none while the clear is still to start.
    pub camp: usize,
    /// When the latest one was cleared.
    pub at: f64,
    /// When the same camp was cleared in the player's fastest full clear.
    pub best: Option<f64>,
    /// The player's fastest full clear, the time to beat.
    #[serde(default)]
    pub goal: Option<f64>,
    /// No more camps count: the sixth is done, or the clear ended before it.
    #[serde(default)]
    pub over: bool,
}

impl Split {
    #[must_use]
    pub fn of(camps: &[f64], fastest: Option<&[f64]>, over: bool) -> Self {
        let goal = fastest.and_then(full_clear);
        let Some(&at) = camps.last() else { return Self { camp: 0, at: 0.0, best: None, goal, over } };
        let camp = camps.len();
        Self { camp, at, best: fastest.and_then(|f| f.get(camp - 1)).copied(), goal, over }
    }
}

/// The full clear time of a game's camps, when it had one.
#[must_use]
pub fn full_clear(camps: &[f64]) -> Option<f64> {
    camps.get(FULL_CLEAR - 1).copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(time: f64, gold: u32) -> LiveGame {
        LiveGame { game_time: time, current_gold: gold, position: Some(Role::Jungle), ..LiveGame::default() }
    }

    /// Readings four a second from `from` to `to`, gold rising by passive income, plus `kills`.
    fn readings(from: f64, to: f64, kills: &[(f64, u32)]) -> Vec<LiveGame> {
        let mut games = Vec::new();
        let mut gold = 500.0;
        let mut time = from;
        while time <= to {
            gold += 2.04 * 0.25;
            for &(when, reward) in kills {
                if when > time - 0.25 && when <= time {
                    gold += f64::from(reward);
                }
            }
            #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "test gold is small")]
            games.push(at(time, gold as u32));
            time += 0.25;
        }
        games
    }

    fn replay(games: &[LiveGame]) -> ClearTimer {
        let mut timer = ClearTimer::default();
        for game in games {
            timer.update(game);
        }
        timer
    }

    fn clear(from: f64, to: f64, kills: &[(f64, u32)]) -> ClearTimer {
        replay(&readings(from, to, kills))
    }

    /// The local player's scoreboard line with `takedowns` kills.
    fn me(takedowns: u16) -> lcu::scoreboard::Line {
        lcu::scoreboard::Line { me: true, kills: takedowns, assists: 0, ..crate::history::tests::line("Viego", 0) }
    }

    #[test]
    fn times_each_camp_at_its_last_kill_within_an_eighth_of_a_second() {
        let timer =
            clear(90.0, 200.0, &[(103.3, 90), (121.6, 14), (123.1, 14), (124.9, 55), (141.05, 80), (170.0, 20)]);
        let camps = timer.camps();
        assert_eq!(camps.len(), 4, "{camps:?}");
        for (got, want) in camps.iter().zip([103.3, 124.9, 141.05, 170.0]) {
            assert!((got - want).abs() <= 0.2, "{got} against {want}");
        }
    }

    #[test]
    fn the_starting_gold_passive_income_and_spending_are_not_kills() {
        let mut timer = ClearTimer::default();
        timer.update(&at(0.04, 0));
        timer.update(&at(1.15, 500));
        timer.update(&at(65.0, 500));
        timer.update(&at(75.0, 520));
        timer.update(&at(75.25, 100));
        assert_eq!(timer.camps(), Vec::<f64>::new());
    }

    #[test]
    fn a_back_a_death_or_a_takedown_ends_the_clear_before_its_sixth_camp() {
        let games = readings(90.0, 170.0, &[(103.4, 90), (124.9, 83), (150.0, 70)]);
        let changed_from_2_10 = |change: fn(&mut LiveGame)| {
            let mut games = games.clone();
            games.iter_mut().filter(|g| g.game_time >= 130.0).for_each(change);
            replay(&games)
        };
        let back = changed_from_2_10(|g| g.current_gold -= 400);
        let death = changed_from_2_10(|g| g.deaths = 1);
        let takedown = changed_from_2_10(|g| {
            g.current_gold += 150;
            g.teams[0].players.push(me(1));
        });
        for (timer, why) in [(back, "back"), (death, "death"), (takedown, "takedown")] {
            assert_eq!(timer.camps(), [103.4, 124.9], "{why}");
            assert!(timer.over() && timer.jungling(), "{why}");
        }
        let running = clear(90.0, 135.0, &[(103.4, 90), (124.9, 83)]);
        assert!(!running.over(), "no end, still running");
    }

    #[test]
    fn a_takedown_before_the_first_camp_is_no_camp_and_ends_nothing() {
        let mut games = readings(60.0, 120.0, &[(80.0, 300), (103.4, 90)]);
        games.iter_mut().filter(|g| g.game_time >= 80.0).for_each(|g| g.teams[0].players.push(me(1)));
        assert_eq!(replay(&games).camps(), [103.4]);
    }

    #[test]
    fn the_sixth_camp_ends_the_clear_at_its_last_kill() {
        let kills =
            [(95.0, 90), (115.0, 83), (135.0, 70), (155.0, 100), (175.0, 90), (192.0, 14), (195.0, 55), (230.0, 60)];
        let timer = clear(90.0, 260.0, &kills);
        let camps = timer.camps();
        assert_eq!(camps.len(), FULL_CLEAR, "{camps:?}");
        assert!((camps[5] - 195.0).abs() <= 0.2, "{camps:?}");
        assert!(timer.over());
    }

    #[test]
    fn reads_fast_only_for_a_jungler_early() {
        assert!(needs_precision(&at(200.0, 0)));
        assert!(!needs_precision(&at(CLEAR_WINDOW, 0)));
        assert!(!needs_precision(&LiveGame { position: Some(Role::Middle), ..at(100.0, 0) }));
        let mut timer = ClearTimer::default();
        timer.update(&at(400.0, 0));
        timer.update(&at(400.25, 900));
        assert_eq!(timer.camps(), Vec::<f64>::new(), "no clear after the window");
    }

    /// The readings of a recorded game, cut by `scripts/clear-fixture.sh`: game time, gold in hand,
    /// deaths, and kills plus assists, about once a second.
    fn recorded(name: &str) -> Vec<LiveGame> {
        let path = format!("{}/fixtures/clear/{name}.jsonl", env!("CARGO_MANIFEST_DIR"));
        std::fs::read_to_string(path)
            .unwrap()
            .lines()
            .map(|line| {
                let (time, gold, deaths, takedowns): (f64, f64, u32, u16) = serde_json::from_str(line).unwrap();
                #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "gold in hand is small")]
                let mut game = at(time, gold as u32);
                game.deaths = deaths;
                game.teams[0].players.push(me(takedowns));
                game
            })
            .collect()
    }

    #[test]
    fn a_recorded_full_clear_from_red_is_six_camps_and_nothing_after() {
        let mut timer = ClearTimer::default();
        for game in recorded("red-start") {
            timer.update(&game);
        }
        // Red, krugs, raptors, wolves, blue and gromp, each at the reading where its last gold showed.
        // After them come an assist at 3:42, a back at 4:11, a second clear and a kill at 5:22.
        let last_gold_seen = [91.34, 118.67, 145.08, 169.40, 190.70, 203.84];
        let camps = timer.camps();
        assert_eq!(camps.len(), last_gold_seen.len(), "{camps:?}");
        for (camp, seen) in camps.iter().zip(last_gold_seen) {
            assert!(seen - 1.1 < *camp && *camp <= seen, "{camp} against {seen}");
        }
    }

    #[test]
    fn the_recorded_clear_shows_camp_by_camp_and_keeps_its_time() {
        let mut timer = ClearTimer::default();
        let mut shown: Vec<(f64, usize)> = Vec::new();
        for game in recorded("red-start") {
            timer.update(&game);
            let camps = timer.camps().len();
            if shown.last().is_none_or(|&(_, before)| before != camps) {
                shown.push((game.game_time, camps));
            }
        }
        assert_eq!(shown.iter().map(|&(_, camps)| camps).collect::<Vec<_>>(), [0, 1, 2, 3, 4, 5, 6]);
        assert!(timer.over() && timer.jungling());
    }

    #[test]
    fn the_recorded_clear_comes_back_camp_by_camp_and_buffs_last() {
        let timer = replay(&recorded("red-start"));
        let respawns = timer.respawns(240.0);
        let kinds: Vec<bool> = respawns.iter().map(|r| r.buff).collect();
        assert_eq!(kinds, [false, false, false, false, true, true], "{respawns:?}");
        // Red at 1:30.8 and blue at 3:10.2, five minutes on.
        assert_eq!((respawns[4].at, respawns[5].at), (391.0, 490.0));
        assert_eq!(timer.respawns(360.0).len(), 2, "the small camps are back by 6:00");
        assert_eq!(timer.respawns(500.0), []);
    }

    #[test]
    fn a_buff_is_one_ninety_gold_kill_and_respawns_show_as_each_camp_dies() {
        let games = readings(90.0, 140.0, &[(95.0, 90), (115.0, 85)]);
        let running = replay(&games);
        assert!(!running.over(), "the clear still runs");
        assert_eq!(
            running.respawns(120.0),
            [Respawn { at: 250.0, buff: false }, Respawn { at: 395.0, buff: true }],
            "all three wolves at once are not a buff"
        );
        let just_died = clear(90.0, 96.0, &[(95.0, 90)]);
        assert_eq!(just_died.respawns(96.0), [], "a buff counts once nothing else died beside it");
    }

    #[test]
    fn buffs_are_followed_all_game_and_a_wave_worth_as_much_is_no_buff() {
        // A second a reading, as the game is read past the first clear.
        let mut timer = ClearTimer::default();
        let mut gold = 1_000.0;
        // The second red at 12:00; at 14:00 a wave dies to one ability, 88 gold and then a cannon.
        let kills = [(720, 90.0), (840, 88.0), (841, 62.0), (900, 90.0)];
        for second in 400..960 {
            let time = f64::from(second);
            gold += 2.04 + kills.iter().find(|k| k.0 == second).map_or(0.0, |k| k.1);
            #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "test gold is small")]
            let mut game = at(time, gold as u32);
            // The kill at 15:00 is a champion's, worth what a buff is.
            if second >= 900 {
                game.teams[0].players.push(me(1));
            }
            timer.update(&game);
        }
        assert!(timer.over() && timer.camps().is_empty(), "no first clear this late");
        assert_eq!(timer.respawns(725.0), [Respawn { at: 1020.0, buff: true }]);
        assert_eq!(timer.respawns(950.0), [Respawn { at: 1020.0, buff: true }]);
        assert_eq!(timer.respawns(1020.0), []);
    }

    #[test]
    fn splits_against_the_fastest_clear() {
        let fastest = [100.0, 120.0, 140.0, 160.0, 180.0, 200.0];
        let goal = Some(200.0);
        assert_eq!(
            Split::of(&[101.5, 119.0], Some(&fastest), false),
            Split { camp: 2, at: 119.0, best: Some(120.0), goal, over: false }
        );
        assert_eq!(
            Split::of(&[101.5], None, true),
            Split { camp: 1, at: 101.5, best: None, goal: None, over: true },
            "ended after one camp"
        );
        assert_eq!(
            Split::of(&[], Some(&fastest), false),
            Split { camp: 0, at: 0.0, best: None, goal, over: false },
            "a clear still to start"
        );
        assert_eq!(full_clear(&fastest[..3]), None);
        assert_eq!(full_clear(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]), Some(6.0));
    }
}

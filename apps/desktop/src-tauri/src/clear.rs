//! Times a jungler's first clear to a fraction of a second.
//!
//! The game's Live Client Data API reports no camp kills. A kill does show as a jump in the
//! player's gold, though, and the game reads that four times a second while a clear can still be
//! running (see `FAST_POLL`). Each kill is placed halfway between the readings on either side of
//! it, so its time is off by an eighth of a second at most. Kills a few seconds apart, such as the
//! small monsters of a camp, are one camp, timed at the last.
//!
//! The thresholds are reasoned, not yet checked against a recorded game.

use std::time::Duration;

use lcu::live::LiveGame;
use rift_types::Role;
use serde::{Deserialize, Serialize};

/// Game time by which any first clear is over.
pub const CLEAR_WINDOW: f64 = 6.0 * 60.0;
/// How often the game is read while a clear can be running.
pub const FAST_POLL: Duration = Duration::from_millis(250);
/// Gold beyond passive income, gained between two readings, that means a monster died.
const KILL_GOLD: f64 = 10.0;
/// Passive income per second, which an early reading must not take for a kill.
const PASSIVE_GOLD: f64 = 2.1;
/// Kills closer together than this, in seconds, belong to the same camp.
const CAMP_GAP: f64 = 4.0;
/// Camps in a full clear.
pub const FULL_CLEAR: usize = 6;

/// Whether the game needs reading fast: the player jungles and a clear can still be running.
#[must_use]
pub fn needs_precision(game: &LiveGame) -> bool {
    game.position == Some(Role::Jungle) && game.game_time < CLEAR_WINDOW
}

/// Each camp the player cleared, by game time, from the readings of one game.
#[derive(Debug, Clone, Default)]
pub struct ClearTimer {
    last: Option<(f64, u32)>,
    camps: Vec<f64>,
}

impl ClearTimer {
    pub fn update(&mut self, game: &LiveGame) {
        if !needs_precision(game) {
            return;
        }
        let (now, gold) = (game.game_time, game.current_gold);
        if let Some((then, before)) = self.last
            && now > then
        {
            let gained = f64::from(gold) - f64::from(before) - PASSIVE_GOLD * (now - then);
            if gained >= KILL_GOLD {
                let at = f64::midpoint(then, now);
                match self.camps.last_mut() {
                    Some(last) if at - *last < CAMP_GAP => *last = at,
                    _ => self.camps.push(at),
                }
            }
        }
        self.last = Some((now, gold));
    }

    /// Camp times so far, rounded to tenths of a second.
    #[must_use]
    pub fn camps(&self) -> Vec<f64> {
        self.camps.iter().map(|t| (t * 10.0).round() / 10.0).collect()
    }
}

/// Where the clear stands against the player's fastest full clear on the champion.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Split {
    /// Camps cleared so far.
    pub camp: usize,
    /// When the latest one was cleared.
    pub at: f64,
    /// When the same camp was cleared in the player's fastest full clear.
    pub best: Option<f64>,
}

impl Split {
    #[must_use]
    pub fn of(camps: &[f64], fastest: Option<&[f64]>) -> Option<Self> {
        let at = *camps.last()?;
        let camp = camps.len();
        Some(Self { camp, at, best: fastest.and_then(|f| f.get(camp - 1)).copied() })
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
    fn clear(from: f64, to: f64, kills: &[(f64, u32)]) -> ClearTimer {
        let mut timer = ClearTimer::default();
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
            timer.update(&at(time, gold as u32));
            time += 0.25;
        }
        timer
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
    fn passive_income_and_spending_are_not_kills() {
        let mut timer = ClearTimer::default();
        timer.update(&at(65.0, 500));
        timer.update(&at(75.0, 520));
        timer.update(&at(75.25, 100));
        assert_eq!(timer.camps(), Vec::<f64>::new());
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
        let mut me = lcu::scoreboard::Line { me: true, ..crate::history::tests::line("Viego", 0) };
        std::fs::read_to_string(path)
            .unwrap()
            .lines()
            .map(|line| {
                let (time, gold, deaths, takedowns): (f64, f64, u32, u16) = serde_json::from_str(line).unwrap();
                (me.kills, me.assists) = (takedowns, 0);
                let mut game = at(time, 0);
                #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "gold in hand is small")]
                let gold = gold as u32;
                (game.current_gold, game.deaths) = (gold, deaths);
                game.teams[0].players.push(me.clone());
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
    fn splits_against_the_fastest_clear() {
        let fastest = [100.0, 120.0, 140.0];
        assert_eq!(Split::of(&[101.5, 119.0], Some(&fastest)), Some(Split { camp: 2, at: 119.0, best: Some(120.0) }));
        assert_eq!(Split::of(&[101.5], None), Some(Split { camp: 1, at: 101.5, best: None }));
        assert_eq!(Split::of(&[], Some(&fastest)), None);
        assert_eq!(full_clear(&fastest), None);
        assert_eq!(full_clear(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0]), Some(6.0));
    }
}

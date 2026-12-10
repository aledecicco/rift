//! Picks the moments of a game worth a clip, from its match-v5 timeline.

use lcu::director::Shot;
use rift_types::{PlayerTimeline, TimelineEvent};
use serde::Serialize;

/// Clips made from one game at most.
pub const MAX_CLIPS: usize = 5;
/// Kills closer together than this, in milliseconds, are one moment: a double kill, a teamfight.
const STREAK_GAP: u64 = 10_000;

/// A kill: game time in milliseconds, and where.
type Kill = (u64, i32, i32);
/// A run of kills close together, with its place in the game.
struct Streak {
    kills: Vec<Kill>,
    order: usize,
}

/// A moment worth a clip.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Highlight {
    pub shot: Shot,
    /// The player's kills in it.
    pub kills: usize,
}

/// The player's best moments of the game, in the order they happened: their kill streaks, the
/// biggest first when there are too many.
#[must_use]
pub fn highlights(t: &PlayerTimeline) -> Vec<Highlight> {
    let mut found: Vec<Streak> = Vec::new();
    for e in &t.events {
        let TimelineEvent::Kill { at, x, y } = *e else { continue };
        match found.last_mut() {
            Some(s) if s.kills.last().is_some_and(|&(last, ..)| at - last <= STREAK_GAP) => s.kills.push((at, x, y)),
            _ => found.push(Streak { kills: vec![(at, x, y)], order: found.len() }),
        }
    }
    found.sort_by(|a, b| b.kills.len().cmp(&a.kills.len()).then(a.order.cmp(&b.order)));
    found.truncate(MAX_CLIPS);
    found.sort_by_key(|s| s.order);
    found
        .into_iter()
        .filter_map(|Streak { kills: streak, .. }| {
            let (first, ..) = *streak.first()?;
            let (last, x, y) = *streak.last()?;
            #[expect(clippy::cast_precision_loss, reason = "game times are far below 2^52 ms")]
            let shot = Shot { from: first as f64 / 1000.0, to: last as f64 / 1000.0, x, y };
            Some(Highlight { shot, kills: streak.len() })
        })
        .collect()
}

/// Progress of the clips being made, sent to the window as each one is done.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Progress {
    pub game_id: u64,
    pub total: usize,
    /// The video files made so far.
    pub made: Vec<String>,
    /// Set when the clips stopped early.
    pub error: Option<String>,
    pub done: bool,
}

#[cfg(test)]
mod tests {
    use rift_types::ChampionId;

    use super::*;

    fn kill(seconds: f64, x: i32) -> TimelineEvent {
        #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "test times are small")]
        TimelineEvent::Kill { at: (seconds * 1000.0) as u64, x, y: 100 }
    }

    fn game(events: Vec<TimelineEvent>) -> PlayerTimeline {
        PlayerTimeline {
            match_id: "EUW1_1".into(),
            champion: ChampionId(103),
            role: None,
            win: true,
            duration: 1800,
            runes: vec![],
            me: vec![],
            opponent: vec![],
            gold_lead: vec![],
            events,
            badges: None,
        }
    }

    #[test]
    fn joins_kills_close_together_into_one_moment() {
        let found = highlights(&game(vec![
            kill(300.0, 1),
            TimelineEvent::Ward { at: 301_000 },
            kill(600.0, 2),
            kill(607.5, 3),
            kill(616.0, 4),
            kill(900.0, 5),
        ]));
        assert_eq!(
            found,
            [
                Highlight { shot: Shot { from: 300.0, to: 300.0, x: 1, y: 100 }, kills: 1 },
                Highlight { shot: Shot { from: 600.0, to: 616.0, x: 4, y: 100 }, kills: 3 },
                Highlight { shot: Shot { from: 900.0, to: 900.0, x: 5, y: 100 }, kills: 1 },
            ]
        );
    }

    #[test]
    fn keeps_the_biggest_moments_in_game_order() {
        let mut events: Vec<TimelineEvent> = (0..8).map(|i| kill(100.0 + f64::from(i) * 60.0, i)).collect();
        events.extend([kill(1000.0, 90), kill(1005.0, 91)]);
        let found = highlights(&game(events));
        assert_eq!(found.len(), MAX_CLIPS);
        assert_eq!(found.iter().map(|h| h.kills).collect::<Vec<_>>(), [1, 1, 1, 1, 2]);
        assert!(found.windows(2).all(|w| w[0].shot.from < w[1].shot.from));
        assert_eq!(highlights(&game(vec![])), []);
    }
}

//! Picks the moments of a game worth a clip: from its match-v5 timeline, which says where each
//! kill happened, or else from the player's kills as the game announced them while it ran.

use crit_types::{PlayerTimeline, TimelineEvent};
use lcu::director::{Focus, Shot};
use lcu::live::Kills;

/// Clips made from one game at most.
pub const MAX_CLIPS: usize = 5;
/// Kills closer together than this, in milliseconds, are one moment: a double kill, a teamfight.
const STREAK_GAP: u64 = 10_000;

/// One of the player's kills.
struct Kill {
    /// Game time in milliseconds.
    at: u64,
    /// Whether the game counted it in a multikill with the kill before, however long after it came.
    continues: bool,
    /// Whether it killed the last enemy standing.
    ace: bool,
    focus: Focus,
}

/// A run of kills close together, with its place in the game.
struct Streak {
    kills: Vec<Kill>,
    order: usize,
}

impl Streak {
    fn ace(&self) -> bool {
        self.kills.iter().any(|k| k.ace)
    }
}

/// A moment worth a clip.
#[derive(Debug, Clone, PartialEq)]
pub struct Highlight {
    pub shot: Shot,
    /// The player's kills in it.
    pub kills: usize,
}

/// The player's best moments of the game from Riot's record of it, the camera over where each
/// ended.
#[must_use]
pub fn highlights(t: &PlayerTimeline) -> Vec<Highlight> {
    pick(t.events.iter().filter_map(|e| match *e {
        TimelineEvent::Kill { at, x, y } => {
            Some(Kill { at, continues: false, ace: false, focus: Focus::Spot { x, y } })
        }
        _ => None,
    }))
}

/// The player's best moments of the game from the kills it announced, the camera on the player.
#[must_use]
pub fn announced_highlights(kills: &Kills) -> Vec<Highlight> {
    pick(kills.each.iter().map(|k| {
        #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "game time is positive and small")]
        let at = (k.at.max(0.0) * 1000.0).round() as u64;
        Kill { at, continues: k.streak > 1, ace: k.ace, focus: Focus::Player(kills.name.clone()) }
    }))
}

/// The kill streaks, in the order they happened; the most kills first when there are too many,
/// and of as many kills, the one that ended in an ace.
fn pick(kills: impl IntoIterator<Item = Kill>) -> Vec<Highlight> {
    let mut found: Vec<Streak> = Vec::new();
    for kill in kills {
        match found.last_mut() {
            Some(s) if kill.continues || s.kills.last().is_some_and(|l| kill.at.saturating_sub(l.at) <= STREAK_GAP) => {
                s.kills.push(kill);
            }
            _ => found.push(Streak { kills: vec![kill], order: found.len() }),
        }
    }
    found.sort_by(|a, b| b.kills.len().cmp(&a.kills.len()).then(b.ace().cmp(&a.ace())).then(a.order.cmp(&b.order)));
    found.truncate(MAX_CLIPS);
    found.sort_by_key(|s| s.order);
    found
        .into_iter()
        .filter_map(|Streak { kills, .. }| {
            let first = kills.first()?.at;
            let last = kills.last()?;
            #[expect(clippy::cast_precision_loss, reason = "game times are far below 2^52 ms")]
            let shot = Shot { from: first as f64 / 1000.0, to: last.at as f64 / 1000.0, focus: last.focus.clone() };
            Some(Highlight { shot, kills: kills.len() })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use crit_types::ChampionId;
    use lcu::live::Kill as Announced;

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

    const fn spot(x: i32) -> Focus {
        Focus::Spot { x, y: 100 }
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
                Highlight { shot: Shot { from: 300.0, to: 300.0, focus: spot(1) }, kills: 1 },
                Highlight { shot: Shot { from: 600.0, to: 616.0, focus: spot(4) }, kills: 3 },
                Highlight { shot: Shot { from: 900.0, to: 900.0, focus: spot(5) }, kills: 1 },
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

    fn announced(each: Vec<Announced>) -> Kills {
        Kills { name: "Myself".into(), each }
    }

    const fn at(at: f64, streak: u8, ace: bool) -> Announced {
        Announced { at, streak, ace }
    }

    #[test]
    fn from_the_announced_kills_follows_the_player_through_each_streak() {
        let found =
            announced_highlights(&announced(vec![at(322.0, 1, false), at(654.9, 1, false), at(659.0, 2, false)]));
        let me = Focus::Player("Myself".into());
        assert_eq!(
            found,
            [
                Highlight { shot: Shot { from: 322.0, to: 322.0, focus: me.clone() }, kills: 1 },
                Highlight { shot: Shot { from: 654.9, to: 659.0, focus: me }, kills: 2 },
            ]
        );
        assert_eq!(announced_highlights(&announced(vec![])), []);
    }

    #[test]
    fn a_multikill_the_game_counted_is_one_moment_however_long_it_took() {
        let penta = [at(1500.0, 1, false), at(1508.0, 2, false), at(1516.0, 3, false), at(1524.0, 4, false)];
        let mut each = penta.to_vec();
        each.push(at(1546.0, 5, true));
        let found = announced_highlights(&announced(each));
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].kills, found[0].shot.from, found[0].shot.to), (5, 1500.0, 1546.0));
    }

    #[test]
    fn of_moments_alike_an_ace_is_kept_first() {
        let mut each: Vec<Announced> = (0..5).map(|i| at(100.0 + f64::from(i) * 60.0, 1, false)).collect();
        each.push(at(900.0, 1, true));
        let found = announced_highlights(&announced(each));
        assert_eq!(found.len(), MAX_CLIPS);
        assert_eq!(found.last().map(|h| h.shot.from), Some(900.0), "the ace stays, the last lone kill goes");
        assert_eq!(found.first().map(|h| h.shot.from), Some(100.0));
    }
}

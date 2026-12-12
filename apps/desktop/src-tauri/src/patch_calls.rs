//! Crit's calls for a patch: which way each changed champion's win rate goes and by how much,
//! made from the patch's own numbers before anyone has played it, then set beside the win rate
//! the patch's games show. The size of a call is learned from how earlier patches' changes moved
//! win rates; until enough of those are known, and until sized calls do better on patches they
//! were not learned from than calling no change at all, a call is a direction only.
//!
//! A win rate also moves when nothing about the champion changed: its games are a sample, and
//! the patch moves everyone around it. A call is only judged when the move is larger than that.

use std::collections::HashMap;

use crit_types::{ChampionId, DayStats, Patch, Role, StatsSnapshot};
use serde::Serialize;

use crate::patch_notes::{Change, PatchNotes, Verdict};

/// Kinds of numeric change a call is made from: base stats, cooldowns, costs, ranges, and ability
/// damage, shields and healing.
pub const KINDS: usize = 5;
/// How much each of a champion's Q, W, E and R matters to what it deals, 1 for an ability of
/// average weight; a champion without an entry has every ability at 1.
pub type Importance = HashMap<ChampionId, [f64; 4]>;
/// How much each kind changed for one champion: the mean relative change, positive when it helps.
pub type Features = [f64; KINDS];
/// Points of win rate a full (100%) change of each kind moved, as earlier patches showed.
pub type Weights = [f64; KINDS];

/// Games a champion needs in its role on a patch before its win rate there is told.
pub const MIN_GAMES: u32 = 200;
/// Champions with a known outcome on earlier patches before calls carry a size.
pub const MIN_SAMPLES: usize = 20;
/// Earlier patches the size of a call is learned from.
pub const HISTORY: usize = 3;
/// Keeps the fit steady when a kind of change is rare.
const RIDGE: f64 = 1e-4;
/// A call smaller than this, in points of win rate, is not counted as a call either way.
pub const CALLED: f64 = 0.1;
/// Untouched champions the patch needs before their moves measure its drift.
const MIN_UNTOUCHED: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Up,
    Down,
}

/// A champion's win rate in its most played role on one patch, in points.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rate {
    pub games: u32,
    pub rate: f64,
}

/// One champion the patch changed in its numbers.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Call {
    pub id: ChampionId,
    pub slug: String,
    pub name: String,
    pub role: Role,
    /// On the patch before.
    pub before: Rate,
    /// Which way the patch's numbers point; `None` when they point both ways.
    pub direction: Option<Direction>,
    /// The called change in points of win rate; `None` until earlier patches give calls a size.
    pub predicted: Option<f64>,
    /// On the patch itself, once it has the games.
    pub now: Option<Rate>,
    /// How far the win rate moves with nothing behind it, in points: what its games leave to
    /// chance, and how far the patch moved champions it did not touch. A smaller move says
    /// nothing either way. `None` until the patch has the games.
    pub margin: Option<f64>,
    /// The patch's win rate as its days went by, oldest first, from the day it had the games.
    pub track: Vec<Tracked>,
}

/// A champion's win rate on a patch up to and with one of its days.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Tracked {
    /// The patch's day, 1 for the first day any of its games were played.
    pub day: u32,
    /// Games so far.
    pub games: u32,
    /// Win rate so far, in points.
    pub rate: f64,
}

/// How one earlier patch's calls went.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Record {
    pub patch: Patch,
    /// Calls made with a direction, on champions whose win rate then moved by more than its margin.
    pub calls: u32,
    /// Those whose win rate moved the way called.
    pub right: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PatchCalls {
    pub from: Patch,
    pub to: Patch,
    /// The largest called change first; calls without a size keep the patch notes' order after them.
    pub champions: Vec<Call>,
    /// Newest first.
    pub record: Vec<Record>,
    /// How far a sized call usually is from the win rate that follows, in points, measured on
    /// patches the sizes were not learned from. `None` while calls carry no size.
    pub miss: Option<f64>,
}

/// One earlier call with its outcome: what the fit learns from.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Sample {
    pub features: Features,
    /// The points the win rate then moved.
    pub moved: f64,
    /// The move's margin, in points: a move known less exactly teaches less.
    pub margin: f64,
}

/// The numbers of a change as the patch notes write them, `17/16.5/16`, one per rank.
fn numbers(text: &str) -> Vec<f64> {
    text.split('/').filter_map(|n| n.trim().trim_end_matches('%').parse().ok()).collect()
}

/// The mean relative change across ranks; `None` when a rank started at zero or the ranks differ.
fn relative(change: &Change) -> Option<f64> {
    let (before, after) = (numbers(change.before.as_deref()?), numbers(change.after.as_deref()?));
    if before.is_empty() || before.len() != after.len() || before.contains(&0.0) {
        return None;
    }
    #[expect(clippy::cast_precision_loss, reason = "a handful of ranks")]
    let mean = before.iter().zip(&after).map(|(b, a)| (a - b) / b).sum::<f64>() / before.len() as f64;
    Some(mean)
}

/// How much each kind of number changed for a champion, positive when the change helps it. A
/// change to an ability counts by how much the ability matters to the champion: 10% off the
/// damage it deals most of its damage with is more than 10% off one it hardly uses.
pub fn features(changes: &[Change], importance: Option<&[f64; 4]>) -> Features {
    let mut found = [0.0; KINDS];
    for change in changes {
        let Some(by) = relative(change) else { continue };
        let slot = ["Q ", "W ", "E ", "R "].iter().position(|key| change.what.starts_with(key));
        let by = by * slot.zip(importance).map_or(1.0, |(slot, importance)| importance[slot]);
        if change.what.ends_with(" cooldown") {
            found[1] -= by;
        } else if change.what.ends_with(" cost") {
            found[2] -= by;
        } else if change.what.ends_with(" range") {
            found[3] += by;
        } else if [" damage", " shield", " heal"].iter().any(|amount| change.what.contains(amount)) {
            found[4] += by;
        } else {
            found[0] += by;
        }
    }
    found
}

/// Which way a champion's numeric changes point: up when every one helps, down when every one hurts.
fn direction(changes: &[Change]) -> Option<Direction> {
    let numeric = || changes.iter().filter(|c| c.before.is_some());
    let all = |verdict: Verdict| numeric().count() > 0 && numeric().all(|c| c.verdict == verdict);
    if all(Verdict::Buff) {
        Some(Direction::Up)
    } else if all(Verdict::Nerf) {
        Some(Direction::Down)
    } else {
        None
    }
}

/// The weights that best explain `samples`: least squares through the origin, each sample counted
/// by how exactly its move is known (one over its margin squared), held steady by a small ridge.
/// `None` with fewer than `MIN_SAMPLES`.
pub fn fit(samples: &[Sample]) -> Option<Weights> {
    if samples.len() < MIN_SAMPLES {
        return None;
    }
    // The normal equations, (XᵀX + λI) w = Xᵀy, solved by elimination.
    let mut a = [[0.0; KINDS + 1]; KINDS];
    for Sample { features: x, moved, margin } in samples {
        let known = 1.0 / margin.max(CALLED).powi(2);
        for i in 0..KINDS {
            for j in 0..KINDS {
                a[i][j] += known * x[i] * x[j];
            }
            a[i][KINDS] += known * x[i] * moved;
        }
    }
    for (i, row) in a.iter_mut().enumerate() {
        row[i] += RIDGE;
    }
    for i in 0..KINDS {
        let pivot = (i..KINDS).max_by(|&p, &q| a[p][i].abs().total_cmp(&a[q][i].abs()))?;
        a.swap(i, pivot);
        let lead = a[i][i];
        for value in &mut a[i][i..] {
            *value /= lead;
        }
        for k in 0..KINDS {
            if k != i {
                let factor = a[k][i];
                for j in i..=KINDS {
                    a[k][j] -= factor * a[i][j];
                }
            }
        }
    }
    Some(std::array::from_fn(|i| a[i][KINDS]))
}

/// The called change in points of win rate.
pub fn predict(weights: &Weights, features: &Features) -> f64 {
    weights.iter().zip(features).map(|(w, x)| w * x).sum()
}

/// How sized calls do on patches they were not learned from. Each of `patches` holds one earlier
/// patch's samples; each in turn is called from the others. The usual distance between call and
/// outcome, in points, when that is closer than calling no change at all; `None` when it is not,
/// or with fewer than two patches to hold one out.
pub fn held_out(patches: &[Vec<Sample>]) -> Option<f64> {
    if patches.len() < 2 {
        return None;
    }
    let (mut off, mut still, mut count) = (0.0, 0.0, 0.0);
    for (i, held) in patches.iter().enumerate() {
        let others: Vec<Sample> =
            patches.iter().enumerate().filter(|(j, _)| *j != i).flat_map(|(_, p)| p.iter().copied()).collect();
        let weights = fit(&others)?;
        for sample in held {
            off += (predict(&weights, &sample.features) - sample.moved).powi(2);
            still += sample.moved.powi(2);
            count += 1.0;
        }
    }
    (count > 0.0 && off < still).then(|| (off / count).sqrt())
}

/// What the games alone leave to chance in the move between two win rates, in points: the
/// standard error of the difference of two shares.
fn chance(before: Rate, now: Rate) -> f64 {
    let (b, n) = (f64::from(before.games), f64::from(now.games));
    let share = (before.rate * b + now.rate * n) / (b + n) / 100.0;
    100.0 * (share * (1.0 - share) * (1.0 / b + 1.0 / n)).sqrt()
}

/// How far the patch moved the win rates of champions it did not touch, beyond what their games
/// leave to chance, in points. Nothing with fewer than `MIN_UNTOUCHED` of them to measure it on.
fn drift(notes: &PatchNotes, before: &StatsSnapshot, now: &StatsSnapshot) -> f64 {
    let mut ids: Vec<ChampionId> = before.rows.iter().map(|r| r.champion).collect();
    ids.sort_unstable();
    ids.dedup();
    let moves: Vec<(f64, f64)> = ids
        .into_iter()
        .filter(|id| notes.champions.iter().all(|c| c.id != *id))
        .filter_map(|id| {
            let (role, was) = rate(before, id, None)?;
            let (_, is) = rate(now, id, Some(role))?;
            Some((is.rate - was.rate, chance(was, is)))
        })
        .collect();
    if moves.len() < MIN_UNTOUCHED {
        return 0.0;
    }
    #[expect(clippy::cast_precision_loss, reason = "a few hundred champions")]
    let mean = |of: fn(&(f64, f64)) -> f64| moves.iter().map(of).sum::<f64>() / moves.len() as f64;
    (mean(|(moved, _)| moved * moved) - mean(|(_, chance)| chance * chance)).max(0.0).sqrt()
}

/// A champion's most played role on a patch with its win rate there; `None` under `MIN_GAMES`.
fn rate(snapshot: &StatsSnapshot, champion: ChampionId, role: Option<Role>) -> Option<(Role, Rate)> {
    let row = snapshot
        .rows
        .iter()
        .filter(|r| r.champion == champion && role.is_none_or(|role| r.role == role))
        .max_by_key(|r| r.games)?;
    (row.games >= MIN_GAMES)
        .then(|| (row.role, Rate { games: row.games, rate: 100.0 * f64::from(row.wins) / f64::from(row.games) }))
}

/// The calls for `notes`' patch: every champion whose numbers changed and that had the games on
/// the patch before, with the win rate the patch itself shows once it has the games.
pub fn calls(
    notes: &PatchNotes,
    before: &StatsSnapshot,
    now: &StatsSnapshot,
    weights: Option<&Weights>,
    importance: &Importance,
) -> Vec<Call> {
    let drift = drift(notes, before, now);
    let mut found: Vec<Call> = notes
        .champions
        .iter()
        .filter(|c| !c.new && c.changes.iter().any(|change| change.before.is_some()))
        .filter_map(|c| {
            let (role, was) = rate(before, c.id, None)?;
            let predicted = weights.map(|w| predict(w, &features(&c.changes, importance.get(&c.id))));
            let is = rate(now, c.id, Some(role)).map(|(_, rate)| rate);
            let direction = match predicted {
                Some(p) if p >= CALLED => Some(Direction::Up),
                Some(p) if p <= -CALLED => Some(Direction::Down),
                Some(_) => None,
                None => direction(&c.changes),
            };
            Some(Call {
                id: c.id,
                slug: c.slug.clone(),
                name: c.name.clone(),
                role,
                before: was,
                direction,
                predicted,
                now: is,
                margin: is.map(|is| chance(was, is).hypot(drift)),
                track: vec![],
            })
        })
        .collect();
    found.sort_by(|a, b| {
        b.predicted.map(f64::abs).partial_cmp(&a.predicted.map(f64::abs)).unwrap_or(std::cmp::Ordering::Equal)
    });
    found
}

/// Gives each call the patch's win rate day by day, from `days`, the patch's games by day,
/// oldest first: one point a day the champion was played, once it has the games a win rate needs.
pub fn follow(calls: &mut [Call], days: &[DayStats]) {
    let Some(first) = days.iter().map(|d| d.day).min() else { return };
    for call in calls {
        let (mut games, mut wins) = (0, 0);
        call.track = days
            .iter()
            .filter(|d| d.champion == call.id && d.role == call.role)
            .filter_map(|d| {
                games += d.games;
                wins += d.wins;
                (games >= MIN_GAMES).then(|| Tracked {
                    day: d.day - first + 1,
                    games,
                    rate: f64::from(wins) / f64::from(games) * 100.0,
                })
            })
            .collect();
    }
}

/// What earlier calls teach: each call with an outcome, as its features and the points it moved.
pub fn samples(notes: &PatchNotes, calls: &[Call], importance: &Importance) -> Vec<Sample> {
    calls
        .iter()
        .filter_map(|call| {
            let changes = &notes.champions.iter().find(|c| c.id == call.id)?.changes;
            Some(Sample {
                features: features(changes, importance.get(&call.id)),
                moved: call.now?.rate - call.before.rate,
                margin: call.margin?,
            })
        })
        .collect()
}

/// How a patch's calls went, over the calls that had a direction and whose win rate then moved by
/// more than its margin: a smaller move would count as right or wrong by chance.
pub fn record(patch: &Patch, calls: &[Call]) -> Record {
    let judged: Vec<bool> = calls
        .iter()
        .filter_map(|call| {
            let moved = call.now?.rate - call.before.rate;
            if moved.abs() <= call.margin? {
                return None;
            }
            Some(match call.direction? {
                Direction::Up => moved > 0.0,
                Direction::Down => moved < 0.0,
            })
        })
        .collect();
    let count = |xs: &[bool]| u32::try_from(xs.len()).unwrap_or(u32::MAX);
    Record {
        patch: patch.clone(),
        calls: count(&judged),
        right: count(&judged.iter().copied().filter(|&r| r).collect::<Vec<_>>()),
    }
}

#[cfg(test)]
mod tests {
    use crit_types::{ChampionRoleStats, RankFilter};

    use super::*;
    use crate::patch_notes::ChampionNotes;

    fn change(what: &str, before: &str, after: &str, verdict: Verdict) -> Change {
        Change { what: what.into(), before: Some(before.into()), after: Some(after.into()), verdict }
    }

    fn patch(version: &str) -> Patch {
        Patch::from_ddragon_version(version).unwrap()
    }

    fn notes(champions: Vec<(u32, Vec<Change>)>) -> PatchNotes {
        PatchNotes {
            from: patch("16.22.1"),
            to: patch("16.23.1"),
            earlier: vec![],
            champions: champions
                .into_iter()
                .map(|(id, changes)| ChampionNotes {
                    id: ChampionId(id),
                    slug: format!("C{id}"),
                    name: format!("C{id}"),
                    new: false,
                    changes,
                })
                .collect(),
            items: vec![],
        }
    }

    fn snapshot(rows: &[(u32, Role, u32, u32)]) -> StatsSnapshot {
        StatsSnapshot {
            patch: patch("16.23.1"),
            rank: RankFilter::All,
            total_matches: 100_000,
            bans: vec![],
            rows: rows
                .iter()
                .map(|&(id, role, games, wins)| ChampionRoleStats {
                    champion: ChampionId(id),
                    role,
                    games,
                    wins,
                    damage: [0; 3],
                })
                .collect(),
            lengths: vec![],
        }
    }

    /// A 10% base stat change moves win rates 2 points, a 10% cooldown change 1 point; every
    /// other sample is off by `noise` points, one way then the other.
    fn learnable(count: i32, noise: f64) -> Vec<Sample> {
        (0..count)
            .map(|i| {
                let (base, cooldown) = (f64::from(i % 5 - 2) * 0.05, f64::from(i % 3 - 1) * 0.1);
                let off = if i % 2 == 0 { noise } else { -noise };
                Sample {
                    features: [base, cooldown, 0.0, 0.0, 0.0],
                    moved: 20.0 * base + 10.0 * cooldown + off,
                    margin: 1.0,
                }
            })
            .collect()
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-6
    }

    #[test]
    fn reads_each_kind_of_change_as_how_much_it_helps() {
        let found = features(
            &[
                change("Base armor", "30", "33", Verdict::Buff),
                change("Q cooldown", "10/9/8/7/6", "9/8.1/7.2/6.3/5.4", Verdict::Buff),
                change("W cost", "50", "60", Verdict::Nerf),
                change("E range", "600", "570", Verdict::Nerf),
                Change { what: "R text".into(), before: None, after: None, verdict: Verdict::Changed },
                change("Base mana", "0", "100", Verdict::Buff),
                change("Q damage", "40/80", "44/88", Verdict::Buff),
                change("Q damage per 100 ability power", "50", "45", Verdict::Nerf),
            ],
            None,
        );
        assert!(close(found[0], 0.1) && close(found[1], 0.1) && close(found[2], -0.2) && close(found[3], -0.05));
        assert!(close(found[4], 0.0), "10% more of its own damage, 10% less from ability power");
    }

    #[test]
    fn a_change_counts_by_how_much_its_ability_matters() {
        let changes = [
            change("Q damage", "100", "110", Verdict::Buff),
            change("W cooldown", "10", "9", Verdict::Buff),
            change("Base armor", "30", "33", Verdict::Buff),
        ];
        let found = features(&changes, Some(&[2.0, 0.25, 1.0, 1.0]));
        assert!(close(found[4], 0.2) && close(found[1], 0.025), "{found:?}");
        assert!(close(found[0], 0.1), "base stats are no ability's");

        // The same numbers call a larger move for the champion whose Q carries its damage.
        let notes = notes(vec![(1, changes[..1].to_vec()), (2, changes[..1].to_vec())]);
        let before = snapshot(&[(1, Role::Top, 1_000, 500), (2, Role::Top, 1_000, 500)]);
        let weights = [0.0, 0.0, 0.0, 0.0, 10.0];
        let importance = Importance::from([(ChampionId(2), [2.0, 1.0, 1.0, 1.0])]);
        let made = calls(&notes, &before, &snapshot(&[]), Some(&weights), &importance);
        assert_eq!(made.iter().map(|c| c.id.0).collect::<Vec<_>>(), [2, 1], "the larger call first");
        assert!(close(made[0].predicted.unwrap(), 2.0) && close(made[1].predicted.unwrap(), 1.0));
    }

    #[test]
    fn learns_the_size_of_a_call_from_how_earlier_changes_moved_win_rates() {
        // A 10% base stat change moved win rates 2 points, a 10% cooldown change 1 point.
        let samples = learnable(24, 0.0);
        let weights = fit(&samples).unwrap();
        assert!((weights[0] - 20.0).abs() < 0.1 && (weights[1] - 10.0).abs() < 0.1, "{weights:?}");
        assert!(weights[2].abs() < 1e-6 && weights[3].abs() < 1e-6, "kinds never seen stay at nothing");
        assert!((predict(&weights, &[0.1, -0.1, 0.0, 0.0, 0.0]) - 1.0).abs() < 0.05);
        assert_eq!(fit(&samples[..MIN_SAMPLES - 1]), None);
    }

    #[test]
    fn calls_each_changed_champion_and_sets_the_patchs_own_win_rate_beside_it() {
        let notes = notes(vec![
            (1, vec![change("Base armor", "30", "33", Verdict::Buff)]),
            (2, vec![change("Q cooldown", "10", "12", Verdict::Nerf)]),
            (3, vec![Change { what: "R text".into(), before: None, after: None, verdict: Verdict::Changed }]),
            (4, vec![change("Base armor", "30", "33", Verdict::Buff)]),
            (5, vec![change("Base armor", "30", "33", Verdict::Buff), change("Q cost", "40", "50", Verdict::Nerf)]),
        ]);
        let before = snapshot(&[
            (1, Role::Top, 1_000, 500),
            (1, Role::Jungle, 300, 180),
            (2, Role::Middle, 2_000, 1_040),
            (3, Role::Middle, 2_000, 1_000),
            (4, Role::Top, 150, 75),
            (5, Role::Top, 1_000, 500),
        ]);
        let now = snapshot(&[(1, Role::Top, 400, 208), (1, Role::Jungle, 900, 400), (2, Role::Middle, 100, 40)]);

        let plain = calls(&notes, &before, &now, None, &Importance::new());
        assert_eq!(plain.iter().map(|c| c.id.0).collect::<Vec<_>>(), [1, 2, 5], "numbers, and games before");
        assert_eq!(plain[0].role, Role::Top);
        assert_eq!(
            (plain[0].before, plain[0].now),
            (Rate { games: 1_000, rate: 50.0 }, Some(Rate { games: 400, rate: 52.0 }))
        );
        assert_eq!(
            plain.iter().map(|c| (c.direction, c.predicted)).collect::<Vec<_>>(),
            [(Some(Direction::Up), None), (Some(Direction::Down), None), (None, None)]
        );
        assert_eq!(plain[1].now, None, "too few games on the patch yet");

        let sized = calls(&notes, &before, &now, Some(&[20.0, 10.0, 5.0, 0.0, 0.0]), &Importance::new());
        assert_eq!(sized.iter().map(|c| c.id.0).collect::<Vec<_>>(), [1, 2, 5], "the largest call first");
        assert!(close(sized[0].predicted.unwrap(), 2.0) && close(sized[1].predicted.unwrap(), -2.0));
        assert!(close(sized[2].predicted.unwrap(), 0.75));
        assert_eq!(sized[1].direction, Some(Direction::Down));
    }

    #[test]
    fn keeps_score_of_the_calls_that_had_a_direction_and_then_the_games() {
        let notes = notes(vec![
            (1, vec![change("Base armor", "30", "33", Verdict::Buff)]),
            (2, vec![change("Q cooldown", "10", "12", Verdict::Nerf)]),
            (3, vec![change("Base armor", "30", "33", Verdict::Buff)]),
        ]);
        let before = snapshot(&[(1, Role::Top, 1_000, 500), (2, Role::Middle, 1_000, 500), (3, Role::Top, 1_000, 500)]);
        let now = snapshot(&[(1, Role::Top, 1_000, 520), (2, Role::Middle, 1_000, 510), (3, Role::Top, 100, 60)]);
        let made = calls(&notes, &before, &now, None, &Importance::new());
        // 1,000 games on each side leave about 2.2 points to chance: neither move says anything.
        assert!((made[0].margin.unwrap() - 2.235).abs() < 0.01, "{:?}", made[0].margin);
        assert_eq!(record(&patch("16.23.1"), &made), Record { patch: patch("16.23.1"), calls: 0, right: 0 });
        let learned = samples(&notes, &made, &Importance::new());
        assert_eq!(learned.len(), 2);
        assert!(close(learned[0].features[0], 0.1) && close(learned[0].moved, 2.0));
        assert!(close(learned[1].features[1], -0.2) && close(learned[1].moved, 1.0));

        // With the games to tell, the buff that went up is right and the nerf that went up is wrong.
        let before =
            snapshot(&[(1, Role::Top, 40_000, 20_000), (2, Role::Middle, 40_000, 20_000), (3, Role::Top, 1_000, 500)]);
        let now =
            snapshot(&[(1, Role::Top, 40_000, 20_800), (2, Role::Middle, 40_000, 20_400), (3, Role::Top, 100, 60)]);
        let made = calls(&notes, &before, &now, None, &Importance::new());
        assert_eq!(record(&patch("16.23.1"), &made), Record { patch: patch("16.23.1"), calls: 2, right: 1 });
    }

    #[test]
    fn a_move_no_larger_than_the_patchs_own_drift_is_not_judged() {
        let notes = notes(vec![(1, vec![change("Base armor", "30", "33", Verdict::Buff)])]);
        let row = |id: u32, wins: u32| (id, Role::Top, 100_000, wins);
        // Twelve untouched champions each moved a point, one way or the other.
        let untouched =
            |by: i32| (2..14).map(move |id| row(id, (50_000 + if id % 2 == 0 { by } else { -by }).cast_unsigned()));
        let before: Vec<_> = std::iter::once(row(1, 50_000)).chain(untouched(0)).collect();
        let now: Vec<_> = std::iter::once(row(1, 50_800)).chain(untouched(1_000)).collect();
        let made = calls(&notes, &snapshot(&before), &snapshot(&now), None, &Importance::new());
        assert!((made[0].margin.unwrap() - 1.0).abs() < 0.05, "{:?}", made[0].margin);
        assert_eq!(record(&patch("16.23.1"), &made).calls, 0, "0.8 points up, inside a point of drift");

        // The same move with the others standing still is far outside what the games leave to chance.
        let now: Vec<_> = std::iter::once(row(1, 50_800)).chain(untouched(0)).collect();
        let made = calls(&notes, &snapshot(&before), &snapshot(&now), None, &Importance::new());
        assert_eq!(record(&patch("16.23.1"), &made), Record { patch: patch("16.23.1"), calls: 1, right: 1 });
    }

    #[test]
    fn sizes_are_kept_only_when_they_beat_calling_no_change_on_patches_held_out() {
        let patches = |noise: f64| vec![learnable(24, noise), learnable(24, noise), learnable(24, noise)];
        let miss = held_out(&patches(0.2)).unwrap();
        assert!((miss - 0.2).abs() < 0.05, "off by about the noise: {miss}");
        assert_eq!(held_out(&patches(0.2)[..1]), None, "nothing to hold out");

        // Moves that have nothing to do with the changes, different on every patch: the sizes teach nothing.
        let unrelated = |every: usize| -> Vec<Sample> {
            learnable(24, 0.0)
                .into_iter()
                .enumerate()
                .map(|(i, s)| Sample { moved: if (i / every).is_multiple_of(2) { 1.5 } else { -1.5 }, ..s })
                .collect()
        };
        assert_eq!(held_out(&[unrelated(1), unrelated(2), unrelated(3)]), None);
    }

    #[test]
    fn a_move_known_less_exactly_teaches_less() {
        // Half the samples say a 10% base stat change moves 2 points, half say 4; the second half
        // comes from few games.
        let samples: Vec<Sample> = (0..40)
            .map(|i| {
                let base = f64::from(i % 5 - 2) * 0.05;
                let (per, margin) = if i < 20 { (20.0, 0.5) } else { (40.0, 5.0) };
                Sample { features: [base, 0.0, 0.0, 0.0, 0.0], moved: per * base, margin }
            })
            .collect();
        let weights = fit(&samples).unwrap();
        assert!((weights[0] - 20.0).abs() < 0.5, "{weights:?}");
    }

    #[test]
    fn a_call_is_followed_day_by_day_once_the_patch_has_the_games() {
        let before = snapshot(&[(1, Role::Middle, 1_000, 500)]);
        let now = snapshot(&[(1, Role::Middle, 450, 234)]);
        let mut found = calls(
            &notes(vec![(1, vec![change("Q cooldown", "10", "8", Verdict::Buff)])]),
            &before,
            &now,
            None,
            &Importance::new(),
        );
        let day =
            |day: u32, role: Role, games: u32, wins: u32| DayStats { champion: ChampionId(1), role, day, games, wins };
        let days = [
            // Another champion's games open the patch a day earlier.
            DayStats { champion: ChampionId(2), role: Role::Top, day: 20_800, games: 40, wins: 20 },
            day(20_801, Role::Middle, 150, 90),
            day(20_801, Role::Top, 500, 100),
            day(20_802, Role::Middle, 100, 45),
            day(20_804, Role::Middle, 200, 99),
        ];
        follow(&mut found, &days);
        assert_eq!(
            found[0].track,
            [Tracked { day: 3, games: 250, rate: 54.0 }, Tracked { day: 5, games: 450, rate: 52.0 }],
            "nothing on the day it had 150 games; other roles are not counted"
        );
        follow(&mut found, &[]);
        assert_eq!(found[0].track.len(), 2, "no days, nothing changed");
    }
}

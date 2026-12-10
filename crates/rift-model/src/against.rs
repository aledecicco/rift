//! One fighter against a team: how much of their damage gets through the other side's armor and
//! magic resist, and what one more item changes about it.

use crate::stats::Stats;

/// The share of damage that gets through `resist`, after penetration in the game's order: the
/// percent first, then the flat part, which never takes a resist below zero. 100 armor lets half
/// through.
#[must_use]
pub fn through(resist: f64, percent_pen: f64, flat_pen: f64) -> f64 {
    let left = if resist > 0.0 { (resist * (1.0 - percent_pen) - flat_pen).max(0.0) } else { resist };
    if left >= 0.0 { 100.0 / (100.0 + left) } else { 2.0 - 100.0 / (100.0 - left) }
}

/// Where a fighter stands against a team now.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Standing {
    /// The fighter's attack damage as it lands after each enemy's armor, averaged over the team.
    pub physical_dealt: f64,
    /// The fighter's ability power as it lands after each enemy's magic resist, averaged.
    pub magic_dealt: f64,
    /// The team's attack damage as it lands on the fighter, summed over the team.
    pub physical_taken: f64,
    /// The team's ability power as it lands on the fighter, summed.
    pub magic_taken: f64,
    pub health: f64,
}

/// `me` against `enemies`. With no enemy, damage dealt lands in full.
#[must_use]
pub fn standing(me: &Stats, enemies: &[Stats]) -> Standing {
    #[expect(clippy::cast_precision_loss, reason = "a team of five")]
    let mean = |through_one: &dyn Fn(&Stats) -> f64| {
        if enemies.is_empty() { 1.0 } else { enemies.iter().map(through_one).sum::<f64>() / enemies.len() as f64 }
    };
    Standing {
        physical_dealt: me.attack_damage * mean(&|e| through(e.armor, me.armor_pen, me.lethality)),
        magic_dealt: me.ability_power * mean(&|e| through(e.magic_resist, me.magic_pen, me.magic_pen_flat)),
        physical_taken: enemies.iter().map(|e| e.attack_damage * through(me.armor, e.armor_pen, e.lethality)).sum(),
        magic_taken: enemies
            .iter()
            .map(|e| e.ability_power * through(me.magic_resist, e.magic_pen, e.magic_pen_flat))
            .sum(),
        health: me.health,
    }
}

/// A number before and after one more item.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Change {
    pub before: f64,
    pub after: f64,
}

/// What one more item changes for a fighter against a team; `None` where it changes nothing.
#[derive(Debug, Clone, Copy, Default, PartialEq, serde::Serialize)]
pub struct Effect {
    pub physical_dealt: Option<Change>,
    pub magic_dealt: Option<Change>,
    pub physical_taken: Option<Change>,
    pub magic_taken: Option<Change>,
    pub health: Option<Change>,
}

impl Effect {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// What adding `item` to `me` changes against `enemies`.
#[must_use]
pub fn effect(me: &Stats, item: &Stats, enemies: &[Stats]) -> Effect {
    let (before, after) = (standing(me, enemies), standing(&(*me + *item), enemies));
    let change = |before: f64, after: f64| ((after - before).abs() > 1e-9).then_some(Change { before, after });
    Effect {
        physical_dealt: change(before.physical_dealt, after.physical_dealt),
        magic_dealt: change(before.magic_dealt, after.magic_dealt),
        physical_taken: change(before.physical_taken, after.physical_taken),
        magic_taken: change(before.magic_taken, after.magic_taken),
        health: change(before.health, after.health),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-9
    }

    #[test]
    fn resists_let_through_what_the_game_lets_through() {
        assert!(close(through(100.0, 0.0, 0.0), 0.5));
        assert!(close(through(0.0, 0.0, 0.0), 1.0));
        assert!(close(through(200.0, 0.0, 0.0), 1.0 / 3.0));
        // 100 armor, 35% ignored, then 18 lethality: 47 armor left.
        assert!(close(through(100.0, 0.35, 18.0), 100.0 / 147.0));
        assert!(close(through(10.0, 0.0, 18.0), 1.0), "flat penetration stops at zero");
        assert!(close(through(-20.0, 0.4, 18.0), 2.0 - 100.0 / 120.0), "a resist below zero is left alone");
    }

    #[test]
    fn penetration_is_worth_more_the_more_armor_the_team_has() {
        let me = Stats { attack_damage: 200.0, ..Stats::default() };
        let grudge = Stats { attack_damage: 45.0, armor_pen: 0.35, ..Stats::default() };
        let squishy = [Stats { armor: 40.0, ..Stats::default() }; 5];
        let tanky = [Stats { armor: 200.0, ..Stats::default() }; 5];
        let gain = |enemies: &[Stats]| {
            let c = effect(&me, &grudge, enemies).physical_dealt.unwrap();
            c.after / c.before
        };
        // 245 × 100/126 over 200 × 100/140, and 245 × 100/230 over 200 × 100/300.
        assert!(close(gain(&squishy), 245.0 / 126.0 / (200.0 / 140.0)));
        assert!(close(gain(&tanky), 245.0 / 230.0 / (200.0 / 300.0)));
        assert!(gain(&tanky) > gain(&squishy));
    }

    #[test]
    fn armor_takes_off_their_attack_damage_and_leaves_their_ability_power() {
        let me = Stats { health: 2_000.0, armor: 60.0, magic_resist: 40.0, ..Stats::default() };
        let plate = Stats { health: 350.0, armor: 55.0, ..Stats::default() };
        let enemies = [
            Stats { attack_damage: 250.0, lethality: 15.0, ..Stats::default() },
            Stats { ability_power: 300.0, magic_pen: 0.4, ..Stats::default() },
        ];
        let found = effect(&me, &plate, &enemies);
        let taken = found.physical_taken.unwrap();
        assert!(close(taken.before, 250.0 * 100.0 / 145.0) && close(taken.after, 250.0 * 100.0 / 200.0));
        assert_eq!(found.health, Some(Change { before: 2_000.0, after: 2_350.0 }));
        assert_eq!((found.magic_taken, found.physical_dealt, found.magic_dealt), (None, None, None));
        assert!(!found.is_empty() && effect(&me, &Stats::default(), &enemies).is_empty());
    }

    #[test]
    fn a_fighter_with_no_enemy_lands_in_full() {
        let me = Stats { attack_damage: 100.0, ability_power: 50.0, health: 1_000.0, ..Stats::default() };
        let alone = standing(&me, &[]);
        assert_eq!((alone.physical_dealt, alone.magic_dealt, alone.physical_taken), (100.0, 50.0, 0.0));
    }
}

//! One fighter against a team: how much of their damage gets through the other side's armor and
//! magic resist, and what one more item changes about it.

use crate::kit::{Caster, Kind, Kit};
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

/// How much an attack that strikes critically deals, against one that does not: the game's 175%.
const CRIT: f64 = 1.75;
/// The most attacks a second the game allows.
const ATTACK_SPEED_CAP: f64 = 2.5;

/// The player as a caster: their champion's abilities, and what the abilities scale with.
#[derive(Debug, Clone, Copy)]
pub struct Casting<'a> {
    pub kit: &'a Kit,
    /// The champion's own stats at its level.
    pub base: Stats,
    pub level: u8,
    /// Ranks of Q, W, E and R.
    pub ranks: [u8; 4],
    /// The champion's attacks a second at level 1.
    pub attack_speed: f64,
}

/// The damage a fighter puts out against a team, after its resists.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Output {
    /// Each ranked ability once and one attack.
    pub combo: f64,
    /// A second, with every ability cast as its cooldown comes up and attacks in between. An
    /// ability with a cooldown under a second is left out.
    pub per_second: f64,
}

/// What `me` puts out against `enemies`, averaged over them. An ability counts for the damage
/// its tooltip states for one cast; an attack for attack damage, with critical strikes at their chance.
#[must_use]
pub fn output(me: &Stats, casting: &Casting, enemies: &[Stats]) -> Output {
    #[expect(clippy::cast_precision_loss, reason = "a team of five")]
    let mean = |through_one: &dyn Fn(&Stats) -> f64| {
        if enemies.is_empty() { 1.0 } else { enemies.iter().map(through_one).sum::<f64>() / enemies.len() as f64 }
    };
    let physical = mean(&|e| through(e.armor, me.armor_pen, me.lethality));
    let magic = mean(&|e| through(e.magic_resist, me.magic_pen, me.magic_pen_flat));
    let attack = me.attack_damage * (1.0 + me.crit_chance * (CRIT + me.crit_damage - 1.0)) * physical;
    let attacks = (casting.attack_speed * (1.0 + me.attack_speed)).min(ATTACK_SPEED_CAP);
    let mut out = Output { combo: attack, per_second: attack * attacks };
    for (ability, &rank) in casting.kit.abilities.iter().zip(&casting.ranks) {
        let caster = Caster { rank, level: casting.level, base: &casting.base, total: me };
        let lands: f64 = ability
            .hits(&caster)
            .into_iter()
            .map(|(kind, damage)| {
                damage
                    * match kind {
                        Kind::Physical => physical,
                        Kind::Magic => magic,
                        Kind::True => 1.0,
                    }
            })
            .sum();
        if lands <= 0.0 {
            continue;
        }
        out.combo += lands;
        // A cooldown under a second belongs to a toggle, a charge or a wait between targets, not
        // to how often the ability is cast: such an ability counts once, and not by the second.
        let cooldown = ability.cooldown(rank);
        if cooldown >= 1.0 {
            // Ability haste of 100 halves a cooldown.
            out.per_second += lands * (100.0 + me.ability_haste) / (100.0 * cooldown);
        }
    }
    out
}

/// What a champion's ultimate adds the level it comes: one of each ability and an attack at
/// level 5 and at level 6, before items and resists. The five points before it go three into
/// the basic ability that makes the most of them and one into each other. `None` when the
/// ultimate deals no damage the model can work out.
#[must_use]
pub fn level_six(kit: &Kit, own: &crate::stats::Base) -> Option<Change> {
    kit.abilities[3].hit.as_ref()?;
    let combo = |level: u8, ranks: [u8; 4]| {
        let stats = own.at(level);
        let casting = Casting { kit, base: stats, level, ranks, attack_speed: own.attack_speed };
        output(&stats, &casting, &[]).combo
    };
    let ranks = [[3, 1, 1], [1, 3, 1], [1, 1, 3]]
        .map(|[q, w, e]| [q, w, e, 0])
        .into_iter()
        .max_by(|a, b| combo(5, *a).total_cmp(&combo(5, *b)))?;
    let [q, w, e, _] = ranks;
    Some(Change { before: combo(5, ranks), after: combo(6, [q, w, e, 1]) })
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
    /// Each ranked ability once and one attack, as they land; `None` too without the champion's
    /// abilities.
    pub combo: Option<Change>,
    /// Damage a second, as it lands.
    pub per_second: Option<Change>,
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

/// What adding `item` to `me` changes against `enemies`; with `casting`, also what it changes
/// about the damage of the champion's abilities and attacks.
#[must_use]
pub fn effect(me: &Stats, item: &Stats, enemies: &[Stats], casting: Option<&Casting>) -> Effect {
    let with = *me + *item;
    let (before, after) = (standing(me, enemies), standing(&with, enemies));
    let change = |before: f64, after: f64| ((after - before).abs() > 1e-9).then_some(Change { before, after });
    let put_out = casting.map(|casting| (output(me, casting, enemies), output(&with, casting, enemies)));
    Effect {
        combo: put_out.and_then(|(before, after)| change(before.combo, after.combo)),
        per_second: put_out.and_then(|(before, after)| change(before.per_second, after.per_second)),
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
            let c = effect(&me, &grudge, enemies, None).physical_dealt.unwrap();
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
        let found = effect(&me, &plate, &enemies, None);
        let taken = found.physical_taken.unwrap();
        assert!(close(taken.before, 250.0 * 100.0 / 145.0) && close(taken.after, 250.0 * 100.0 / 200.0));
        assert_eq!(found.health, Some(Change { before: 2_000.0, after: 2_350.0 }));
        assert_eq!((found.magic_taken, found.physical_dealt, found.magic_dealt), (None, None, None));
        assert!(!found.is_empty() && effect(&me, &Stats::default(), &enemies, None).is_empty());
    }

    #[test]
    fn a_fighter_with_no_enemy_lands_in_full() {
        let me = Stats { attack_damage: 100.0, ability_power: 50.0, health: 1_000.0, ..Stats::default() };
        let alone = standing(&me, &[]);
        assert_eq!((alone.physical_dealt, alone.magic_dealt, alone.physical_taken), (100.0, 50.0, 0.0));
    }

    #[test]
    fn an_item_is_worth_what_it_adds_to_the_abilities_and_attacks() {
        let kit = crate::kit::tests::kit("Ahri");
        let casting =
            Casting { kit: &kit, base: Stats::default(), level: 11, ranks: [5, 3, 1, 1], attack_speed: 0.668 };
        let me = Stats { attack_damage: 80.0, ability_power: 100.0, ..Stats::default() };
        let enemies = [Stats { magic_resist: 100.0, armor: 100.0, ..Stats::default() }];
        let before = output(&me, &casting, &enemies);
        // Each ability's stated hits, by hand from the kit: half gets through 100 of a resist,
        // and true damage, the orb's way back, lands whole.
        let cast = |slot: usize, rank: u8| {
            let caster = Caster { rank, level: 11, base: &casting.base, total: &me };
            let landed = |&(kind, damage): &(Kind, f64)| if kind == Kind::True { damage } else { damage / 2.0 };
            kit.abilities[slot].hits(&caster).iter().map(landed).sum::<f64>()
        };
        let abilities = cast(0, 5) + cast(1, 3) + cast(2, 1) + cast(3, 1);
        assert!(close(before.combo, abilities + 40.0), "{before:?}");
        let attacks = 80.0 * 0.668 / 2.0;
        let per_second = cast(0, 5) / 7.0 + cast(1, 3) / 7.0 + cast(2, 1) / 12.0 + cast(3, 1) / 140.0 + attacks;
        assert!(close(before.per_second, per_second), "{before:?}");

        // Void Staff: 95 ability power and 40% of magic resist ignored. Abilities gain, attacks do not.
        let staff = Stats { ability_power: 95.0, magic_pen: 0.4, ..Stats::default() };
        let found = effect(&me, &staff, &enemies, Some(&casting));
        let combo = found.combo.unwrap();
        assert!(close(combo.before, before.combo) && combo.after > combo.before * 1.4, "{combo:?}");
        // Haste brings the abilities back sooner and leaves one cast of each as it was.
        let haste = effect(&me, &Stats { ability_haste: 100.0, ..Stats::default() }, &enemies, Some(&casting));
        assert_eq!(haste.combo, None);
        let faster = haste.per_second.unwrap();
        assert!(close(faster.after - faster.before, per_second - attacks), "{faster:?}");
        assert_eq!(effect(&me, &staff, &enemies, None).combo, None, "no abilities known, nothing claimed");
    }

    #[test]
    fn critical_strikes_and_attack_speed_count_in_attacks() {
        let kit = Kit::default();
        let casting = Casting { kit: &kit, base: Stats::default(), level: 1, ranks: [0; 4], attack_speed: 0.625 };
        let me = Stats { attack_damage: 100.0, crit_chance: 0.5, attack_speed: 1.0, ..Stats::default() };
        let out = output(&me, &casting, &[]);
        assert!(close(out.combo, 137.5), "half the attacks deal 175%");
        assert!(close(out.per_second, 137.5 * 1.25));
        let edge = Stats { crit_damage: 0.3, attack_speed: 9.0, ..Stats::default() };
        let capped = output(&(me + edge), &casting, &[]);
        assert!(close(capped.per_second, 100.0 * (1.0 + 0.5 * 1.05) * 2.5), "{capped:?}");
    }

    #[test]
    fn an_ultimate_adds_its_damage_at_level_six() {
        use crate::stats::Base;
        let own = Base { attack_damage: 60.0, attack_damage_per_level: 3.0, attack_speed: 0.65, ..Base::default() };
        let zed = crate::kit::tests::kit("Zed");
        let spike = level_six(&zed, &own).unwrap();
        let at_six = own.at(6);
        let ult = zed.abilities[3].damage(&Caster { rank: 1, level: 6, base: &at_six, total: &at_six }).unwrap().1;
        // The same ranks a level later: a little more attack damage, and the ultimate.
        assert!(ult > 0.0 && spike.after - spike.before > ult, "{spike:?} {ult}");
        assert!(spike.after - spike.before < ult + 20.0, "{spike:?} {ult}");
        // A kit whose ultimate has no damage worked out claims nothing.
        let mut blunt = zed.clone();
        blunt.abilities[3].hit = None;
        assert_eq!(level_six(&blunt, &own), None);
    }
}

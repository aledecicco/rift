//! A champion's abilities as numbers: the damage each one's tooltip states first, worked out
//! from the formula in the game's own files, and its cooldown at each rank.
//!
//! Two of Riot's files are joined. The game's character file (as `CommunityDragon` unpacks it)
//! holds each ability's formulas and per-rank values but not what kind of damage they are; Data
//! Dragon's tooltip names the formula inside a `<magicDamage>` tag. A formula the model cannot
//! work out in full (it scales with the target, with stacks, or with a stat not kept here) is left
//! out whole: no number is better than a wrong one.

use std::collections::HashMap;

use serde_json::Value;

use crate::stats::Stats;

/// What a hit is reduced by.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Physical,
    Magic,
    /// Reduced by nothing.
    True,
}

const KINDS: [(&str, Kind); 3] =
    [("<physicalDamage>", Kind::Physical), ("<magicDamage>", Kind::Magic), ("<trueDamage>", Kind::True)];

/// A stat of the caster a formula scales with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scaling {
    AbilityPower,
    Armor,
    AttackDamage,
    MagicResist,
    Health,
}

impl Scaling {
    /// The game files' number for the stat; `None` for one the model does not keep.
    fn of(number: u64) -> Option<Self> {
        Some(match number {
            0 => Self::AbilityPower,
            1 => Self::Armor,
            2 => Self::AttackDamage,
            6 => Self::MagicResist,
            12 => Self::Health,
            _ => return None,
        })
    }

    fn read(self, stats: &Stats) -> f64 {
        match self {
            Self::AbilityPower => stats.ability_power,
            Self::Armor => stats.armor,
            Self::AttackDamage => stats.attack_damage,
            Self::MagicResist => stats.magic_resist,
            Self::Health => stats.health,
        }
    }
}

/// Which part of a stat a formula takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Share {
    Total,
    /// The champion's own at its level.
    Base,
    /// What items add.
    Bonus,
}

/// One piece of a formula.
#[derive(Debug, Clone, PartialEq)]
pub enum Part {
    Number(f64),
    /// A value by the ability's rank, rank 1 first.
    Ranked(Vec<f64>),
    Stat {
        stat: Scaling,
        share: Share,
        by: Box<Part>,
    },
    Sum(Vec<Part>),
    Product(Vec<Part>),
    /// From one value at level 1 to another at level 18, in even steps.
    ByLevel {
        from: f64,
        to: f64,
    },
}

/// Who casts: the ability's rank, and the champion's level and stats.
#[derive(Debug, Clone, Copy)]
pub struct Caster<'a> {
    pub rank: u8,
    pub level: u8,
    /// The champion's own stats at its level.
    pub base: &'a Stats,
    /// With items.
    pub total: &'a Stats,
}

impl Part {
    #[must_use]
    pub fn value(&self, caster: &Caster) -> f64 {
        match self {
            Self::Number(n) => *n,
            Self::Ranked(values) => at_rank(values, caster.rank),
            Self::Stat { stat, share, by } => {
                let (base, total) = (stat.read(caster.base), stat.read(caster.total));
                let amount = match share {
                    Share::Total => total,
                    Share::Base => base,
                    Share::Bonus => total - base,
                };
                amount * by.value(caster)
            }
            Self::Sum(parts) => parts.iter().map(|p| p.value(caster)).sum(),
            Self::Product(parts) => parts.iter().map(|p| p.value(caster)).product(),
            Self::ByLevel { from, to } => from + (to - from) * f64::from(caster.level.clamp(1, 18) - 1) / 17.0,
        }
    }
}

/// The value at `rank`, the last one for a rank past the list, nothing at rank 0.
fn at_rank(values: &[f64], rank: u8) -> f64 {
    match rank {
        0 => 0.0,
        rank => values.get(usize::from(rank) - 1).or(values.last()).copied().unwrap_or(0.0),
    }
}

/// One ability: the damage its tooltip states first, and its cooldown.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Ability {
    /// `None` when the ability deals no damage the model can work out.
    pub hit: Option<(Kind, Part)>,
    /// Seconds by rank, rank 1 first.
    pub cooldown: Vec<f64>,
}

impl Ability {
    /// The ability's damage before resists; 0 with no rank in it.
    #[must_use]
    pub fn damage(&self, caster: &Caster) -> Option<(Kind, f64)> {
        let (kind, part) = self.hit.as_ref()?;
        (caster.rank > 0).then(|| (*kind, part.value(caster).max(0.0)))
    }

    /// The ability's damage before resists at each of its `ranks`, rank 1 first.
    #[must_use]
    pub fn by_rank(&self, ranks: u8, level: u8, base: &Stats, total: &Stats) -> Option<Vec<f64>> {
        (1..=ranks).map(|rank| self.damage(&Caster { rank, level, base, total }).map(|(_, damage)| damage)).collect()
    }

    #[must_use]
    pub fn cooldown(&self, rank: u8) -> f64 {
        at_rank(&self.cooldown, rank)
    }
}

/// A champion's Q, W, E and R.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Kit {
    pub abilities: [Ability; 4],
}

impl Kit {
    /// Reads the kit from the game's character file and the four abilities' Data Dragon tooltips.
    /// `None` when the file does not name four abilities.
    #[must_use]
    pub fn read(file: &Value, tooltips: &[String]) -> Option<Self> {
        let entries = file.as_object()?;
        let record = entries.values().find(|v| v["__type"] == "CharacterRecord")?;
        let names = record["spellNames"].as_array()?;
        let mut abilities: [Ability; 4] = Default::default();
        for (slot, ability) in abilities.iter_mut().enumerate() {
            let name = format!("/spells/{}", names.get(slot)?.as_str()?.to_lowercase());
            let Some(spell) = entries.iter().find(|(path, _)| path.to_lowercase().ends_with(&name)) else { continue };
            let spell = Spell::new(&spell.1["mSpell"]);
            ability.cooldown.clone_from(&spell.cooldown);
            ability.hit = tooltips.get(slot).and_then(|tooltip| spell.first_hit(tooltip));
        }
        Some(Self { abilities })
    }
}

/// One ability's entry in the character file.
struct Spell<'a> {
    cooldown: Vec<f64>,
    /// Per-rank values by lower-case name.
    values: HashMap<String, Vec<f64>>,
    /// Formulas by lower-case name.
    formulas: HashMap<String, &'a Value>,
}

/// Lists in the file lead with a value for rank 0.
fn ranked(list: &Value) -> Vec<f64> {
    list.as_array().map_or_default(|l| l.iter().skip(1).filter_map(Value::as_f64).collect())
}

impl<'a> Spell<'a> {
    fn new(spell: &'a Value) -> Self {
        let values = spell["DataValues"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| Some((v["name"].as_str()?.to_lowercase(), ranked(&v["values"]))))
            .collect();
        let formulas = spell["mSpellCalculations"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(name, formula)| (name.to_lowercase(), formula))
            .collect();
        Self { cooldown: ranked(&spell["cooldownTime"]), values, formulas }
    }

    /// The first damage the tooltip states that the model can work out: a `{{ name }}` inside a
    /// damage tag, naming a formula or a per-rank value.
    fn first_hit(&self, tooltip: &str) -> Option<(Kind, Part)> {
        let mut found: Vec<(usize, Kind, &str)> = Vec::new();
        for (tag, kind) in KINDS {
            let close = tag.replacen('<', "</", 1);
            for (at, _) in tooltip.match_indices(tag) {
                let inside = &tooltip[at + tag.len()..];
                found.push((at, kind, inside.split_once(&close).map_or(inside, |(inside, _)| inside)));
            }
        }
        found.sort_by_key(|&(at, ..)| at);
        found.into_iter().find_map(|(_, kind, inside)| {
            let (name, after) = inside.split_once("{{")?.1.split_once("}}")?;
            // The tags also colour stats the ability grants ("65 Attack Damage") and shares of
            // the target's health ("12% max Health magic damage"): neither is a hit's damage.
            if after.starts_with('%') || !inside.contains("damage") {
                return None;
            }
            Some((kind, self.named(&name.trim().to_lowercase(), 0)?))
        })
    }

    /// The formula or per-rank value called `name`.
    fn named(&self, name: &str, depth: u8) -> Option<Part> {
        match self.formulas.get(name) {
            Some(formula) => self.formula(formula, depth),
            None => self.values.get(name).cloned().map(Part::Ranked),
        }
    }

    fn formula(&self, formula: &Value, depth: u8) -> Option<Part> {
        // A formula shown as a percent is a share of something the file does not name.
        if depth > 4 || formula["mDisplayAsPercent"] == true {
            return None;
        }
        let inner = match formula["__type"].as_str()? {
            "GameCalculation" => Part::Sum(self.parts(&formula["mFormulaParts"])?),
            "GameCalculationModified" => {
                self.named(&formula["mModifiedGameCalculation"].as_str()?.to_lowercase(), depth + 1)?
            }
            _ => return None,
        };
        Some(match formula.get("mMultiplier") {
            Some(multiplier) => Part::Product(vec![inner, self.part(multiplier)?]),
            None => inner,
        })
    }

    fn parts(&self, list: &Value) -> Option<Vec<Part>> {
        list.as_array()?.iter().map(|part| self.part(part)).collect()
    }

    fn part(&self, part: &Value) -> Option<Part> {
        let stat = |by: Part| {
            let share = match part["mStatFormula"].as_u64().unwrap_or(0) {
                0 => Share::Total,
                1 => Share::Base,
                2 => Share::Bonus,
                _ => return None,
            };
            Some(Part::Stat { stat: Scaling::of(part["mStat"].as_u64().unwrap_or(0))?, share, by: Box::new(by) })
        };
        match part["__type"].as_str()? {
            "NumberCalculationPart" => part["mNumber"].as_f64().map(Part::Number),
            "NamedDataValueCalculationPart" => {
                self.values.get(&part["mDataValue"].as_str()?.to_lowercase()).cloned().map(Part::Ranked)
            }
            "StatByCoefficientCalculationPart" => stat(Part::Number(part["mCoefficient"].as_f64()?)),
            "StatByNamedDataValueCalculationPart" => {
                stat(Part::Ranked(self.values.get(&part["mDataValue"].as_str()?.to_lowercase())?.clone()))
            }
            "StatBySubPartCalculationPart" => stat(self.part(&part["mSubpart"])?),
            "SumOfSubPartsCalculationPart" => self.parts(&part["mSubparts"]).map(Part::Sum),
            "ProductOfSubPartsCalculationPart" => {
                Some(Part::Product(vec![self.part(&part["mPart1"])?, self.part(&part["mPart2"])?]))
            }
            "ByCharLevelInterpolationCalculationPart" => {
                Some(Part::ByLevel { from: part["mStartValue"].as_f64()?, to: part["mEndValue"].as_f64()? })
            }
            _ => None,
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A champion's kit from the game's files for patch 16.24, cut down to what the model reads.
    pub fn kit(champion: &str) -> Kit {
        let file = match champion {
            "Ahri" => include_str!("../fixtures/ahri-kit.json"),
            "Zed" => include_str!("../fixtures/zed-kit.json"),
            "Garen" => include_str!("../fixtures/garen-kit.json"),
            _ => panic!("no fixture for {champion}"),
        };
        let tooltips: HashMap<String, Vec<String>> =
            serde_json::from_str(include_str!("../fixtures/tooltips.json")).unwrap();
        Kit::read(&serde_json::from_str(file).unwrap(), &tooltips[champion]).unwrap()
    }

    fn damage(kit: &Kit, slot: usize, rank: u8, base: &Stats, total: &Stats) -> Option<(Kind, f64)> {
        kit.abilities[slot].damage(&Caster { rank, level: 11, base, total })
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-3
    }

    #[test]
    fn an_ability_deals_what_its_tooltip_states() {
        let ahri = kit("Ahri");
        let (base, total) = (Stats::default(), Stats { ability_power: 200.0, ..Stats::default() });
        // Orb of Deception: 35/60/85/110/135 + 50% AP, magic on the way out.
        let (kind, q) = damage(&ahri, 0, 5, &base, &total).unwrap();
        assert_eq!(kind, Kind::Magic);
        assert!(close(q, 135.0 + 100.0), "{q}");
        let (_, q1) = damage(&ahri, 0, 1, &base, &total).unwrap();
        assert!(close(q1, 35.0 + 100.0), "{q1}");
        assert_eq!(damage(&ahri, 0, 0, &base, &total), None, "no rank, no damage");
        assert_eq!(ahri.abilities[3].cooldown(1), 140.0);
        assert_eq!(ahri.abilities[1].cooldown(5), 5.0);
    }

    #[test]
    fn bonus_attack_damage_is_what_items_add() {
        let zed = kit("Zed");
        let base = Stats { attack_damage: 100.0, ..Stats::default() };
        let total = Stats { attack_damage: 250.0, ..Stats::default() };
        let (kind, q) = damage(&zed, 0, 5, &base, &total).unwrap();
        assert_eq!(kind, Kind::Physical);
        let Some((_, Part::Sum(parts))) = &zed.abilities[0].hit else { panic!("{:?}", zed.abilities[0].hit) };
        let Part::Ranked(ranks) = &parts[0] else { panic!() };
        let Part::Stat { share: Share::Bonus, by, .. } = &parts[1] else { panic!() };
        let ratio = by.value(&Caster { rank: 5, level: 11, base: &base, total: &total });
        assert!(close(q, ranks[4] + 150.0 * ratio), "{q}");
        // Garen's Q scales with all of his attack damage.
        let garen = kit("Garen");
        let (_, strike) = damage(&garen, 0, 1, &base, &total).unwrap();
        let (_, unarmed) = damage(&garen, 0, 1, &base, &base).unwrap();
        assert!(strike > unarmed && unarmed > 0.0);
    }

    #[test]
    fn what_cannot_be_worked_out_is_left_out() {
        // Zed's W deals no damage; Garen's W is a shield.
        assert_eq!(kit("Zed").abilities[1].hit, None);
        assert_eq!(kit("Garen").abilities[1].hit, None);
        // Garen's R states a per-rank value outside any formula: 125/200/275 true damage.
        let garen = kit("Garen");
        let none = Stats::default();
        assert_eq!(damage(&garen, 3, 2, &none, &none), Some((Kind::True, 200.0)));
        assert_eq!(Kit::read(&serde_json::json!({}), &[]), None);
    }
}

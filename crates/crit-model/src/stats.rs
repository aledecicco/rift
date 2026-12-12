//! A fighter's numbers: a champion's base stats at a level, plus what each item's stat block says.

use std::ops::Add;

use serde::Deserialize;

/// The numbers damage and survival are worked out from. Penetration given in percent is kept as
/// the share that is ignored, 0 to 1.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Stats {
    pub health: f64,
    pub armor: f64,
    pub magic_resist: f64,
    pub attack_damage: f64,
    pub ability_power: f64,
    /// Flat armor penetration.
    pub lethality: f64,
    pub armor_pen: f64,
    pub magic_pen_flat: f64,
    pub magic_pen: f64,
    /// Attack speed on top of the champion's own, as a share of it: 0.4 for 40%.
    pub attack_speed: f64,
    /// The chance an attack strikes critically, 0 to 1.
    pub crit_chance: f64,
    /// Critical strike damage on top of the game's own, as a share: 0.3 for 30%.
    pub crit_damage: f64,
    pub ability_haste: f64,
    /// Ability power on top of all of it, as a share: 0.3 for an item that increases total
    /// ability power by 30%. Counted by `resolved`.
    pub ability_power_more: f64,
}

impl Stats {
    /// The stats with what multiplies them worked in: once every item is added, total ability
    /// power grows by `ability_power_more`.
    #[must_use]
    pub fn resolved(mut self) -> Self {
        self.ability_power *= 1.0 + self.ability_power_more;
        self.ability_power_more = 0.0;
        self
    }
}

impl Add for Stats {
    type Output = Self;

    /// Flat numbers add up. Percent penetration from two sources multiplies, as in the game: 35%
    /// and 30% ignore 54.5%, not 65%.
    fn add(self, other: Self) -> Self {
        let both = |a: f64, b: f64| 1.0 - (1.0 - a) * (1.0 - b);
        Self {
            health: self.health + other.health,
            armor: self.armor + other.armor,
            magic_resist: self.magic_resist + other.magic_resist,
            attack_damage: self.attack_damage + other.attack_damage,
            ability_power: self.ability_power + other.ability_power,
            lethality: self.lethality + other.lethality,
            armor_pen: both(self.armor_pen, other.armor_pen),
            magic_pen_flat: self.magic_pen_flat + other.magic_pen_flat,
            magic_pen: both(self.magic_pen, other.magic_pen),
            attack_speed: self.attack_speed + other.attack_speed,
            crit_chance: (self.crit_chance + other.crit_chance).min(1.0),
            crit_damage: self.crit_damage + other.crit_damage,
            ability_haste: self.ability_haste + other.ability_haste,
            ability_power_more: self.ability_power_more + other.ability_power_more,
        }
    }
}

impl std::iter::Sum for Stats {
    fn sum<I: Iterator<Item = Self>>(iter: I) -> Self {
        iter.fold(Self::default(), Add::add)
    }
}

/// A champion's stats at level 1 and what each level adds, as Data Dragon's `stats` names them.
#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize)]
pub struct Base {
    pub hp: f64,
    #[serde(rename = "hpperlevel")]
    pub hp_per_level: f64,
    pub armor: f64,
    #[serde(rename = "armorperlevel")]
    pub armor_per_level: f64,
    #[serde(rename = "spellblock")]
    pub magic_resist: f64,
    #[serde(rename = "spellblockperlevel")]
    pub magic_resist_per_level: f64,
    #[serde(rename = "attackdamage")]
    pub attack_damage: f64,
    #[serde(rename = "attackdamageperlevel")]
    pub attack_damage_per_level: f64,
    /// Attacks a second at level 1.
    #[serde(rename = "attackspeed", default)]
    pub attack_speed: f64,
    /// Percent of attack speed a level adds.
    #[serde(rename = "attackspeedperlevel", default)]
    pub attack_speed_per_level: f64,
}

/// How many levels' worth of a per-level stat a champion has at `level`. The game gives less than
/// a full share at early levels and more at late ones: 0.72 of one at level 2, 17 at level 18.
#[must_use]
pub fn growth(level: u8) -> f64 {
    let gained = f64::from(level.clamp(1, 18) - 1);
    gained * (0.7025 + 0.0175 * gained)
}

impl Base {
    /// The champion's own stats at `level`, before items.
    #[must_use]
    pub fn at(&self, level: u8) -> Stats {
        let g = growth(level);
        Stats {
            health: self.hp + self.hp_per_level * g,
            armor: self.armor + self.armor_per_level * g,
            magic_resist: self.magic_resist + self.magic_resist_per_level * g,
            attack_damage: self.attack_damage + self.attack_damage_per_level * g,
            attack_speed: self.attack_speed_per_level * g / 100.0,
            ..Stats::default()
        }
    }
}

/// The words a passive states an increase of all ability power with, before its percent.
const MORE_ABILITY_POWER: &str = "total Ability Power by ";

/// What an item adds, read from the `<stats>` block of its Data Dragon description, one stat a
/// line: `<attention>40%</attention> Magic Penetration`, and from a passive that states in words
/// that it increases total ability power by a percent. Lines for stats the model does not use
/// are passed over; an item without the block adds nothing but such a passive.
#[must_use]
pub fn item_stats(description: &str) -> Stats {
    let mut stats = Stats::default();
    let text = plain_text(description);
    if let Some((_, after)) = text.split_once(MORE_ABILITY_POWER)
        && let Some((percent, _)) = after.split_once('%')
        && let Ok(percent) = percent.trim().parse::<f64>()
    {
        stats.ability_power_more = percent / 100.0;
    }
    let Some(block) = description.split_once("<stats>").and_then(|(_, rest)| rest.split_once("</stats>")) else {
        return stats;
    };
    for line in block.0.split("<br>") {
        let text = plain_text(line);
        let Some((number, name)) = text.trim().split_once(' ') else { continue };
        let percent = number.ends_with('%');
        let Ok(value) = number.trim_end_matches('%').parse::<f64>() else { continue };
        match (name.trim(), percent) {
            ("Health", false) => stats.health += value,
            ("Armor", false) => stats.armor += value,
            ("Magic Resist", false) => stats.magic_resist += value,
            ("Attack Damage", false) => stats.attack_damage += value,
            ("Ability Power", false) => stats.ability_power += value,
            ("Lethality", false) => stats.lethality += value,
            ("Armor Penetration", true) => stats.armor_pen = value / 100.0,
            ("Magic Penetration", false) => stats.magic_pen_flat += value,
            ("Magic Penetration", true) => stats.magic_pen = value / 100.0,
            ("Attack Speed", true) => stats.attack_speed += value / 100.0,
            ("Critical Strike Chance", true) => stats.crit_chance += value / 100.0,
            ("Critical Strike Damage", true) => stats.crit_damage += value / 100.0,
            ("Ability Haste", false) => stats.ability_haste += value,
            _ => {}
        }
    }
    stats
}

/// Data Dragon text carries markup such as `<br>` and `<magicDamage>`. Keeps line breaks, drops the rest.
#[must_use]
pub fn plain_text(markup: &str) -> String {
    let mut out = String::with_capacity(markup.len());
    let mut rest = markup;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start..].find('>') else {
            rest = &rest[start..];
            break;
        };
        let tag = &rest[start + 1..start + end];
        if tag.trim_end_matches('/').trim().eq_ignore_ascii_case("br") {
            out.push('\n');
        }
        rest = &rest[start + end + 1..];
    }
    out.push_str(rest);
    out.lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_text_keeps_breaks_and_drops_markup() {
        assert_eq!(plain_text("a<br>b<BR />c"), "a\nb\nc");
        assert_eq!(plain_text("<status>Stun</status> for 1s"), "Stun for 1s");
        assert_eq!(plain_text("unclosed <tag"), "unclosed <tag");
        assert_eq!(plain_text("  spaced   out  "), "spaced out");
    }

    /// Ahri on patch 16.23, from Data Dragon.
    pub fn ahri() -> Base {
        serde_json::from_value(serde_json::json!({
            "hp": 590, "hpperlevel": 104, "mp": 418, "armor": 21, "armorperlevel": 4.2,
            "spellblock": 30, "spellblockperlevel": 1.3, "attackdamage": 53, "attackdamageperlevel": 3,
            "attackspeed": 0.668
        }))
        .unwrap()
    }

    #[test]
    fn a_champion_grows_as_the_game_grows_it() {
        assert_eq!((growth(1), growth(18)), (0.0, 17.0));
        assert!((growth(2) - 0.72).abs() < 1e-9);
        let (one, top) = (ahri().at(1), ahri().at(18));
        assert_eq!((one.health, one.armor, one.magic_resist, one.attack_damage), (590.0, 21.0, 30.0, 53.0));
        assert!((top.health - 2_358.0).abs() < 1e-9, "590 + 104 × 17");
        assert!((top.armor - 92.4).abs() < 1e-9);
        assert!((top.magic_resist - 52.1).abs() < 1e-9);
    }

    #[test]
    fn items_add_what_their_stat_block_says() {
        let void_staff = item_stats(
            "<mainText><stats><attention>95</attention> Ability Power<br><attention>40%</attention> Magic Penetration</stats><br><br></mainText>",
        );
        assert_eq!(void_staff, Stats { ability_power: 95.0, magic_pen: 0.4, ..Stats::default() });
        let serylda = item_stats(
            "<mainText><stats><attention>45</attention> Attack Damage<br><attention>35%</attention> Armor Penetration<br><attention>15</attention> Ability Haste</stats></mainText>",
        );
        assert_eq!(serylda, Stats { attack_damage: 45.0, armor_pen: 0.35, ability_haste: 15.0, ..Stats::default() });
        let deathcap = item_stats(
            "<mainText><stats><attention>130</attention> Ability Power</stats><br><br><passive>Magical Opus</passive><br>Increases your total <scalingAP>Ability Power by 30%</scalingAP>.</mainText>",
        );
        assert_eq!(deathcap, Stats { ability_power: 130.0, ability_power_more: 0.3, ..Stats::default() });
        let wearing = (Stats { ability_power: 70.0, ..Stats::default() } + deathcap).resolved();
        assert_eq!((wearing.ability_power, wearing.ability_power_more), (260.0, 0.0));
        let edge = item_stats(
            "<mainText><stats><attention>75</attention> Attack Damage<br><attention>25%</attention> Critical Strike Chance<br><attention>30%</attention> Critical Strike Damage</stats></mainText>",
        );
        assert_eq!(edge, Stats { attack_damage: 75.0, crit_chance: 0.25, crit_damage: 0.3, ..Stats::default() });
        let shoes = item_stats(
            "<mainText><stats><attention>12</attention> Magic Penetration<br><attention>45</attention> Move Speed</stats></mainText>",
        );
        assert_eq!(shoes, Stats { magic_pen_flat: 12.0, ..Stats::default() });
        assert_eq!(item_stats("<mainText>Restores health.</mainText>"), Stats::default());
    }

    #[test]
    fn flat_stats_add_and_percent_penetration_multiplies() {
        let a = Stats { armor: 40.0, armor_pen: 0.35, lethality: 10.0, ..Stats::default() };
        let b = Stats { armor: 25.0, armor_pen: 0.30, lethality: 8.0, ..Stats::default() };
        let sum: Stats = [a, b].into_iter().sum();
        assert_eq!((sum.armor, sum.lethality), (65.0, 18.0));
        assert!((sum.armor_pen - 0.545).abs() < 1e-9);
    }
}

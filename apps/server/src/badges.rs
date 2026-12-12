//! Badges: rare things a player did in a game, read from match-v5's record of it, mostly its
//! challenges. The thresholds are where each one starts to be rare; they are tuning, not checks.
//! Names, descriptions and the badges the desktop app also proves from the game itself live in
//! [`crit_types::badges`].

use crit_types::Badge;
use crit_types::badges::{self as kinds, Feats, Kind};
use serde_json::{Map, Value};

/// One player's numbers in one game, as match-v5 records them.
#[derive(Debug, Clone, Copy)]
pub struct Stats<'a> {
    /// The participant's own fields, such as `pentaKills`.
    pub fields: &'a Map<String, Value>,
    pub challenges: &'a Map<String, Value>,
    pub win: bool,
}

impl Stats<'_> {
    fn field(&self, name: &str) -> f64 {
        self.fields.get(name).and_then(Value::as_f64).unwrap_or(0.0)
    }

    fn challenge(&self, name: &str) -> f64 {
        self.challenges.get(name).and_then(Value::as_f64).unwrap_or(0.0)
    }

    /// Every ping of every kind.
    fn pings(&self) -> f64 {
        self.fields.iter().filter(|(k, _)| k.ends_with("Pings")).filter_map(|(_, v)| v.as_f64()).sum()
    }

    /// The numbers the desktop app also reads from the game itself.
    fn feats(&self) -> Feats {
        #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "counts and seconds are small")]
        let count = |n: f64| n.max(0.0) as u32;
        Feats {
            won: self.win,
            deaths: count(self.field("deaths")),
            seconds: count(self.field("timePlayed")),
            pentas: count(self.field("pentaKills")),
            kill_deficit: count(self.challenge("maxKillDeficit")),
            lost_inhibitor: self.challenge("lostAnInhibitor") >= 1.0,
            smiteless_steals: count(self.challenge("epicMonsterStolenWithoutSmite")),
            solo_barons: count(self.challenge("soloBaronKills")),
            assist_runs: count(self.challenge("12AssistStreakCount")),
        }
    }
}

/// One badge and when a game earns it.
#[derive(Debug, Clone, Copy)]
pub struct Rule {
    pub id: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub earned: fn(&Stats) -> bool,
}

/// Rules are one per id.
impl PartialEq for Rule {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}

impl Rule {
    pub fn badge(&self) -> Badge {
        Badge { id: self.id.into(), title: self.title.into(), description: self.description.into() }
    }
}

const fn rule(kind: Kind, earned: fn(&Stats) -> bool) -> Rule {
    Rule { id: kind.id, title: kind.title, description: kind.description, earned }
}

/// Every badge, in the order they show.
pub const RULES: &[Rule] = &[
    rule(kinds::PENTA, |s| kinds::earns(&s.feats(), kinds::PENTA)),
    rule(kinds::ONE_HP, |s| s.challenge("survivedSingleDigitHpCount") >= 1.0),
    rule(kinds::MAIN_CHARACTER, |s| s.challenge("killedChampTookFullTeamDamageSurvived") >= 1.0),
    rule(kinds::UNSTOPPABLE, |s| s.challenge("survivedThreeImmobilizesInFight") >= 1.0),
    rule(kinds::IMMORTAL, |s| kinds::earns(&s.feats(), kinds::IMMORTAL)),
    rule(kinds::GRAY_SCREEN, |s| {
        s.field("timePlayed") > 0.0 && s.field("totalTimeSpentDead") >= s.field("timePlayed") / 4.0
    }),
    rule(kinds::MATRIX, |s| s.challenge("dodgeSkillShotsSmallWindow") >= 10.0),
    rule(kinds::ONE_BUTTON, |s| s.challenge("multiKillOneSpell") >= 1.0),
    rule(kinds::FLASH_FORWARD, |s| s.challenge("multikillsAfterAggressiveFlash") >= 1.0),
    rule(kinds::DELIVERY, |s| s.challenge("knockEnemyIntoTeamAndKill") >= 1.0),
    rule(kinds::ONE_V_X, |s| s.challenge("outnumberedKills") >= 3.0),
    rule(kinds::LEVEL_1, |s| s.challenge("takedownsBeforeJungleMinionSpawn") >= 1.0),
    rule(kinds::FOUNTAIN, |s| s.challenge("takedownsInEnemyFountain") >= 1.0),
    rule(kinds::SMITELESS, |s| kinds::earns(&s.feats(), kinds::SMITELESS)),
    rule(kinds::SOLO_BARON, |s| kinds::earns(&s.feats(), kinds::SOLO_BARON)),
    rule(kinds::BACKDOOR, |s| s.challenge("outnumberedNexusKill") >= 1.0),
    rule(kinds::OPEN_NEXUS, |s| s.win && s.challenge("hadOpenNexus") >= 1.0),
    rule(kinds::KILL_DEFICIT, |s| kinds::earns(&s.feats(), kinds::KILL_DEFICIT)),
    rule(kinds::LOST_INHIBITOR, |s| kinds::earns(&s.feats(), kinds::LOST_INHIBITOR)),
    rule(kinds::FOUR_V_FIVE, |s| s.win && s.challenge("hadAfkTeammate") >= 1.0),
    rule(kinds::DANCE, |s| s.challenge("dancedWithRiftHerald") >= 1.0),
    rule(kinds::NINJA_RECALL, |s| s.challenge("unseenRecalls") >= 5.0),
    rule(kinds::PLANT_YEET, |s| s.challenge("blastConeOppositeOpponentCount") >= 1.0),
    rule(kinds::WAVE_EATER, |s| s.challenge("twentyMinionsIn3SecondsCount") >= 1.0),
    rule(kinds::TURRET_HUGGER, |s| s.challenge("killsUnderOwnTurret") >= 3.0),
    rule(kinds::THIEF, |s| s.challenge("buffsStolen") >= 2.0),
    rule(kinds::MEJAIS, |s| s.challenge("mejaisFullStackInTime") >= 1.0),
    rule(kinds::ASSIST_MACHINE, |s| kinds::earns(&s.feats(), kinds::ASSIST_MACHINE)),
    rule(kinds::SWEEPER, |s| s.challenge("threeWardsOneSweeperCount") >= 1.0),
    rule(kinds::PING_SPAMMER, |s| s.pings() >= 150.0),
];

/// The badges a game earned, in [`RULES`] order.
pub fn earned(stats: &Stats) -> Vec<&'static Rule> {
    RULES.iter().filter(|rule| (rule.earned)(stats)).collect()
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use serde_json::json;

    use super::*;

    fn ids(fields: &Value, challenges: &Value, win: bool) -> Vec<&'static str> {
        let (Value::Object(fields), Value::Object(challenges)) = (fields, challenges) else { panic!() };
        earned(&Stats { fields, challenges, win }).iter().map(|r| r.id).collect()
    }

    #[test]
    fn reads_each_badge_from_riots_numbers() {
        let fields = json!({ "pentaKills": 1, "deaths": 0, "timePlayed": 1500, "allInPings": 100, "pushPings": 60 });
        let challenges =
            json!({ "dancedWithRiftHerald": 1, "outnumberedKills": 2, "hadOpenNexus": 1, "12AssistStreakCount": 1 });
        assert_eq!(
            ids(&fields, &challenges, true),
            ["penta", "immortal", "open-nexus", "dance", "assist-machine", "ping-spammer"]
        );
        assert_eq!(
            ids(&fields, &challenges, false),
            ["penta", "immortal", "dance", "assist-machine", "ping-spammer"],
            "comebacks need a win"
        );

        let short = json!({ "deaths": 0, "timePlayed": 900, "totalTimeSpentDead": 0 });
        assert_eq!(ids(&short, &json!({}), true), Vec::<&str>::new(), "too short to be immortal");
        let dead = json!({ "deaths": 9, "timePlayed": 1600, "totalTimeSpentDead": 400 });
        assert_eq!(ids(&dead, &json!({}), false), ["gray-screen"]);
        assert_eq!(ids(&json!({}), &json!({}), true), Vec::<&str>::new(), "no time played");
    }

    /// The badges the desktop app also proves from the game read Riot's names at the same
    /// thresholds, so a game earns them the same from either.
    #[test]
    fn the_badges_the_app_proves_too_read_riots_numbers_at_the_shared_thresholds() {
        let at = |deficit: u32, streaks: u32, seconds: u32| {
            let fields = json!({ "deaths": 0, "timePlayed": seconds, "pentaKills": 1 });
            let challenges = json!({
                "maxKillDeficit": deficit, "lostAnInhibitor": 1, "epicMonsterStolenWithoutSmite": 1,
                "soloBaronKills": 1, "12AssistStreakCount": streaks
            });
            ids(&fields, &challenges, true)
        };
        let shared: Vec<&str> = kinds::PROVABLE.iter().map(|(kind, _)| kind.id).collect();
        assert_eq!(at(kinds::KILLS_DOWN, 1, kinds::IMMORTAL_SECONDS), shared);
        assert_eq!(
            at(kinds::KILLS_DOWN - 1, 0, kinds::IMMORTAL_SECONDS - 1),
            ["penta", "smiteless", "solo-baron", "lost-inhibitor"]
        );
        assert!(shared.iter().all(|id| RULES.iter().any(|r| r.id == *id)));
    }

    #[test]
    fn every_rule_can_be_earned_and_ids_are_unique() {
        let ids: HashSet<_> = RULES.iter().map(|r| r.id).collect();
        assert_eq!(ids.len(), RULES.len());
        let big = Value::from(1000);
        let challenges: Map<String, Value> = [
            "survivedSingleDigitHpCount",
            "killedChampTookFullTeamDamageSurvived",
            "survivedThreeImmobilizesInFight",
            "dodgeSkillShotsSmallWindow",
            "multiKillOneSpell",
            "multikillsAfterAggressiveFlash",
            "knockEnemyIntoTeamAndKill",
            "outnumberedKills",
            "takedownsBeforeJungleMinionSpawn",
            "takedownsInEnemyFountain",
            "epicMonsterStolenWithoutSmite",
            "soloBaronKills",
            "outnumberedNexusKill",
            "hadOpenNexus",
            "maxKillDeficit",
            "lostAnInhibitor",
            "hadAfkTeammate",
            "dancedWithRiftHerald",
            "unseenRecalls",
            "blastConeOppositeOpponentCount",
            "twentyMinionsIn3SecondsCount",
            "killsUnderOwnTurret",
            "buffsStolen",
            "mejaisFullStackInTime",
            "12AssistStreakCount",
            "threeWardsOneSweeperCount",
        ]
        .into_iter()
        .map(|k| (k.to_owned(), big.clone()))
        .collect();
        let fields =
            json!({ "pentaKills": 1, "deaths": 0, "timePlayed": 2000, "totalTimeSpentDead": 0, "basicPings": 200 });
        let Value::Object(fields) = fields else { panic!() };
        let mut all: Vec<_> =
            earned(&Stats { fields: &fields, challenges: &challenges, win: true }).iter().map(|r| r.id).collect();
        let dead = json!({ "timePlayed": 2000, "totalTimeSpentDead": 600 });
        let Value::Object(dead) = dead else { panic!() };
        all.extend(earned(&Stats { fields: &dead, challenges: &Map::new(), win: false }).iter().map(|r| r.id));
        let all: HashSet<_> = all.into_iter().collect();
        assert_eq!(all, ids);
        assert_eq!(RULES[0].badge().title, "Penta");
    }
}

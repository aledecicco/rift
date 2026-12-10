//! Badges: rare things a player did in a game, read from match-v5's record of it, mostly its
//! challenges. The thresholds are where each one starts to be rare; they are tuning, not checks.

use rift_types::Badge;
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

const fn rule(id: &'static str, title: &'static str, description: &'static str, earned: fn(&Stats) -> bool) -> Rule {
    Rule { id, title, description, earned }
}

/// Every badge, in the order they show.
pub const RULES: &[Rule] = &[
    rule("penta", "Penta", "A pentakill", |s| s.field("pentaKills") >= 1.0),
    rule("one-hp", "1 HP Club", "Lived through a fight on single-digit health", |s| {
        s.challenge("survivedSingleDigitHpCount") >= 1.0
    }),
    rule("main-character", "Main Character", "Took damage from the whole enemy team, got a kill, and lived", |s| {
        s.challenge("killedChampTookFullTeamDamageSurvived") >= 1.0
    }),
    rule("unstoppable", "Unstoppable", "Lived through three crowd control effects in one fight", |s| {
        s.challenge("survivedThreeImmobilizesInFight") >= 1.0
    }),
    rule("immortal", "Immortal", "Never died in a game of 20 minutes or more", |s| {
        s.field("deaths") == 0.0 && s.field("timePlayed") >= 1200.0
    }),
    rule("gray-screen", "Gray Screen Enjoyer", "Spent a quarter of the game dead", |s| {
        s.field("timePlayed") > 0.0 && s.field("totalTimeSpentDead") >= s.field("timePlayed") / 4.0
    }),
    rule("matrix", "Matrix", "Dodged 10 skillshots at the last moment", |s| {
        s.challenge("dodgeSkillShotsSmallWindow") >= 10.0
    }),
    rule("one-button", "One Button", "A multikill with a single spell", |s| s.challenge("multiKillOneSpell") >= 1.0),
    rule("flash-forward", "Flash Forward", "A multikill right after an aggressive Flash", |s| {
        s.challenge("multikillsAfterAggressiveFlash") >= 1.0
    }),
    rule("delivery", "Delivery Service", "Knocked an enemy into your team, and they died", |s| {
        s.challenge("knockEnemyIntoTeamAndKill") >= 1.0
    }),
    rule("one-v-x", "1vX", "Three kills while outnumbered", |s| s.challenge("outnumberedKills") >= 3.0),
    rule("level-1", "Level 1 Menace", "A takedown before the jungle camps spawned", |s| {
        s.challenge("takedownsBeforeJungleMinionSpawn") >= 1.0
    }),
    rule("fountain", "Fountain Diver", "A takedown in the enemy fountain", |s| {
        s.challenge("takedownsInEnemyFountain") >= 1.0
    }),
    rule("smiteless", "Smiteless", "Stole an epic monster without Smite", |s| {
        s.challenge("epicMonsterStolenWithoutSmite") >= 1.0
    }),
    rule("solo-baron", "Solo Baron", "Killed Baron alone", |s| s.challenge("soloBaronKills") >= 1.0),
    rule("backdoor", "Backdoor", "Killed the Nexus while outnumbered", |s| s.challenge("outnumberedNexusKill") >= 1.0),
    rule("open-nexus", "Open Nexus, Still Won", "Won after your Nexus was open", |s| {
        s.win && s.challenge("hadOpenNexus") >= 1.0
    }),
    rule("kill-deficit", "Down 15, Still Won", "Won after trailing by 15 kills", |s| {
        s.win && s.challenge("maxKillDeficit") >= 15.0
    }),
    rule("lost-inhibitor", "Lost an Inhibitor, Still Won", "Won after losing an inhibitor", |s| {
        s.win && s.challenge("lostAnInhibitor") >= 1.0
    }),
    rule("four-v-five", "4v5 Victory", "Won with a teammate away", |s| s.win && s.challenge("hadAfkTeammate") >= 1.0),
    rule("dance", "Dance Partner", "Danced with the Rift Herald", |s| s.challenge("dancedWithRiftHerald") >= 1.0),
    rule("ninja-recall", "Ninja Recall", "Recalled unseen five times", |s| s.challenge("unseenRecalls") >= 5.0),
    rule("plant-yeet", "Plant Yeet", "Used a Blast Cone to jump away from an enemy", |s| {
        s.challenge("blastConeOppositeOpponentCount") >= 1.0
    }),
    rule("wave-eater", "Wave Eater", "Killed 20 minions in 3 seconds", |s| {
        s.challenge("twentyMinionsIn3SecondsCount") >= 1.0
    }),
    rule("turret-hugger", "Turret Hugger", "Three kills under your own turret", |s| {
        s.challenge("killsUnderOwnTurret") >= 3.0
    }),
    rule("thief", "Thief", "Stole two enemy buffs", |s| s.challenge("buffsStolen") >= 2.0),
    rule("mejais", "Full Mejai's", "Fully stacked Mejai's Soulstealer in time", |s| {
        s.challenge("mejaisFullStackInTime") >= 1.0
    }),
    rule("assist-machine", "Assist Machine", "12 assists in a row without dying", |s| {
        s.challenge("12AssistStreakCount") >= 1.0
    }),
    rule("sweeper", "Sweeper", "Cleared three wards with one Oracle Lens sweep", |s| {
        s.challenge("threeWardsOneSweeperCount") >= 1.0
    }),
    rule("ping-spammer", "Ping Spammer", "Pinged 150 times", |s| s.pings() >= 150.0),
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

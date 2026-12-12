//! Global boards per role. Every number on them is one Riot computed and keeps in its record of
//! the game: match-v5's challenges, or the exact time of an event in its timeline. The player's app
//! sends only which game; the server reads the rest, so a board holds nothing Crit estimated and
//! nothing a player typed.

use crit_types::{Better, ChampionId, GameClaim, Role, Unit};
use serde::Deserialize;

use crate::badges::{self, Rule, Stats};
use crate::riot::{Cluster, Error, Host, Riot};

/// One board: a number from Riot's record of the game, for one role.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Spec {
    pub id: &'static str,
    pub role: Role,
    pub title: &'static str,
    pub stat: Stat,
    pub unit: Unit,
    pub better: Better,
}

/// Where in Riot's record a board's number comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stat {
    /// A challenge in match-v5's match, by its name there.
    Challenge(&'static str),
    /// The game second of the timeline's level-up to this level, when the player got there on
    /// monsters alone: no kill, assist or death and no minion last hit before it.
    LevelOnMonsters(u8),
}

const fn spec(id: &'static str, role: Role, title: &'static str, stat: &'static str, unit: Unit) -> Spec {
    Spec { id, role, title, stat: Stat::Challenge(stat), unit, better: Better::Higher }
}

use Role::{Bottom, Jungle, Middle, Top, Utility};
use Unit::{Count, PerMinute, Seconds, Share};

/// Every board, grouped by role.
pub const BOARDS: &[Spec] = &[
    spec("top-solo-kills", Top, "Solo kills", "soloKills", Count),
    spec("top-cs-10", Top, "Lane CS at 10 minutes", "laneMinionsFirst10Minutes", Count),
    spec("top-cs-lead", Top, "Biggest CS lead over your lane opponent", "maxCsAdvantageOnLaneOpponent", Count),
    spec("top-plates", Top, "Turret plates taken", "turretPlatesTaken", Count),
    spec("top-damage-taken", Top, "Share of your team's damage taken", "damageTakenOnTeamPercentage", Share),
    Spec {
        id: "jungle-level-4",
        role: Jungle,
        title: "Fastest to level 4 on monsters alone",
        stat: Stat::LevelOnMonsters(4),
        unit: Seconds,
        better: Better::Lower,
    },
    spec("jungle-cs-10", Jungle, "Jungle CS by 10 minutes", "jungleCsBefore10Minutes", Count),
    Spec {
        better: Better::Lower,
        ..spec("jungle-first-dragon", Jungle, "Earliest dragon takedown", "earliestDragonTakedown", Seconds)
    },
    spec("jungle-ganks", Jungle, "Early takedowns on laners", "killsOnLanersEarlyJungleAsJungler", Count),
    spec("jungle-invades", Jungle, "Enemy jungle camps taken", "enemyJungleMonsterKills", Count),
    spec("jungle-steals", Jungle, "Epic monsters stolen", "epicMonsterSteals", Count),
    spec("jungle-kp", Jungle, "Kill participation", "killParticipation", Share),
    spec("mid-cs-10", Middle, "Lane CS at 10 minutes", "laneMinionsFirst10Minutes", Count),
    spec("mid-solo-kills", Middle, "Solo kills", "soloKills", Count),
    spec("mid-damage", Middle, "Damage to champions per minute", "damagePerMinute", PerMinute),
    spec("mid-skillshots", Middle, "Skillshots hit", "skillshotsHit", Count),
    spec("mid-kp", Middle, "Kill participation", "killParticipation", Share),
    spec("bot-cs-10", Bottom, "Lane CS at 10 minutes", "laneMinionsFirst10Minutes", Count),
    spec("bot-gold", Bottom, "Gold per minute", "goldPerMinute", PerMinute),
    spec("bot-damage", Bottom, "Damage to champions per minute", "damagePerMinute", PerMinute),
    spec("bot-damage-share", Bottom, "Share of your team's damage", "teamDamagePercentage", Share),
    spec("bot-cs-lead", Bottom, "Biggest CS lead over your lane opponent", "maxCsAdvantageOnLaneOpponent", Count),
    spec("support-vision", Utility, "Vision score per minute", "visionScorePerMinute", PerMinute),
    spec("support-control-wards", Utility, "Control wards placed", "controlWardsPlaced", Count),
    spec("support-ward-takedowns", Utility, "Wards taken down", "wardTakedowns", Count),
    spec("support-saves", Utility, "Allies saved from death", "saveAllyFromDeath", Count),
    spec("support-kp", Utility, "Kill participation", "killParticipation", Share),
];

/// The boards of one role.
pub fn of(role: Role) -> impl Iterator<Item = &'static Spec> {
    BOARDS.iter().filter(move |b| b.role == role)
}

/// Ranked solo/duo and ranked flex: the queues whose games go on the boards.
const RANKED_QUEUES: [u32; 2] = [420, 440];

#[derive(Deserialize)]
struct Match {
    info: Info,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    queue_id: u32,
    participants: Vec<Participant>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Participant {
    #[serde(rename = "participantId")]
    id: u32,
    puuid: String,
    champion_id: u32,
    #[serde(default)]
    team_position: String,
    #[serde(default)]
    game_ended_in_early_surrender: bool,
    #[serde(default)]
    challenges: serde_json::Map<String, serde_json::Value>,
    #[serde(default)]
    win: bool,
    /// The rest of match-v5's fields, for badges.
    #[serde(flatten)]
    fields: serde_json::Map<String, serde_json::Value>,
}

#[derive(Deserialize)]
struct Timeline {
    info: TimelineInfo,
}

#[derive(Deserialize)]
struct TimelineInfo {
    frames: Vec<Frame>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Frame {
    /// Milliseconds.
    timestamp: u64,
    #[serde(default)]
    events: Vec<Event>,
    #[serde(default)]
    participant_frames: std::collections::HashMap<String, ParticipantFrame>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParticipantFrame {
    #[serde(default)]
    minions_killed: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Event {
    #[serde(rename = "type")]
    kind: String,
    /// Milliseconds.
    timestamp: u64,
    #[serde(default)]
    participant_id: u32,
    #[serde(default)]
    level: u8,
    #[serde(default)]
    killer_id: u32,
    #[serde(default)]
    victim_id: u32,
    #[serde(default)]
    assisting_participant_ids: Vec<u32>,
}

/// When `player` reached `level`, in game seconds, if nothing but monsters got them there: no
/// champion kill they took part in or died to before that moment, and no minion CS in any frame
/// up to it. Frames come a minute apart, so a last hit after the last frame before the level-up
/// goes unseen.
fn level_on_monsters(timeline: &Timeline, player: u32, level: u8) -> Option<f64> {
    let events = || timeline.info.frames.iter().flat_map(|f| &f.events);
    let at = events().find(|e| e.kind == "LEVEL_UP" && e.participant_id == player && e.level >= level)?.timestamp;
    let fought = events().any(|e| {
        e.kind == "CHAMPION_KILL"
            && e.timestamp <= at
            && (e.killer_id == player || e.victim_id == player || e.assisting_participant_ids.contains(&player))
    });
    let farmed = timeline
        .info
        .frames
        .iter()
        .take_while(|f| f.timestamp <= at)
        .any(|f| f.participant_frames.get(&player.to_string()).is_some_and(|p| p.minions_killed > 0));
    #[expect(clippy::cast_precision_loss, reason = "game milliseconds fit an f64 exactly")]
    (!fought && !farmed).then_some(at as f64 / 1000.0)
}

/// A game's numbers for the boards of the player's role.
#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    pub match_id: String,
    pub champion: ChampionId,
    pub role: Role,
    /// Each board's number, for those Riot recorded in this game.
    pub values: Vec<(&'static Spec, f64)>,
    /// The badges the player earned in it.
    pub badges: Vec<&'static Rule>,
}

/// Why a game does not go on the boards.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Rejected {
    #[error("only ranked games go on the boards")]
    NotRanked,
    #[error("the game ended in a remake")]
    Remake,
    #[error("Riot's record does not say which role you played")]
    NoRole,
}

/// The claimed player's numbers in the claimed game, from Riot's record of it. `None` while Riot
/// has not published the game, or for a player who was not in it.
///
/// # Errors
/// When Riot's API fails.
pub async fn read(riot: &Riot, claim: &GameClaim) -> Result<Option<Result<Entry, Rejected>>, Error> {
    let match_id = format!("{}_{}", claim.region.as_str(), claim.game_id);
    let host = Host::Cluster(Cluster::for_matches(claim.region));
    let Some(game) = riot.get::<Match>(host, &["lol", "match", "v5", "matches", &match_id], &[]).await? else {
        return Ok(None);
    };
    let role = game.info.participants.iter().find(|p| p.puuid == claim.puuid).map(|p| p.team_position.as_str());
    let timeline = if Role::from_team_position(role.unwrap_or_default()).is_some_and(needs_timeline) {
        riot.get::<Timeline>(host, &["lol", "match", "v5", "matches", &match_id, "timeline"], &[]).await?
    } else {
        None
    };
    Ok(entry(match_id, &game, timeline.as_ref(), &claim.puuid))
}

fn needs_timeline(role: Role) -> bool {
    of(role).any(|spec| matches!(spec.stat, Stat::LevelOnMonsters(_)))
}

fn entry(match_id: String, game: &Match, timeline: Option<&Timeline>, puuid: &str) -> Option<Result<Entry, Rejected>> {
    let me = game.info.participants.iter().find(|p| p.puuid == puuid)?;
    if !RANKED_QUEUES.contains(&game.info.queue_id) {
        return Some(Err(Rejected::NotRanked));
    }
    if me.game_ended_in_early_surrender {
        return Some(Err(Rejected::Remake));
    }
    let Some(role) = Role::from_team_position(&me.team_position) else { return Some(Err(Rejected::NoRole)) };
    let values = of(role)
        .filter_map(|spec| {
            let value = match spec.stat {
                Stat::Challenge(name) => me.challenges.get(name)?.as_f64(),
                Stat::LevelOnMonsters(level) => level_on_monsters(timeline?, me.id, level),
            };
            Some((spec, value.filter(|v| v.is_finite())?))
        })
        .collect();
    let badges = badges::earned(&Stats { fields: &me.fields, challenges: &me.challenges, win: me.win });
    Some(Ok(Entry { match_id, champion: ChampionId(me.champion_id), role, values, badges }))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use serde_json::json;

    use super::*;

    fn game(queue: u32, position: &str, challenges: &serde_json::Value) -> Match {
        serde_json::from_value(json!({ "info": { "queueId": queue, "participants": [
            { "participantId": 1, "puuid": "other", "championId": 1, "teamPosition": "TOP" },
            { "participantId": 2, "puuid": "me", "championId": 64, "teamPosition": position, "challenges": challenges },
        ] } }))
        .unwrap()
    }

    #[test]
    fn every_role_has_boards_and_ids_are_unique() {
        for role in Role::ALL {
            assert!(of(role).count() >= 5, "{role:?}");
        }
        let ids: HashSet<_> = BOARDS.iter().map(|b| b.id).collect();
        assert_eq!(ids.len(), BOARDS.len());
    }

    #[test]
    fn reads_the_players_numbers_for_their_roles_boards() {
        let jungler = game(
            420,
            "JUNGLE",
            &json!({ "jungleCsBefore10Minutes": 72.0, "earliestDragonTakedown": 341.2, "soloKills": 3 }),
        );
        let entry = super::entry("EUW1_1".into(), &jungler, None, "me").unwrap().unwrap();
        assert_eq!((entry.champion, entry.role), (ChampionId(64), Role::Jungle));
        let values: Vec<_> = entry.values.iter().map(|(s, v)| (s.id, *v)).collect();
        assert_eq!(
            values,
            [("jungle-cs-10", 72.0), ("jungle-first-dragon", 341.2)],
            "solo kills are not a jungle board"
        );
        assert_eq!(super::entry("EUW1_1".into(), &jungler, None, "nobody"), None);
    }

    /// A jungler, participant 2, reaching levels 2, 3 and 4 at 83.660, 129.304 and 187.190
    /// seconds, with `extra` events, no minion CS at 1:00 and 2:00, and `cs` at 3:00 and 4:00.
    fn timeline(extra: &serde_json::Value, cs: [u32; 2]) -> Timeline {
        let level =
            |level: u8, at: u64| json!({ "type": "LEVEL_UP", "timestamp": at, "participantId": 2, "level": level });
        let frame = |minute: u64, minions: u32, events: serde_json::Value| {
            json!({ "timestamp": minute * 60_000, "events": events,
                    "participantFrames": { "2": { "minionsKilled": minions } } })
        };
        serde_json::from_value(json!({ "info": { "frames": [
            frame(0, 0, json!([])),
            frame(1, 0, json!([level(2, 83_660)])),
            frame(2, 0, json!([level(3, 129_304)])),
            frame(3, cs[0], json!([level(4, 187_190)])),
            frame(4, cs[1], extra.clone()),
        ] } }))
        .unwrap()
    }

    #[test]
    fn times_level_4_from_the_timeline_only_on_monsters_alone() {
        let jungler = game(420, "JUNGLE", &json!({}));
        let level_4 = |t: &Timeline| {
            let entry = super::entry("EUW1_1".into(), &jungler, Some(t), "me").unwrap().unwrap();
            entry.values.iter().find(|(s, _)| s.id == "jungle-level-4").map(|(_, v)| *v)
        };
        assert_eq!(level_4(&timeline(&json!([]), [0, 0])), Some(187.19));
        assert_eq!(level_4(&timeline(&json!([]), [0, 3])), Some(187.19), "minions after level 4 count");
        assert_eq!(level_4(&timeline(&json!([]), [1, 3])), None, "a minion last hit before it");

        let kill = |killer: u32, victim: u32, assists: &[u32], at: u64| {
            json!([{ "type": "CHAMPION_KILL", "timestamp": at, "killerId": killer, "victimId": victim,
                     "assistingParticipantIds": assists }])
        };
        assert_eq!(level_4(&timeline(&kill(2, 7, &[], 150_000), [0, 0])), None, "a kill");
        assert_eq!(level_4(&timeline(&kill(3, 7, &[2], 150_000), [0, 0])), None, "an assist");
        assert_eq!(level_4(&timeline(&kill(7, 2, &[], 150_000), [0, 0])), None, "a death");
        assert_eq!(level_4(&timeline(&kill(3, 7, &[1], 150_000), [0, 0])), Some(187.19), "someone else's fight");
        assert_eq!(level_4(&timeline(&kill(2, 7, &[], 190_000), [0, 0])), Some(187.19), "after level 4");

        let early = serde_json::from_value(json!({ "info": { "frames": [] } })).unwrap();
        assert_eq!(level_4(&early), None, "never reached level 4");
        let entry = super::entry("EUW1_1".into(), &jungler, None, "me").unwrap().unwrap();
        assert!(entry.values.iter().all(|(s, _)| s.id != "jungle-level-4"), "no timeline");
        assert!(needs_timeline(Role::Jungle) && !needs_timeline(Role::Middle));
    }

    #[test]
    fn turns_down_unranked_remade_and_roleless_games() {
        let read = |m: Match| super::entry("EUW1_1".into(), &m, None, "me").unwrap();
        assert_eq!(read(game(450, "JUNGLE", &json!({}))), Err(Rejected::NotRanked));
        assert_eq!(read(game(440, "", &json!({}))), Err(Rejected::NoRole));
        let mut remake = game(420, "TOP", &json!({}));
        remake.info.participants[1].game_ended_in_early_surrender = true;
        assert_eq!(read(remake), Err(Rejected::Remake));
    }
}

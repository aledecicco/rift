//! Global boards per role. Every number on them is one Riot computed and keeps in its record of
//! the game: match-v5's challenges. The player's app sends only which game; the server reads the
//! rest, so a board holds nothing Rift estimated and nothing a player typed.

use rift_types::{Better, ChampionId, GameClaim, Role, Unit};
use serde::Deserialize;

use crate::riot::{Cluster, Error, Host, Riot};

/// One board: a number from match-v5's challenges, for one role.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Spec {
    pub id: &'static str,
    pub role: Role,
    pub title: &'static str,
    /// The challenge's name in match-v5.
    pub stat: &'static str,
    pub unit: Unit,
    pub better: Better,
}

const fn spec(id: &'static str, role: Role, title: &'static str, stat: &'static str, unit: Unit) -> Spec {
    Spec { id, role, title, stat, unit, better: Better::Higher }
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
    puuid: String,
    champion_id: u32,
    #[serde(default)]
    team_position: String,
    #[serde(default)]
    game_ended_in_early_surrender: bool,
    #[serde(default)]
    challenges: serde_json::Map<String, serde_json::Value>,
}

/// A game's numbers for the boards of the player's role.
#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    pub match_id: String,
    pub champion: ChampionId,
    pub role: Role,
    /// Each board's number, for those Riot recorded in this game.
    pub values: Vec<(&'static Spec, f64)>,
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
    Ok(entry(match_id, &game, &claim.puuid))
}

fn entry(match_id: String, game: &Match, puuid: &str) -> Option<Result<Entry, Rejected>> {
    let me = game.info.participants.iter().find(|p| p.puuid == puuid)?;
    if !RANKED_QUEUES.contains(&game.info.queue_id) {
        return Some(Err(Rejected::NotRanked));
    }
    if me.game_ended_in_early_surrender {
        return Some(Err(Rejected::Remake));
    }
    let Some(role) = Role::from_team_position(&me.team_position) else { return Some(Err(Rejected::NoRole)) };
    let values = of(role)
        .filter_map(|spec| Some((spec, me.challenges.get(spec.stat)?.as_f64().filter(|v| v.is_finite())?)))
        .collect();
    Some(Ok(Entry { match_id, champion: ChampionId(me.champion_id), role, values }))
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use serde_json::json;

    use super::*;

    fn game(queue: u32, position: &str, challenges: &serde_json::Value) -> Match {
        serde_json::from_value(json!({ "info": { "queueId": queue, "participants": [
            { "puuid": "other", "championId": 1, "teamPosition": "TOP" },
            { "puuid": "me", "championId": 64, "teamPosition": position, "challenges": challenges },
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
        let entry = super::entry("EUW1_1".into(), &jungler, "me").unwrap().unwrap();
        assert_eq!((entry.champion, entry.role), (ChampionId(64), Role::Jungle));
        let values: Vec<_> = entry.values.iter().map(|(s, v)| (s.id, *v)).collect();
        assert_eq!(
            values,
            [("jungle-cs-10", 72.0), ("jungle-first-dragon", 341.2)],
            "solo kills are not a jungle board"
        );
        assert_eq!(super::entry("EUW1_1".into(), &jungler, "nobody"), None);
    }

    #[test]
    fn turns_down_unranked_remade_and_roleless_games() {
        let read = |m: Match| super::entry("EUW1_1".into(), &m, "me").unwrap();
        assert_eq!(read(game(450, "JUNGLE", &json!({}))), Err(Rejected::NotRanked));
        assert_eq!(read(game(440, "", &json!({}))), Err(Rejected::NoRole));
        let mut remake = game(420, "TOP", &json!({}));
        remake.info.participants[1].game_ended_in_early_surrender = true;
        assert_eq!(read(remake), Err(Rejected::Remake));
    }
}

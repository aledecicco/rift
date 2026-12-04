//! The game client's Live Client Data API on `https://127.0.0.1:2999`, which answers only while a
//! game runs. Reads what the overlay needs about the local player.

use rift_types::{Ability, RiotId, Role};
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;

pub const ALL_GAME_DATA_URL: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";

/// What the overlay knows about the local player at one moment.
#[derive(Debug, Clone, PartialEq)]
pub struct LiveGame {
    /// Seconds since the game started.
    pub game_time: f64,
    /// Data Dragon's champion id, e.g. `MonkeyKing`.
    pub champion: String,
    pub position: Option<Role>,
    pub level: u8,
    /// Ranks of Q, W, E and R.
    pub ranks: [u8; 4],
    pub creep_score: u32,
    pub deaths: u32,
    pub items: Vec<u32>,
    /// All ten players, the local player's team first, each team from top to support.
    pub players: Vec<LivePlayer>,
}

/// A player as the loading screen and scoreboard show them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LivePlayer {
    /// `None` for bots.
    pub riot_id: Option<RiotId>,
    /// Data Dragon's champion id.
    pub champion: String,
    pub position: Option<Role>,
    pub ally: bool,
    pub is_me: bool,
}

impl LiveGame {
    #[must_use]
    pub fn rank(&self, ability: Ability) -> u8 {
        self.ranks[ability as usize]
    }

    /// Minions and monsters per minute, 0 before the first minute.
    #[must_use]
    pub fn cs_per_minute(&self) -> f64 {
        if self.game_time < 60.0 { 0.0 } else { f64::from(self.creep_score) / (self.game_time / 60.0) }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Raw {
    game_data: RawGameData,
    active_player: RawActivePlayer,
    all_players: Vec<RawPlayer>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGameData {
    game_time: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawActivePlayer {
    riot_id: String,
    level: u8,
    abilities: RawAbilities,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RawAbilities {
    q: RawAbility,
    w: RawAbility,
    e: RawAbility,
    r: RawAbility,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAbility {
    ability_level: u8,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPlayer {
    riot_id: String,
    #[serde(default)]
    is_bot: bool,
    raw_champion_name: String,
    #[serde(default)]
    position: String,
    team: String,
    scores: RawScores,
    items: Vec<RawItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawScores {
    creep_score: u32,
    #[serde(default)]
    deaths: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawItem {
    #[serde(rename = "itemID")]
    item_id: u32,
}

const CHAMPION_PREFIX: &str = "game_character_displayname_";

/// Reads an `allgamedata` payload. `None` for anything else, such as the error the API returns
/// while a game loads, or a spectated game with no local player.
#[must_use]
pub fn parse(data: &Value) -> Option<LiveGame> {
    let raw = Raw::deserialize(data).ok()?;
    let mine = raw.active_player.riot_id;
    let me = raw.all_players.iter().find(|p| p.riot_id == mine)?;
    let mut players = raw
        .all_players
        .iter()
        .map(|p| {
            Some(LivePlayer {
                riot_id: if p.is_bot { None } else { RiotId::parse(&p.riot_id) },
                champion: champion(p)?,
                position: role(&p.position),
                ally: p.team == me.team,
                is_me: p.riot_id == mine,
            })
        })
        .collect::<Option<Vec<_>>>()?;
    // The API lists players in no fixed order, so each team goes top to support.
    players.sort_by_key(|p| (!p.ally, p.position.map_or(Role::ALL.len(), |r| r as usize)));
    let abilities = raw.active_player.abilities;
    Some(LiveGame {
        game_time: raw.game_data.game_time,
        champion: champion(me)?,
        position: role(&me.position),
        level: raw.active_player.level,
        ranks: [abilities.q, abilities.w, abilities.e, abilities.r].map(|a| a.ability_level),
        creep_score: me.scores.creep_score,
        deaths: me.scores.deaths,
        items: me.items.iter().map(|i| i.item_id).collect(),
        players,
    })
}

fn champion(player: &RawPlayer) -> Option<String> {
    Some(player.raw_champion_name.strip_prefix(CHAMPION_PREFIX)?.to_owned())
}

fn role(position: &str) -> Option<Role> {
    match position {
        "TOP" => Some(Role::Top),
        "JUNGLE" => Some(Role::Jungle),
        "MIDDLE" => Some(Role::Middle),
        "BOTTOM" => Some(Role::Bottom),
        "UTILITY" => Some(Role::Utility),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Snapshots from a recorded ranked game, trimmed to the fields read here.
    fn fixture(name: &str) -> Value {
        let path = format!("{}/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    #[test]
    fn reads_the_local_player_ten_minutes_in() {
        let game = parse(&fixture("mid")).unwrap();

        assert_eq!(game.champion, "Viego");
        assert_eq!(game.position, Some(Role::Jungle));
        assert_eq!(game.level, 7);
        assert_eq!(game.ranks, [4, 1, 1, 1]);
        assert_eq!(game.rank(Ability::Q), 4);
        assert_eq!(game.creep_score, 60);
        assert_eq!(game.deaths, 1);
        assert!(game.items.contains(&6690));
        assert!((game.cs_per_minute() - 6.0).abs() < 0.01, "{}", game.cs_per_minute());
    }

    #[test]
    fn ranks_add_up_to_the_level_across_the_game() {
        for name in ["early", "mid", "late"] {
            let game = parse(&fixture(name)).unwrap();
            assert_eq!(game.ranks.iter().sum::<u8>(), game.level, "{name}");
        }
    }

    #[test]
    fn cs_per_minute_waits_for_the_first_minute() {
        let mut game = parse(&fixture("early")).unwrap();
        game.game_time = 30.0;
        assert!(game.cs_per_minute().abs() < f64::EPSILON);
    }

    #[test]
    fn lists_every_player_from_the_loading_screen_on_with_the_local_team_first() {
        let game = parse(&fixture("loading")).unwrap();

        assert!(game.game_time < 1.0, "the loading screen");
        let line = |p: &LivePlayer| {
            let id = p.riot_id.as_ref().map_or("bot", |id| id.game_name.as_str()).to_owned();
            (id, p.champion.clone(), p.position, p.ally, p.is_me)
        };
        let lines: Vec<_> = game.players.iter().map(line).collect();
        assert_eq!(lines.len(), 10);
        assert_eq!(lines[1], ("Myself".into(), "Viego".into(), Some(Role::Jungle), true, true));
        assert_eq!(lines[5], ("Player1".into(), "Pantheon".into(), Some(Role::Top), false, false));
        assert!(lines[..5].iter().all(|l| l.3) && lines[5..].iter().all(|l| !l.3));
        assert_eq!(game.players[0].riot_id.as_ref().unwrap().tag_line, "RIFT");
        let champions = |g: &LiveGame| g.players.iter().map(|p| p.champion.clone()).collect::<Vec<_>>();
        assert_eq!(champions(&game), champions(&parse(&fixture("mid")).unwrap()), "the same order all game");
    }

    #[test]
    fn bots_have_no_riot_id() {
        let mut data = fixture("loading");
        data["allPlayers"][0]["isBot"] = true.into();
        let game = parse(&data).unwrap();
        assert_eq!(game.players.iter().filter(|p| p.riot_id.is_none()).count(), 1);
    }

    #[test]
    fn not_a_game_is_none() {
        assert_eq!(parse(&serde_json::json!({ "errorCode": "RESOURCE_NOT_FOUND", "httpStatus": 404 })), None);
        let mut spectating = fixture("mid");
        spectating["activePlayer"]["riotId"] = "someone else".into();
        assert_eq!(parse(&spectating), None);
    }
}

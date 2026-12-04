//! The game client's Live Client Data API on `https://127.0.0.1:2999`, which answers only while a
//! game runs. Reads what the overlay needs about the local player.

use rift_types::{Ability, Role};
use serde::Deserialize;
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
    pub items: Vec<u32>,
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
    raw_champion_name: String,
    #[serde(default)]
    position: String,
    scores: RawScores,
    items: Vec<RawItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawScores {
    creep_score: u32,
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
    let me = raw.all_players.into_iter().find(|p| p.riot_id == raw.active_player.riot_id)?;
    let abilities = raw.active_player.abilities;
    Some(LiveGame {
        game_time: raw.game_data.game_time,
        champion: me.raw_champion_name.strip_prefix(CHAMPION_PREFIX)?.to_owned(),
        position: match me.position.as_str() {
            "TOP" => Some(Role::Top),
            "JUNGLE" => Some(Role::Jungle),
            "MIDDLE" => Some(Role::Middle),
            "BOTTOM" => Some(Role::Bottom),
            "UTILITY" => Some(Role::Utility),
            _ => None,
        },
        level: raw.active_player.level,
        ranks: [abilities.q, abilities.w, abilities.e, abilities.r].map(|a| a.ability_level),
        creep_score: me.scores.creep_score,
        items: me.items.into_iter().map(|i| i.item_id).collect(),
    })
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
    fn not_a_game_is_none() {
        assert_eq!(parse(&serde_json::json!({ "errorCode": "RESOURCE_NOT_FOUND", "httpStatus": 404 })), None);
        let mut spectating = fixture("mid");
        spectating["activePlayer"]["riotId"] = "someone else".into();
        assert_eq!(parse(&spectating), None);
    }
}

//! The client's end-of-game stats: both teams' lines as its end-of-game screen shows every player,
//! read once the client reaches that screen.
//!
//! The block's shape comes from the client's own schema as published for patch 16.21; the stat
//! names in each player's `stats` are the client's own (`CHAMPIONS_KILLED`, `GOLD_EARNED`, ...).
//! Neither has yet been checked against a recording.

use std::time::Duration;

use crit_types::{ChampionId, RiotId};
use serde::Deserialize;
use serde_json::{Map, Value};

use crate::import::{Error, Rest};
use crate::scoreboard::{self, Line, Team, Teams, role};

pub const STATS_URI: &str = "/lol-end-of-game/v1/eog-stats-block";
const PHASE_URI: &str = "/lol-gameflow/v1/gameflow-phase";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Raw {
    teams: Vec<RawTeam>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTeam {
    /// 100 for blue, 200 for red.
    #[serde(default)]
    team_id: u16,
    is_winning_team: bool,
    players: Vec<RawPlayer>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPlayer {
    champion_id: u32,
    #[serde(default)]
    bot_player: bool,
    #[serde(default)]
    riot_id_game_name: String,
    #[serde(default)]
    riot_id_tag_line: String,
    #[serde(default)]
    is_local_player: bool,
    /// Six slots and the trinket.
    #[serde(default)]
    items: Vec<u32>,
    #[serde(rename = "spell1Id", default)]
    spell1_id: u32,
    #[serde(rename = "spell2Id", default)]
    spell2_id: u32,
    #[serde(default)]
    detected_team_position: String,
    #[serde(default)]
    selected_position: String,
    #[serde(default)]
    skin_tile_path: String,
    #[serde(default)]
    skin_splash_path: String,
    stats: Map<String, Value>,
}

/// Waits up to `wait` for the client's end-of-game screen after game `game_id`, asking every
/// `poll`, and reads its stats there. `None` when the client moves on without showing them, or
/// `wait` runs out.
///
/// # Errors
/// When the client cannot be reached.
pub async fn wait_for_stats(rest: &Rest, game_id: u64, poll: Duration, wait: Duration) -> Result<Option<Value>, Error> {
    use reqwest::Method;

    let deadline = tokio::time::Instant::now() + wait;
    loop {
        let phase: String = rest.request(Method::GET, PHASE_URI).send().await?.error_for_status()?.json().await?;
        match phase.as_str() {
            "PreEndOfGame" | "EndOfGame" => {
                let response = rest.request(Method::GET, STATS_URI).send().await?;
                if response.status().is_success() {
                    let stats: Value = response.json().await?;
                    // Until this game's stats arrive, the client may still hold the last game's.
                    if stats.get("gameId").and_then(Value::as_u64) == Some(game_id) {
                        return Ok(Some(stats));
                    }
                }
            }
            "InProgress" | "WaitingForStats" => {}
            _ => return Ok(None),
        }
        if tokio::time::Instant::now() >= deadline {
            return Ok(None);
        }
        tokio::time::sleep(poll).await;
    }
}

/// Both teams from an end-of-game stats block, blue side first, each from top to support, with
/// champions named by `slug`. `None` for a block of another shape, or naming a champion `slug`
/// does not know.
#[must_use]
pub fn teams(stats: &Value, slug: impl Fn(ChampionId) -> Option<String>) -> Option<Teams> {
    let mut raw = Raw::deserialize(stats).ok()?;
    raw.teams.sort_by_key(|t| t.team_id);
    let [blue, red] = <[RawTeam; 2]>::try_from(raw.teams).ok()?;
    let team = |team: RawTeam| {
        let mut players = team.players.iter().map(|p| line(p, &slug)).collect::<Option<Vec<_>>>()?;
        scoreboard::by_role(&mut players);
        Some(Team { won: Some(team.is_winning_team), players })
    };
    Some([team(blue)?, team(red)?])
}

fn line(player: &RawPlayer, slug: impl Fn(ChampionId) -> Option<String>) -> Option<Line> {
    let stat = |key: &str| match player.stats.get(key)? {
        Value::Number(n) => n.as_u64().and_then(|n| u32::try_from(n).ok()),
        Value::String(s) => s.parse().ok(),
        _ => None,
    };
    let count = |key: &str| stat(key).map(|n| u16::try_from(n).unwrap_or(u16::MAX));
    let mut items = [0; 7];
    for (slot, &item) in items.iter_mut().zip(&player.items) {
        *slot = item;
    }
    let named = !player.bot_player && !player.riot_id_game_name.is_empty() && !player.riot_id_tag_line.is_empty();
    let spells = [player.spell1_id, player.spell2_id];
    Some(Line {
        riot_id: named
            .then(|| RiotId { game_name: player.riot_id_game_name.clone(), tag_line: player.riot_id_tag_line.clone() }),
        champion: slug(ChampionId(player.champion_id))?,
        role: role(&player.detected_team_position).or_else(|| role(&player.selected_position)),
        level: u8::try_from(stat("LEVEL")?).ok()?,
        // The block leaves out a count nobody scored: a player without a death has no `NUM_DEATHS`.
        kills: count("CHAMPIONS_KILLED").unwrap_or(0),
        deaths: count("NUM_DEATHS").unwrap_or(0),
        assists: count("ASSISTS").unwrap_or(0),
        cs: stat("MINIONS_KILLED").unwrap_or(0) + stat("NEUTRAL_MINIONS_KILLED").unwrap_or(0),
        gold: stat("GOLD_EARNED"),
        damage: stat("TOTAL_DAMAGE_DEALT_TO_CHAMPIONS"),
        damage_taken: stat("TOTAL_DAMAGE_TAKEN"),
        damage_turrets: stat("TOTAL_DAMAGE_DEALT_TO_TURRETS"),
        damage_objectives: stat("TOTAL_DAMAGE_DEALT_TO_OBJECTIVES"),
        vision: stat("VISION_SCORE"),
        wards_placed: stat("WARD_PLACED"),
        wards_killed: stat("WARD_KILLED"),
        items,
        spells: (spells != [0, 0]).then_some(spells),
        skin: skin_in(&player.skin_tile_path, player.champion_id)
            .or_else(|| skin_in(&player.skin_splash_path, player.champion_id)),
        me: player.is_local_player,
    })
}

/// The skin an art path shows: `.../champion-tiles/103/103014.jpg` and `.../Skins/Skin14/...` are
/// 14 for Ahri (103), and `.../Skins/Base/...` is 0.
fn skin_in(path: &str, champion: u32) -> Option<u16> {
    path.split('/').find_map(|segment| {
        let stem = segment.split('.').next().unwrap_or(segment).to_ascii_lowercase();
        if stem == "base" {
            return Some(0);
        }
        if let Some(number) = stem.strip_prefix("skin") {
            return number.parse().ok();
        }
        let id: u32 = stem.parse().ok()?;
        if id / 1000 == champion { u16::try_from(id % 1000).ok() } else { None }
    })
}

#[cfg(test)]
mod tests {
    use crit_types::Role;
    use serde_json::json;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    const SLUGS: [(u32, &str); 4] = [(103, "Ahri"), (62, "MonkeyKing"), (222, "Jinx"), (412, "Thresh")];

    fn slug(id: ChampionId) -> Option<String> {
        SLUGS.iter().find(|(key, _)| *key == id.0).map(|(_, slug)| (*slug).to_owned())
    }

    fn player(champion: u32, position: &str, name: &str, stats: &Value) -> Value {
        json!({
            "championId": champion, "championName": "Display Name", "botPlayer": false,
            "riotIdGameName": name, "riotIdTagLine": "EUW", "puuid": "someone", "isLocalPlayer": false,
            "items": [3089, 3020, 0, 0, 0, 0, 3340], "spell1Id": 4, "spell2Id": 14,
            "detectedTeamPosition": position, "selectedPosition": "", "level": 412,
            "skinTilePath": format!("/lol-game-data/assets/v1/champion-tiles/{champion}/{champion}000.jpg"),
            "stats": stats,
        })
    }

    fn stats(kills: u32, deaths: u32) -> Value {
        json!({
            "CHAMPIONS_KILLED": kills, "NUM_DEATHS": deaths, "ASSISTS": 9, "LEVEL": 16,
            "MINIONS_KILLED": 180, "NEUTRAL_MINIONS_KILLED": 24, "GOLD_EARNED": 12_345,
            "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS": 23_874, "TOTAL_DAMAGE_TAKEN": 18_220,
            "TOTAL_DAMAGE_DEALT_TO_TURRETS": 4_210, "TOTAL_DAMAGE_DEALT_TO_OBJECTIVES": 9_650, "VISION_SCORE": 21,
            "WARD_PLACED": 11, "WARD_KILLED": 3,
        })
    }

    /// A ranked game Ahri won on red: Wukong top and a bot Thresh on blue, Ahri and Jinx on red.
    fn block() -> Value {
        let mut ahri = player(103, "MIDDLE", "Caps", &stats(5, 2));
        ahri["isLocalPlayer"] = true.into();
        ahri["skinTilePath"] = "/lol-game-data/assets/v1/champion-tiles/103/103014.jpg".into();
        let mut thresh = player(412, "UTILITY", "", &stats(0, 4));
        thresh["botPlayer"] = true.into();
        thresh["riotIdTagLine"] = "".into();
        json!({
            "gameId": 7_200_000_014_u64, "gameLength": 1694, "queueType": "RANKED_SOLO_5x5",
            "multiUserChatPassword": "secret", "localPlayer": ahri.clone(),
            "teams": [
                { "teamId": 200, "isWinningTeam": true, "isPlayerTeam": true, "stats": {},
                  "players": [player(222, "BOTTOM", "Rekkles", &stats(7, 3)), ahri] },
                { "teamId": 100, "isWinningTeam": false, "isPlayerTeam": false, "stats": {},
                  "players": [thresh, player(62, "TOP", "Someone", &stats(1, 5))] }
            ]
        })
    }

    #[test]
    fn reads_both_teams_blue_side_first_from_top_to_support() {
        let [blue, red] = teams(&block(), slug).unwrap();
        assert_eq!((blue.won, red.won), (Some(false), Some(true)));
        let lines = |t: &Team| t.players.iter().map(|p| (p.champion.clone(), p.role)).collect::<Vec<_>>();
        assert_eq!(lines(&blue), [("MonkeyKing".into(), Some(Role::Top)), ("Thresh".into(), Some(Role::Utility))]);
        assert_eq!(lines(&red), [("Ahri".into(), Some(Role::Middle)), ("Jinx".into(), Some(Role::Bottom))]);
        assert_eq!(
            red.players[0],
            Line {
                riot_id: Some(RiotId { game_name: "Caps".into(), tag_line: "EUW".into() }),
                champion: "Ahri".into(),
                role: Some(Role::Middle),
                level: 16,
                kills: 5,
                deaths: 2,
                assists: 9,
                cs: 204,
                gold: Some(12_345),
                damage: Some(23_874),
                damage_taken: Some(18_220),
                damage_turrets: Some(4_210),
                damage_objectives: Some(9_650),
                vision: Some(21),
                wards_placed: Some(11),
                wards_killed: Some(3),
                items: [3089, 3020, 0, 0, 0, 0, 3340],
                spells: Some([4, 14]),
                skin: Some(14),
                me: true,
            }
        );
        assert_eq!(blue.players[1].riot_id, None, "a bot has no Riot ID");
        assert_eq!(blue.players[0].skin, Some(0), "the default skin");
        assert!(!blue.players.iter().chain(&red.players[1..]).any(|p| p.me));
    }

    #[test]
    fn leaves_out_what_the_block_does_not_say() {
        let mut data = block();
        let ahri = &mut data["teams"][0]["players"][1];
        for key in
            ["GOLD_EARNED", "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS", "TOTAL_DAMAGE_TAKEN", "VISION_SCORE", "WARD_PLACED"]
        {
            ahri["stats"].as_object_mut().unwrap().remove(key);
        }
        ahri["spell1Id"] = 0.into();
        ahri["spell2Id"] = 0.into();
        ahri["items"] = json!([1055]);
        ahri["skinTilePath"] = "".into();
        ahri["detectedTeamPosition"] = "".into();
        ahri["selectedPosition"] = "middle".into();
        ahri["stats"]["CHAMPIONS_KILLED"] = "6".into();
        let line = &teams(&data, slug).unwrap()[1].players[0];
        assert_eq!((line.gold, line.damage, line.spells, line.skin), (None, None, None, None));
        assert_eq!((line.damage_taken, line.vision, line.wards_placed, line.wards_killed), (None, None, None, Some(3)));
        assert_eq!((line.items, line.role, line.kills), ([1055, 0, 0, 0, 0, 0, 0], Some(Role::Middle), 6));
    }

    #[test]
    fn a_count_the_block_leaves_out_is_a_zero() {
        let mut data = block();
        let stats = data["teams"][0]["players"][1]["stats"].as_object_mut().unwrap();
        for key in ["NUM_DEATHS", "ASSISTS", "NEUTRAL_MINIONS_KILLED"] {
            stats.remove(key);
        }
        let minions = stats["MINIONS_KILLED"].as_u64();
        let teams = teams(&data, slug).expect("the scoreboard still reads");
        let line = teams.iter().flat_map(|t| &t.players).find(|p| p.deaths == 0 && p.assists == 0).unwrap();
        assert_eq!(Some(u64::from(line.cs)), minions);
    }

    #[test]
    fn a_block_without_every_players_level_or_champion_or_both_teams_is_none() {
        let mut data = block();
        data["teams"][1]["players"][1]["stats"].as_object_mut().unwrap().remove("LEVEL");
        assert_eq!(teams(&data, slug), None, "a line without a level");
        let mut data = block();
        data["teams"][0]["players"][0]["championId"] = 950.into();
        assert_eq!(teams(&data, slug), None, "a champion the catalog lacks");
        let mut data = block();
        data["teams"].as_array_mut().unwrap().pop();
        assert_eq!(teams(&data, slug), None, "one team");
        assert_eq!(teams(&json!({ "errorCode": "RPC_ERROR" }), slug), None);
    }

    #[test]
    fn finds_the_skin_in_either_kind_of_art_path() {
        assert_eq!(skin_in("/lol-game-data/assets/v1/champion-splashes/1/1012.jpg", 1), Some(12));
        assert_eq!(
            skin_in("/lol-game-data/assets/ASSETS/Characters/Ahri/Skins/Skin86/Images/ahri_splash_tile_86.jpg", 103),
            Some(86)
        );
        assert_eq!(
            skin_in("/lol-game-data/assets/ASSETS/Characters/Ahri/Skins/Base/Images/ahri_splash_tile_0.jpg", 103),
            Some(0)
        );
        assert_eq!(skin_in("/lol-game-data/assets/v1/champion-tiles/62/62005.jpg", 103), None, "another champion's");
        assert_eq!(skin_in("", 103), None);
    }

    /// A client that walks through `phases`, one per ask, then stays on the last; its stats block
    /// answers `stats` from the end-of-game screen on.
    async fn client(phases: &[&str], stats: Option<Value>) -> (MockServer, Rest) {
        let server = MockServer::start().await;
        for (i, phase) in phases.iter().enumerate() {
            let mock = Mock::given(path(PHASE_URI)).respond_with(ResponseTemplate::new(200).set_body_json(phase));
            if i + 1 < phases.len() { mock.up_to_n_times(1).mount(&server).await } else { mock.mount(&server).await }
        }
        let answer = stats.map_or_else(|| ResponseTemplate::new(404), |s| ResponseTemplate::new(200).set_body_json(s));
        Mock::given(path(STATS_URI)).respond_with(answer).mount(&server).await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        (server, rest)
    }

    const POLL: Duration = Duration::from_millis(1);

    #[tokio::test]
    async fn waits_for_the_end_of_game_screen_then_reads_its_stats() {
        let (server, rest) = client(&["InProgress", "WaitingForStats", "PreEndOfGame"], Some(block())).await;
        let stats = wait_for_stats(&rest, 7_200_000_014, POLL, Duration::from_secs(5)).await.unwrap();
        assert_eq!(stats, Some(block()));
        let asked = server.received_requests().await.unwrap();
        assert_eq!(asked.iter().filter(|r| r.url.path() == STATS_URI).count(), 1, "read once, on that screen");
    }

    #[tokio::test]
    async fn gives_up_when_the_client_moves_on_or_holds_another_games_stats() {
        let (_server, rest) = client(&["WaitingForStats", "Lobby"], Some(block())).await;
        assert_eq!(wait_for_stats(&rest, 7_200_000_014, POLL, Duration::from_secs(5)).await.unwrap(), None);

        let (_server, rest) = client(&["EndOfGame"], Some(block())).await;
        let wait = Duration::from_millis(30);
        assert_eq!(wait_for_stats(&rest, 7_200_000_015, POLL, wait).await.unwrap(), None, "the last game's");

        let (_server, rest) = client(&["EndOfGame"], None).await;
        assert_eq!(wait_for_stats(&rest, 7_200_000_014, POLL, wait).await.unwrap(), None, "never answered");

        let gone = Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap();
        assert!(wait_for_stats(&gone, 1, POLL, wait).await.is_err(), "no client");
    }
}

//! The client's own match history: the player's latest games, and both teams of a past game, as
//! Riot's match history keeps them, read through the client, so neither needs the Rift server or
//! the end-of-game screen.
//!
//! The shapes come from the client's schema for patch 16.21 (`LolMatchHistoryMatchHistoryList`,
//! whose games are `LolMatchHistoryMatchHistoryGame`) and have not yet been checked against a
//! recording.

use std::cmp::Reverse;

use rift_types::{ChampionId, MatchSummary, Region, RiotId, Role};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::import::{Error, Rest};
use crate::scoreboard::{self, Line, Team, Teams};

/// Where the client answers game `game_id` of its match history.
#[must_use]
pub fn uri(game_id: u64) -> String {
    format!("/lol-match-history/v1/games/{game_id}")
}

/// Where the client lists the signed-in player's latest games: the page its own match history shows.
pub const LATEST_URI: &str = "/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=20";

/// The client's list of the player's games, each holding only the player's own line.
#[derive(Deserialize)]
struct RawList {
    games: RawGames,
}

#[derive(Deserialize)]
struct RawGames {
    #[serde(default)]
    games: Vec<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawListed {
    game_id: u64,
    platform_id: String,
    /// When the game started, in Unix milliseconds.
    game_creation: i64,
    /// In seconds.
    game_duration: u32,
    queue_id: u16,
    #[serde(default)]
    map_id: u16,
    #[serde(default)]
    game_type: String,
    participants: Vec<RawParticipant>,
    #[serde(default)]
    participant_identities: Vec<RawIdentity>,
}

/// The only map whose games have roles.
const SUMMONERS_RIFT: u16 = 11;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Raw {
    participants: Vec<RawParticipant>,
    #[serde(default)]
    participant_identities: Vec<RawIdentity>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawParticipant {
    participant_id: u32,
    /// 100 for blue, 200 for red.
    team_id: u16,
    champion_id: u32,
    #[serde(default)]
    spell1_id: u32,
    #[serde(default)]
    spell2_id: u32,
    stats: RawStats,
    #[serde(default)]
    timeline: RawTimeline,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawStats {
    win: bool,
    champ_level: u8,
    kills: u16,
    deaths: u16,
    assists: u16,
    total_minions_killed: u32,
    neutral_minions_killed: u32,
    gold_earned: Option<u32>,
    total_damage_dealt_to_champions: Option<u32>,
    total_damage_taken: Option<u32>,
    damage_dealt_to_turrets: Option<u32>,
    damage_dealt_to_objectives: Option<u32>,
    vision_score: Option<u32>,
    wards_placed: Option<u32>,
    wards_killed: Option<u32>,
    #[serde(default)]
    item0: u32,
    #[serde(default)]
    item1: u32,
    #[serde(default)]
    item2: u32,
    #[serde(default)]
    item3: u32,
    #[serde(default)]
    item4: u32,
    #[serde(default)]
    item5: u32,
    #[serde(default)]
    item6: u32,
    /// A remake: surrendered early, before the game counted.
    #[serde(default)]
    game_ended_in_early_surrender: bool,
}

/// Where the history places a player: `lane` such as `MIDDLE` or `BOTTOM`, and `role` such as
/// `SOLO` or `DUO_SUPPORT`, read from how they played rather than what they picked.
#[derive(Deserialize, Default)]
struct RawTimeline {
    #[serde(default)]
    lane: String,
    #[serde(default)]
    role: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawIdentity {
    participant_id: u32,
    player: RawPlayer,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPlayer {
    #[serde(default)]
    puuid: String,
    #[serde(default)]
    game_name: String,
    #[serde(default)]
    tag_line: String,
}

/// One player on the signed-in player's side of a past game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sided {
    pub puuid: String,
    /// The game name of their Riot ID, as the history had it.
    pub name: String,
    pub champion: ChampionId,
    pub role: Option<Role>,
}

/// The signed-in player's side of a past game: who they played it with, and how it went.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Side {
    pub game_id: u64,
    /// Unix time in milliseconds; 0 when the history does not say.
    pub started_at: i64,
    pub won: bool,
    /// Ended by an early surrender before the game counted.
    pub remake: bool,
    pub me: Sided,
    /// The teammates the history names. A bot, or a player it does not name, is left out.
    pub with: Vec<Sided>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSided {
    game_id: u64,
    #[serde(default)]
    game_creation: i64,
    #[serde(default)]
    game_type: String,
    participants: Vec<RawParticipant>,
    #[serde(default)]
    participant_identities: Vec<RawIdentity>,
}

/// The side of `game`, as the client's match history answers one, that the player `puuid` was
/// on. `None` for a custom game, a game of another shape, or one the player is not named in.
#[must_use]
pub fn side(game: &Value, puuid: &str) -> Option<Side> {
    let raw = RawSided::deserialize(game).ok()?;
    if raw.game_type == "CUSTOM_GAME" || puuid.is_empty() {
        return None;
    }
    let sided = |p: &RawParticipant| {
        let player = &raw.participant_identities.iter().find(|i| i.participant_id == p.participant_id)?.player;
        (!player.puuid.is_empty()).then(|| Sided {
            puuid: player.puuid.clone(),
            name: player.game_name.clone(),
            champion: ChampionId(p.champion_id),
            role: role(&p.timeline),
        })
    };
    let mine = raw.participants.iter().find(|p| sided(p).is_some_and(|s| s.puuid == puuid))?;
    let with = raw
        .participants
        .iter()
        .filter(|p| p.team_id == mine.team_id && p.participant_id != mine.participant_id)
        .filter_map(sided)
        .collect();
    Some(Side {
        game_id: raw.game_id,
        started_at: raw.game_creation,
        won: mine.stats.win,
        remake: mine.stats.game_ended_in_early_surrender,
        me: sided(mine)?,
        with,
    })
}

/// The player `puuid` and the enemy who played their role in `game`, as the client's match
/// history answers one. `None` for a custom game, a game without roles, or when the history does
/// not name the enemy.
#[must_use]
pub fn laners(game: &Value, puuid: &str) -> Option<(Sided, Sided)> {
    let raw = RawSided::deserialize(game).ok()?;
    if raw.game_type == "CUSTOM_GAME" || puuid.is_empty() {
        return None;
    }
    let player = |p: &RawParticipant| {
        raw.participant_identities.iter().find(|i| i.participant_id == p.participant_id).map(|i| &i.player)
    };
    let sided = |p: &RawParticipant| {
        let player = player(p)?;
        Some(Sided {
            puuid: player.puuid.clone(),
            name: player.game_name.clone(),
            champion: ChampionId(p.champion_id),
            role: role(&p.timeline),
        })
    };
    let mine = raw.participants.iter().find(|p| player(p).is_some_and(|id| id.puuid == puuid))?;
    let lane = role(&mine.timeline)?;
    let theirs = raw.participants.iter().find(|p| p.team_id != mine.team_id && role(&p.timeline) == Some(lane))?;
    let theirs = sided(theirs).filter(|s| !s.puuid.is_empty())?;
    Some((sided(mine)?, theirs))
}

/// The ids of the games in a list the client answered.
#[must_use]
pub fn listed_ids(list: &Value) -> Vec<u64> {
    let Ok(list) = RawList::deserialize(list) else { return Vec::new() };
    list.games.games.iter().filter_map(|g| g.get("gameId")?.as_u64()).collect()
}

/// Game `game_id` from the client's match history. `None` when the history does not have it,
/// as for a game it has not filed yet.
///
/// # Errors
/// When the client cannot be reached.
pub async fn game(rest: &Rest, game_id: u64) -> Result<Option<Value>, Error> {
    let response = rest.request(reqwest::Method::GET, &uri(game_id)).send().await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    Ok(Some(response.json().await?))
}

/// The signed-in player's latest games as the client's match history lists them.
///
/// # Errors
/// When the client cannot be reached or does not answer.
pub async fn latest(rest: &Rest) -> Result<Value, Error> {
    Ok(rest.request(reqwest::Method::GET, LATEST_URI).send().await?.error_for_status()?.json().await?)
}

/// The player's games in a list the client answered, newest first, each as Riot's list of a
/// player's games gives it: their own line, with a match-v5 id. `puuid` picks the player out where
/// a game names more than one. Custom games are left out, as Riot's list leaves them out, and so is
/// a game of another shape or on a platform Rift does not know.
#[must_use]
pub fn summaries(list: &Value, puuid: &str) -> Vec<MatchSummary> {
    let Ok(list) = RawList::deserialize(list) else { return Vec::new() };
    let mut games: Vec<MatchSummary> =
        list.games.games.iter().filter_map(|g| summary(&RawListed::deserialize(g).ok()?, puuid)).collect();
    games.sort_by_key(|g| Reverse(g.started_at));
    games
}

fn summary(game: &RawListed, puuid: &str) -> Option<MatchSummary> {
    if game.game_type == "CUSTOM_GAME" {
        return None;
    }
    let region: Region = serde_json::from_value(game.platform_id.to_uppercase().into()).ok()?;
    let named = game.participant_identities.iter().find(|i| !puuid.is_empty() && i.player.puuid == puuid);
    let p = match (named, game.participants.as_slice()) {
        (Some(id), all) => all.iter().find(|p| p.participant_id == id.participant_id)?,
        (None, [only]) => only,
        (None, _) => return None,
    };
    let s = &p.stats;
    Some(MatchSummary {
        id: format!("{}_{}", region.as_str(), game.game_id),
        queue_id: game.queue_id,
        started_at: game.game_creation,
        duration_seconds: game.game_duration,
        champion: ChampionId(p.champion_id),
        role: if game.map_id == SUMMONERS_RIFT { role(&p.timeline) } else { None },
        win: s.win,
        remake: s.game_ended_in_early_surrender,
        kills: s.kills,
        deaths: s.deaths,
        assists: s.assists,
        creep_score: s.total_minions_killed + s.neutral_minions_killed,
        items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6],
        summoner_spells: [p.spell1_id, p.spell2_id],
    })
}

/// Both teams of a game from the client's match history, blue side first, each from top to
/// support as far as the history can place them, champions named by `slug`. `me(puuid, champion)`
/// picks out the local player. `None` for a game of another shape, or naming a champion `slug` does
/// not know.
#[must_use]
pub fn teams(
    game: &Value,
    slug: impl Fn(ChampionId) -> Option<String>,
    me: impl Fn(&str, &str) -> bool,
) -> Option<Teams> {
    let raw = Raw::deserialize(game).ok()?;
    let player = |id: u32| raw.participant_identities.iter().find(|i| i.participant_id == id).map(|i| &i.player);
    let lines = raw
        .participants
        .iter()
        .map(|p| Some((p.team_id, p.stats.win, line(p, player(p.participant_id), &slug, &me)?)))
        .collect::<Option<Vec<_>>>()?;
    let team = |side: u16| {
        let mut players: Vec<Line> = lines.iter().filter(|(t, ..)| *t == side).map(|(.., l)| l.clone()).collect();
        let won = lines.iter().find(|(t, ..)| *t == side).map(|(_, won, _)| *won)?;
        scoreboard::by_role(&mut players);
        Some(Team { won: Some(won), players })
    };
    Some([team(100)?, team(200)?])
}

fn line(
    p: &RawParticipant,
    player: Option<&RawPlayer>,
    slug: impl Fn(ChampionId) -> Option<String>,
    me: impl Fn(&str, &str) -> bool,
) -> Option<Line> {
    let champion = slug(ChampionId(p.champion_id))?;
    let riot_id = player
        .filter(|id| !id.game_name.is_empty() && !id.tag_line.is_empty())
        .map(|id| RiotId { game_name: id.game_name.clone(), tag_line: id.tag_line.clone() });
    let s = &p.stats;
    let spells = [p.spell1_id, p.spell2_id];
    Some(Line {
        me: me(player.map_or("", |id| id.puuid.as_str()), &champion),
        riot_id,
        champion,
        role: role(&p.timeline),
        level: s.champ_level,
        kills: s.kills,
        deaths: s.deaths,
        assists: s.assists,
        cs: s.total_minions_killed + s.neutral_minions_killed,
        gold: s.gold_earned,
        damage: s.total_damage_dealt_to_champions,
        damage_taken: s.total_damage_taken,
        damage_turrets: s.damage_dealt_to_turrets,
        damage_objectives: s.damage_dealt_to_objectives,
        vision: s.vision_score,
        wards_placed: s.wards_placed,
        wards_killed: s.wards_killed,
        items: [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5, s.item6],
        spells: (spells != [0, 0]).then_some(spells),
        // The history keeps no skins.
        skin: None,
    })
}

/// The role the history's lane and role point to; `None` where it could not place the player.
fn role(timeline: &RawTimeline) -> Option<Role> {
    match timeline.lane.to_ascii_uppercase().as_str() {
        "TOP" => Some(Role::Top),
        "JUNGLE" => Some(Role::Jungle),
        "MIDDLE" | "MID" => Some(Role::Middle),
        "BOTTOM" | "BOT" if timeline.role.to_ascii_uppercase().contains("SUPPORT") => Some(Role::Utility),
        "BOTTOM" | "BOT" => Some(Role::Bottom),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::{path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    /// A game as the client's list holds it, with the player's line alone: Caps's Ahri, mid on red, won.
    fn listed(game_id: u64, created: i64) -> Value {
        json!({
            "gameId": game_id, "platformId": "EUW1", "gameCreation": created,
            "gameCreationDate": "2026-12-09T18:00:00.000Z", "gameDuration": 1694, "queueId": 420, "mapId": 11,
            "seasonId": 0, "gameVersion": "16.23.1", "gameMode": "CLASSIC", "gameType": "MATCHED_GAME",
            "endOfGameResult": "GameComplete",
            "participants": [participant(4, 200, 103, "MIDDLE", "SOLO")],
            "participantIdentities": [identity(4, "puuid-caps", "Caps")],
            "teams": []
        })
    }

    fn list(games: &[Value]) -> Value {
        json!({ "platformId": "EUW1", "accountId": 7, "games": {
            "gameIndexBegin": 0, "gameIndexEnd": 19, "gameBeginDate": "", "gameEndDate": "",
            "gameCount": games.len(), "games": games
        } })
    }

    fn ids(games: &[MatchSummary]) -> Vec<String> {
        games.iter().map(|g| g.id.clone()).collect()
    }

    #[test]
    fn reads_each_listed_game_as_the_players_own_line_newest_first() {
        let games = summaries(&list(&[listed(7_200_000_007, 1_000), listed(7_200_000_014, 2_000)]), "puuid-caps");
        assert_eq!(ids(&games), ["EUW1_7200000014", "EUW1_7200000007"]);
        assert_eq!(
            games[0],
            MatchSummary {
                id: "EUW1_7200000014".into(),
                queue_id: 420,
                started_at: 2_000,
                duration_seconds: 1694,
                champion: ChampionId(103),
                role: Some(Role::Middle),
                win: true,
                remake: false,
                kills: 5,
                deaths: 2,
                assists: 9,
                creep_score: 204,
                items: [3089, 3020, 0, 0, 0, 0, 3340],
                summoner_spells: [4, 14],
            }
        );
    }

    #[test]
    fn finds_the_player_by_puuid_in_a_game_that_names_everyone() {
        let mut everyone = listed(1, 1);
        everyone["participants"] = history()["participants"].clone();
        everyone["participantIdentities"] = history()["participantIdentities"].clone();
        let games = summaries(&list(&[everyone.clone()]), "puuid-someone");
        assert_eq!(games.iter().map(|g| (g.champion, g.role)).collect::<Vec<_>>(), [(ChampionId(62), Some(Role::Top))]);
        assert_eq!(summaries(&list(&[everyone]), "puuid-unknown"), [], "no line of the player's");
        assert_eq!(ids(&summaries(&list(&[listed(2, 2)]), "")), ["EUW1_2"], "a game with one line is theirs");
    }

    #[test]
    fn leaves_roles_to_summoners_rift_and_marks_a_remake() {
        let mut aram = listed(1, 2);
        aram["mapId"] = 12.into();
        aram["queueId"] = 450.into();
        let mut remake = listed(2, 1);
        remake["participants"][0]["stats"]["gameEndedInEarlySurrender"] = true.into();
        let games = summaries(&list(&[aram, remake]), "puuid-caps");
        assert_eq!(
            games.iter().map(|g| (g.queue_id, g.role, g.remake)).collect::<Vec<_>>(),
            [(450, None, false), (420, Some(Role::Middle), true)]
        );
    }

    #[test]
    fn leaves_out_custom_games_and_games_it_cannot_read() {
        let mut custom = listed(1, 1);
        custom["gameType"] = "CUSTOM_GAME".into();
        let mut pbe = listed(2, 2);
        pbe["platformId"] = "PBE1".into();
        let mut broken = listed(3, 3);
        broken.as_object_mut().unwrap().remove("gameCreation");
        let games = summaries(&list(&[custom, pbe, broken, listed(4, 4)]), "puuid-caps");
        assert_eq!(ids(&games), ["EUW1_4"]);
        assert_eq!(summaries(&json!({ "errorCode": "RPC_ERROR" }), "puuid-caps"), []);
    }

    #[tokio::test]
    async fn asks_the_client_for_the_page_of_latest_games_its_history_shows() {
        let server = MockServer::start().await;
        Mock::given(path("/lol-match-history/v1/products/lol/current-summoner/matches"))
            .and(query_param("begIndex", "0"))
            .and(query_param("endIndex", "20"))
            .respond_with(ResponseTemplate::new(200).set_body_json(list(&[listed(1, 1)])))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        assert_eq!(latest(&rest).await.unwrap(), list(&[listed(1, 1)]));

        let refusing = MockServer::start().await;
        assert!(latest(&Rest::new(refusing.uri(), "Basic x".into()).unwrap()).await.is_err(), "an error answer");
        let gone = Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap();
        assert!(latest(&gone).await.is_err(), "no client");
    }

    const SLUGS: [(u32, &str); 4] = [(103, "Ahri"), (62, "MonkeyKing"), (222, "Jinx"), (412, "Thresh")];

    fn slug(id: ChampionId) -> Option<String> {
        SLUGS.iter().find(|(key, _)| *key == id.0).map(|(_, slug)| (*slug).to_owned())
    }

    fn participant(id: u32, team: u16, champion: u32, lane: &str, role: &str) -> Value {
        json!({
            "participantId": id, "teamId": team, "championId": champion, "spell1Id": 4, "spell2Id": 14,
            "highestAchievedSeasonTier": "EMERALD",
            "stats": {
                "win": team == 200, "champLevel": 16, "kills": 5, "deaths": 2, "assists": 9,
                "totalMinionsKilled": 180, "neutralMinionsKilled": 24, "goldEarned": 12_345,
                "totalDamageDealtToChampions": 23_874, "totalDamageTaken": 18_220, "visionScore": 21,
                "wardsPlaced": 11, "wardsKilled": 3, "item0": 3089, "item1": 3020, "item2": 0, "item3": 0,
                "item4": 0, "item5": 0, "item6": 3340, "pentaKills": 0
            },
            "timeline": { "participantId": id, "lane": lane, "role": role }
        })
    }

    fn identity(id: u32, puuid: &str, name: &str) -> Value {
        json!({ "participantId": id, "player": {
            "puuid": puuid, "gameName": name, "tagLine": if name.is_empty() { "" } else { "EUW" },
            "summonerName": "", "accountId": 7, "summonerId": 8, "platformId": "EUW1", "profileIcon": 1
        } })
    }

    /// A ranked game Ahri won on red: Wukong top and a bot Thresh on blue, Jinx and Ahri on red.
    fn history() -> Value {
        json!({
            "gameId": 7_200_000_014_u64, "gameDuration": 1694, "queueId": 420,
            "participants": [
                participant(1, 100, 412, "BOTTOM", "DUO_SUPPORT"),
                participant(2, 100, 62, "TOP", "SOLO"),
                participant(3, 200, 222, "BOTTOM", "DUO_CARRY"),
                participant(4, 200, 103, "MIDDLE", "SOLO"),
            ],
            "participantIdentities": [
                identity(1, "", ""),
                identity(2, "puuid-someone", "Someone"),
                identity(3, "puuid-rekkles", "Rekkles"),
                identity(4, "puuid-caps", "Caps"),
            ],
            "teams": [{ "teamId": 100, "win": "Fail" }, { "teamId": 200, "win": "Win" }]
        })
    }

    #[test]
    fn reads_both_teams_blue_side_first_with_every_number_the_history_keeps() {
        let [blue, red] = teams(&history(), slug, |puuid, _| puuid == "puuid-caps").unwrap();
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
                damage_turrets: None,
                damage_objectives: None,
                vision: Some(21),
                wards_placed: Some(11),
                wards_killed: Some(3),
                items: [3089, 3020, 0, 0, 0, 0, 3340],
                spells: Some([4, 14]),
                skin: None,
                me: true,
            }
        );
        assert_eq!(blue.players[1].riot_id, None, "a bot has no Riot ID");
        assert_eq!(blue.players.iter().chain(&red.players).filter(|p| p.me).count(), 1);
    }

    #[test]
    fn finds_the_player_by_champion_when_the_record_knows_no_puuid() {
        let [blue, red] = teams(&history(), slug, |_, champion| champion == "Ahri").unwrap();
        assert!(red.players[0].me);
        assert!(!blue.players.iter().chain(&red.players[1..]).any(|p| p.me));
    }

    #[test]
    fn leaves_out_what_the_history_does_not_say() {
        let mut data = history();
        let ahri = &mut data["participants"][3];
        for key in ["goldEarned", "totalDamageDealtToChampions", "visionScore", "wardsPlaced", "item1"] {
            ahri["stats"].as_object_mut().unwrap().remove(key);
        }
        ahri["spell1Id"] = 0.into();
        ahri["spell2Id"] = 0.into();
        ahri.as_object_mut().unwrap().remove("timeline");
        data.as_object_mut().unwrap().remove("participantIdentities");
        let [_, red] = teams(&data, slug, |_, _| false).unwrap();
        let line = red.players.iter().find(|p| p.champion == "Ahri").unwrap();
        assert_eq!((line.gold, line.damage, line.vision, line.wards_placed), (None, None, None, None));
        assert_eq!((line.spells, line.role, line.riot_id.as_ref()), (None, None, None));
        assert_eq!(line.items, [3089, 0, 0, 0, 0, 0, 3340]);
        assert_eq!(red.players.last().map(|p| p.champion.as_str()), Some("Ahri"), "a line without a role goes last");
    }

    #[test]
    fn a_game_without_every_players_score_or_both_teams_is_none() {
        let mut data = history();
        data["participants"][1]["stats"].as_object_mut().unwrap().remove("deaths");
        assert_eq!(teams(&data, slug, |_, _| false), None, "a line without deaths");
        let mut data = history();
        data["participants"][0]["championId"] = 950.into();
        assert_eq!(teams(&data, slug, |_, _| false), None, "a champion the catalog lacks");
        let mut data = history();
        for p in data["participants"].as_array_mut().unwrap() {
            p["teamId"] = 100.into();
        }
        assert_eq!(teams(&data, slug, |_, _| false), None, "one team");
        assert_eq!(teams(&json!({ "errorCode": "RPC_ERROR" }), slug, |_, _| false), None);
    }

    #[test]
    fn places_each_lane_and_role_the_history_names() {
        let placed = |lane: &str, role: &str| super::role(&RawTimeline { lane: lane.into(), role: role.into() });
        assert_eq!(placed("MID", "SOLO"), Some(Role::Middle));
        assert_eq!(placed("BOT", "SUPPORT"), Some(Role::Utility));
        assert_eq!(placed("bottom", "carry"), Some(Role::Bottom));
        assert_eq!(placed("JUNGLE", "NONE"), Some(Role::Jungle));
        assert_eq!(placed("NONE", "DUO"), None);
    }

    #[test]
    fn reads_the_side_the_player_was_on_and_who_was_with_them() {
        let read = side(&history(), "puuid-caps").unwrap();
        assert_eq!((read.game_id, read.won, read.remake), (7_200_000_014, true, false));
        assert_eq!((read.me.champion, read.me.role), (ChampionId(103), Some(Role::Middle)));
        let with: Vec<_> = read.with.iter().map(|s| (s.puuid.as_str(), s.name.as_str(), s.champion, s.role)).collect();
        assert_eq!(with, [("puuid-rekkles", "Rekkles", ChampionId(222), Some(Role::Bottom))]);
        // The other side's player has one teammate the history does not name, who is left out.
        assert_eq!(side(&history(), "puuid-someone").unwrap().with, []);
        assert_eq!(side(&history(), "puuid-nobody"), None);
        let mut custom = history();
        custom["gameType"] = "CUSTOM_GAME".into();
        assert_eq!(side(&custom, "puuid-caps"), None);
    }

    #[test]
    fn finds_the_enemy_in_the_players_role() {
        // Jinx on red played bottom; the Thresh across is a player the history does not name.
        assert_eq!(laners(&history(), "puuid-rekkles"), None);
        let mut named = history();
        named["participantIdentities"][0] = identity(1, "puuid-support", "Support");
        named["participants"][0]["timeline"] = json!({ "lane": "BOTTOM", "role": "DUO_CARRY" });
        let (mine, theirs) = laners(&named, "puuid-rekkles").unwrap();
        assert_eq!(
            (mine.champion, theirs.champion, theirs.name.as_str()),
            (ChampionId(222), ChampionId(412), "Support")
        );
        assert_eq!(laners(&history(), "puuid-caps"), None, "no enemy played mid");
    }

    #[tokio::test]
    async fn asks_the_client_for_one_game_and_takes_no_answer_as_none() {
        let server = MockServer::start().await;
        Mock::given(path("/lol-match-history/v1/games/7200000014"))
            .respond_with(ResponseTemplate::new(200).set_body_json(history()))
            .mount(&server)
            .await;
        Mock::given(path("/lol-match-history/v1/games/1"))
            .respond_with(ResponseTemplate::new(404).set_body_json(json!({ "errorCode": "RPC_ERROR" })))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();

        assert_eq!(game(&rest, 7_200_000_014).await.unwrap(), Some(history()));
        assert_eq!(game(&rest, 1).await.unwrap(), None);
        let gone = Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap();
        assert!(game(&gone, 1).await.is_err(), "no client");
    }
}

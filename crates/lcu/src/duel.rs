//! What a duel needs from the client and the game: a custom 1v1 lobby the host makes and the
//! guest joins, and a referee that reads who won from the game's own live data.
//!
//! The lobby calls follow the client's schema (`LolLobbyLobbyChangeGameDto`,
//! `LolLobbyLobbyInvitationDto`, `LolLobbyReceivedInvitationDto`) and have not been checked
//! against a recording yet. The live data's shape is Riot's documented Live Client Data.

use rift_types::DuelRule;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::import::{Error, Rest};

/// Howling Abyss, the one-lane map 1v1s are played on, in blind pick with one player a side.
const MAP: u16 = 12;
const BLIND_PICK: u16 = 1;
/// The creep score that wins a duel.
pub const CS_TO_WIN: u64 = 100;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Summoner {
    summoner_id: u64,
}

/// The client's id for the player `puuid`, which lobby invitations go by. `None` for a player
/// the client cannot find.
///
/// # Errors
/// When the client cannot be reached.
pub async fn summoner_id(rest: &Rest, puuid: &str) -> Result<Option<u64>, Error> {
    let response =
        rest.request(reqwest::Method::GET, &format!("/lol-summoner/v2/summoners/puuid/{puuid}")).send().await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    Ok(Some(response.json::<Summoner>().await?.summoner_id))
}

/// Makes the duel's lobby: a custom game on Howling Abyss, blind pick, one a side, closed with
/// `password` so only the invited player gets in.
///
/// # Errors
/// When the client cannot be reached or refuses.
pub async fn host(rest: &Rest, name: &str, password: &str) -> Result<(), Error> {
    let lobby = json!({
        "isCustom": true,
        "customGameLobby": {
            "lobbyName": name,
            "lobbyPassword": password,
            "configuration": {
                "gameMode": "ARAM",
                "gameMutator": "",
                "gameServerRegion": "",
                "mapId": MAP,
                "mutators": { "id": BLIND_PICK },
                "spectatorPolicy": "AllAllowed",
                "teamSize": 1,
            },
        },
    });
    rest.request(reqwest::Method::POST, "/lol-lobby/v2/lobby").json(&lobby).send().await?.error_for_status()?;
    Ok(())
}

/// Invites the player with the client's id `summoner` to the lobby.
///
/// # Errors
/// When the client cannot be reached or refuses.
pub async fn invite(rest: &Rest, summoner: u64) -> Result<(), Error> {
    rest.request(reqwest::Method::POST, "/lol-lobby/v2/lobby/invitations")
        .json(&json!([{ "toSummonerId": summoner }]))
        .send()
        .await?
        .error_for_status()?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Invitation {
    #[serde(rename = "invitationId")]
    id: String,
    #[serde(default)]
    from_summoner_id: u64,
    #[serde(default)]
    state: String,
}

/// Accepts the lobby invitation the player with the client's id `host` sent. `false` while there
/// is none yet.
///
/// # Errors
/// When the client cannot be reached or refuses.
pub async fn join(rest: &Rest, host: u64) -> Result<bool, Error> {
    let invitations: Vec<Invitation> = rest
        .request(reqwest::Method::GET, "/lol-lobby/v2/received-invitations")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let Some(found) =
        invitations.iter().find(|i| i.from_summoner_id == host && i.state.eq_ignore_ascii_case("pending"))
    else {
        return Ok(false);
    };
    rest.request(reqwest::Method::POST, &format!("/lol-lobby/v2/received-invitations/{}/accept", found.id))
        .send()
        .await?
        .error_for_status()?;
    Ok(true)
}

#[derive(Deserialize)]
struct Lobby {
    #[serde(default)]
    members: Vec<Value>,
}

/// How many players are in the lobby; 0 outside one.
///
/// # Errors
/// When the client cannot be reached.
pub async fn members(rest: &Rest) -> Result<usize, Error> {
    let response = rest.request(reqwest::Method::GET, "/lol-lobby/v2/lobby").send().await?;
    if !response.status().is_success() {
        return Ok(0);
    }
    Ok(response.json::<Lobby>().await?.members.len())
}

/// Starts the custom lobby's champion select.
///
/// # Errors
/// When the client cannot be reached or refuses.
pub async fn start(rest: &Rest) -> Result<(), Error> {
    rest.request(reqwest::Method::POST, "/lol-lobby/v1/lobby/custom/start-champ-select")
        .send()
        .await?
        .error_for_status()?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    #[serde(default)]
    selected_perk_ids: Vec<u32>,
}

/// The runes of the page the player has selected, to lock a duel to. Empty without one.
///
/// # Errors
/// When the client cannot be reached.
pub async fn current_runes(rest: &Rest) -> Result<Vec<u32>, Error> {
    let response = rest.request(reqwest::Method::GET, "/lol-perks/v1/currentpage").send().await?;
    if !response.status().is_success() {
        return Ok(Vec::new());
    }
    Ok(response.json::<Page>().await?.selected_perk_ids)
}

/// A duel as the game's live data shows it: the local player and the one other.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sides {
    /// Data Dragon ids of the two champions, the local player's first.
    pub champions: [String; 2],
    /// The other player's game name.
    pub opponent: String,
    /// Every rune the local player wears, shards included.
    pub runes: Vec<u32>,
}

/// How a duel ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Verdict {
    /// Whether the local player won.
    pub won: bool,
    /// What ended it.
    pub by: DuelRule,
}

fn name(player: &Value) -> &str {
    ["riotIdGameName", "summonerName"]
        .iter()
        .find_map(|key| player.get(key).and_then(Value::as_str).filter(|n| !n.is_empty()))
        .unwrap_or_default()
}

/// The local player and the one other player of the game, as (mine, theirs); `None` unless the
/// game has exactly two players, one a side.
fn two(data: &Value) -> Option<(&Value, &Value)> {
    let players = data.get("allPlayers")?.as_array()?;
    let [a, b] = players.as_slice() else { return None };
    let active = data.get("activePlayer")?;
    let mine = |p: &Value| {
        let me = name(active);
        !me.is_empty() && name(p) == me
            || p.get("riotId").is_some_and(|id| !id.is_null() && Some(id) == active.get("riotId"))
    };
    let (me, other) = if mine(a) {
        (a, b)
    } else if mine(b) {
        (b, a)
    } else {
        return None;
    };
    (me.get("team") != other.get("team")).then_some((me, other))
}

fn slug(player: &Value) -> String {
    player
        .get("rawChampionName")
        .and_then(Value::as_str)
        .and_then(|raw| raw.rsplit('_').next())
        .map_or_else(String::new, str::to_owned)
}

/// Who plays the duel on what, read from the game's live data. `None` unless the game is a 1v1.
#[must_use]
pub fn sides(data: &Value) -> Option<Sides> {
    let (me, other) = two(data)?;
    let runes = data.get("activePlayer")?.get("fullRunes");
    let ids = |key: &str| {
        runes
            .and_then(|r| r.get(key))
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|r| r.get("id").and_then(Value::as_u64).and_then(|id| u32::try_from(id).ok()))
            .collect::<Vec<_>>()
    };
    Some(Sides {
        champions: [slug(me), slug(other)],
        opponent: name(other).to_owned(),
        runes: [ids("generalRunes"), ids("statRunes")].concat(),
    })
}

/// Whether every rune of `locked` is among `worn`, each as many times as it is locked.
#[must_use]
pub fn wears(worn: &[u32], locked: &[u32]) -> bool {
    let mut left = worn.to_vec();
    locked.iter().all(|rune| left.iter().position(|w| w == rune).map(|at| left.swap_remove(at)).is_some())
}

/// Whether the duel is decided under `rule`, from the game's live data: the first champion to
/// kill the other, the first to `CS_TO_WIN` creep score, or the first to lose a tower loses.
/// What the kill feed tells came first; creep score is read as it stands. `None` while it is
/// still open, or when the game is not a 1v1.
#[must_use]
pub fn verdict(data: &Value, rule: DuelRule) -> Option<Verdict> {
    let (me, other) = two(data)?;
    let counts = |by: DuelRule| rule == by || rule == DuelRule::Classic;
    let my_team = me.get("team").and_then(Value::as_str).unwrap_or_default();
    let events = data.get("events").and_then(|e| e.get("Events")).and_then(Value::as_array);
    for event in events.into_iter().flatten() {
        let text = |key: &str| event.get(key).and_then(Value::as_str).unwrap_or_default();
        match text("EventName") {
            "ChampionKill" if counts(DuelRule::FirstBlood) => {
                // An execution by a tower or minions names no champion and is no first blood.
                let killer = text("KillerName");
                if killer == name(me) || killer == name(other) {
                    return Some(Verdict { won: killer == name(me), by: DuelRule::FirstBlood });
                }
            }
            "TurretKilled" if counts(DuelRule::FirstTower) => {
                let turret = text("TurretKilled");
                let blue = turret.contains("_T1_") || turret.contains("TOrder");
                let red = turret.contains("_T2_") || turret.contains("TChaos");
                if blue != red {
                    let mine = (my_team == "ORDER") == blue;
                    return Some(Verdict { won: !mine, by: DuelRule::FirstTower });
                }
            }
            _ => {}
        }
    }
    if counts(DuelRule::HundredCs) {
        let cs = |p: &Value| p.get("scores").and_then(|s| s.get("creepScore")).and_then(Value::as_u64).unwrap_or(0);
        let (mine, theirs) = (cs(me), cs(other));
        if (mine >= CS_TO_WIN || theirs >= CS_TO_WIN) && mine != theirs {
            return Some(Verdict { won: mine > theirs, by: DuelRule::HundredCs });
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use wiremock::matchers::{body_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn player(name: &str, team: &str, champion: &str, cs: u64) -> Value {
        json!({
            "riotIdGameName": name, "riotId": format!("{name}#EUW"), "summonerName": name, "team": team,
            "championName": champion, "rawChampionName": format!("game_character_displayname_{champion}"),
            "scores": { "creepScore": cs, "kills": 0, "deaths": 0 }
        })
    }

    fn game(cs: [u64; 2], events: &[Value]) -> Value {
        json!({
            "activePlayer": {
                "riotIdGameName": "Me", "riotId": "Me#EUW", "summonerName": "Me",
                "fullRunes": {
                    "generalRunes": [{ "id": 8112 }, { "id": 8139 }, { "id": 8138 }, { "id": 8135 }, { "id": 8226 }, { "id": 8210 }],
                    "statRunes": [{ "id": 5008 }, { "id": 5008 }, { "id": 5011 }]
                }
            },
            "allPlayers": [player("Them", "CHAOS", "Zed", cs[1]), player("Me", "ORDER", "Ahri", cs[0])],
            "events": { "Events": events }
        })
    }

    fn kill(killer: &str, victim: &str) -> Value {
        json!({ "EventName": "ChampionKill", "KillerName": killer, "VictimName": victim, "EventTime": 200.0 })
    }

    fn tower(name: &str) -> Value {
        json!({ "EventName": "TurretKilled", "TurretKilled": name, "KillerName": "Minion_T100L0S01N0001" })
    }

    #[test]
    fn reads_who_plays_a_duel_on_what() {
        let read = sides(&game([0, 0], &[])).unwrap();
        assert_eq!(read.champions, ["Ahri".to_owned(), "Zed".to_owned()]);
        assert_eq!(read.opponent, "Them");
        assert_eq!(read.runes, [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5011]);

        let mut five = game([0, 0], &[]);
        five["allPlayers"].as_array_mut().unwrap().push(player("Third", "ORDER", "Garen", 0));
        assert_eq!(sides(&five), None, "not a 1v1");
        assert_eq!(verdict(&five, DuelRule::Classic), None);
    }

    #[test]
    fn a_rune_lock_holds_when_every_locked_rune_is_worn() {
        let worn = [8112, 8139, 5008, 5008, 5011];
        assert!(wears(&worn, &[5008, 8112, 5008]));
        assert!(!wears(&worn, &[5008, 5008, 5008]), "three of a shard, two worn");
        assert!(!wears(&worn, &[8128]));
        assert!(wears(&worn, &[]));
    }

    #[test]
    fn the_first_kill_tower_or_hundred_creeps_decides_a_classic_duel() {
        let classic = |cs, events: &[Value]| verdict(&game(cs, events), DuelRule::Classic);
        assert_eq!(classic([40, 60], &[]), None);
        assert_eq!(classic([40, 60], &[kill("Them", "Me")]), Some(Verdict { won: false, by: DuelRule::FirstBlood }));
        assert_eq!(classic([40, 60], &[kill("Me", "Them")]), Some(Verdict { won: true, by: DuelRule::FirstBlood }));
        // Dying to the tower is no first blood; the game goes on.
        assert_eq!(classic([40, 60], &[kill("Turret_T2_C_05_A", "Me")]), None);
        // The blue tower falls: the blue player, the local one, loses.
        assert_eq!(
            classic([40, 60], &[tower("Turret_T1_C_08_A")]),
            Some(Verdict { won: false, by: DuelRule::FirstTower })
        );
        assert_eq!(
            classic([40, 60], &[tower("Turret_TChaos_L1_P3_1")]),
            Some(Verdict { won: true, by: DuelRule::FirstTower })
        );
        assert_eq!(classic([100, 90], &[]), Some(Verdict { won: true, by: DuelRule::HundredCs }));
        assert_eq!(classic([90, 100], &[]), Some(Verdict { won: false, by: DuelRule::HundredCs }));
        assert_eq!(classic([100, 100], &[]), None, "level, so it goes on");
        // What the kill feed tells came before the creep score read now.
        assert_eq!(classic([100, 90], &[kill("Them", "Me")]).unwrap().by, DuelRule::FirstBlood);
    }

    #[test]
    fn a_duel_to_one_rule_ignores_the_others() {
        let events = [kill("Them", "Me"), tower("Turret_T2_C_08_A")];
        assert_eq!(
            verdict(&game([100, 20], &events), DuelRule::FirstTower),
            Some(Verdict { won: true, by: DuelRule::FirstTower })
        );
        assert_eq!(
            verdict(&game([100, 20], &events), DuelRule::HundredCs),
            Some(Verdict { won: true, by: DuelRule::HundredCs })
        );
        assert_eq!(
            verdict(&game([100, 20], &events), DuelRule::FirstBlood),
            Some(Verdict { won: false, by: DuelRule::FirstBlood })
        );
        assert_eq!(verdict(&game([50, 20], &[]), DuelRule::FirstBlood), None);
    }

    #[tokio::test]
    async fn the_host_makes_the_lobby_and_invites_and_the_guest_joins() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/lol-summoner/v2/summoners/puuid/puuid-them"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "summonerId": 77, "puuid": "puuid-them" })))
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v2/lobby"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v2/lobby/invitations"))
            .and(body_json(json!([{ "toSummonerId": 77 }])))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([])))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-lobby/v2/received-invitations"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([
                { "invitationId": "old", "fromSummonerId": 77, "state": "Declined" },
                { "invitationId": "stranger", "fromSummonerId": 5, "state": "Pending" },
                { "invitationId": "duel", "fromSummonerId": 77, "state": "Pending" }
            ])))
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v2/received-invitations/duel/accept"))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-lobby/v2/lobby"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "members": [{}, {}] })))
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v1/lobby/custom/start-champ-select"))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-perks/v1/currentpage"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "selectedPerkIds": [8112, 5008] })))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();

        assert_eq!(summoner_id(&rest, "puuid-them").await.unwrap(), Some(77));
        assert_eq!(summoner_id(&rest, "puuid-nobody").await.unwrap(), None);
        host(&rest, "Rift duel", "secret").await.unwrap();
        invite(&rest, 77).await.unwrap();
        assert!(join(&rest, 77).await.unwrap());
        assert!(!join(&rest, 9).await.unwrap(), "no invitation from them");
        assert_eq!(members(&rest).await.unwrap(), 2);
        start(&rest).await.unwrap();
        assert_eq!(current_runes(&rest).await.unwrap(), [8112, 5008]);

        let made = server.received_requests().await.unwrap();
        let lobby: Value = made
            .iter()
            .find(|r| r.url.path() == "/lol-lobby/v2/lobby" && r.method.as_str() == "POST")
            .unwrap()
            .body_json()
            .unwrap();
        assert_eq!(lobby["customGameLobby"]["configuration"]["teamSize"], 1);
        assert_eq!(lobby["customGameLobby"]["configuration"]["mapId"], 12);
        assert_eq!(lobby["customGameLobby"]["lobbyPassword"], "secret");
    }
}

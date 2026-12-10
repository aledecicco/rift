//! Champion select as `/lol-champ-select/v1/session` describes it: both teams, what each player has
//! locked, hovered or planned, the bans, and who is acting now.
//!
//! It shows only what the client itself shows the player. Enemy hovers arrive as champion 0, and
//! names hidden in ranked arrive empty; neither is read here.

use rift_types::{ChampionId, Role};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

pub const SESSION_URI: &str = "/lol-champ-select/v1/session";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Phase {
    /// Players show the champion they intend to play.
    Planning,
    BanPick,
    /// Picks are in; players swap and choose runes and skins.
    Finalization,
    GameStarting,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Pick {
    None,
    /// Shown during planning; teammates only.
    Intent,
    /// Selected but not locked; teammates only.
    Hovering,
    Locked,
}

/// What a player is doing on the clock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Ban,
    Pick,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Player {
    pub cell_id: i64,
    pub position: Option<Role>,
    pub champion: Option<ChampionId>,
    pub pick: Pick,
    /// The local player.
    pub is_me: bool,
    /// The ban or pick in progress, if any. In ranked every player bans at once.
    pub acting: Option<Action>,
    /// The champion this player is hovering to ban, before the ban locks. Teammates only: the
    /// client shows enemy hovers as no champion.
    pub banning: Option<ChampionId>,
    /// Teammates only; `None` while the client reports none.
    pub summoner_spells: Option<[u32; 2]>,
    /// The skin a teammate has chosen for their champion, by Data Dragon skin number. Teammates
    /// only: the client shows every enemy in their default skin until the game loads.
    pub skin: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ChampSelect {
    pub phase: Phase,
    pub queue_id: i64,
    pub allies: Vec<Player>,
    pub enemies: Vec<Player>,
    pub ally_bans: Vec<ChampionId>,
    pub enemy_bans: Vec<ChampionId>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSession {
    local_player_cell_id: i64,
    timer: RawTimer,
    #[serde(default)]
    queue_id: i64,
    my_team: Vec<RawMember>,
    their_team: Vec<RawMember>,
    actions: Vec<Vec<RawAction>>,
}

#[derive(Deserialize)]
struct RawTimer {
    phase: Phase,
}

// The client sends `null` for some of these in some queues and client versions. One unreadable
// field must not drop the whole update, or the panel stops following champion select.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawMember {
    cell_id: i64,
    #[serde(default, deserialize_with = "or_default")]
    assigned_position: String,
    #[serde(default, deserialize_with = "or_default")]
    champion_id: u32,
    #[serde(default, deserialize_with = "or_default")]
    champion_pick_intent: u32,
    #[serde(default, deserialize_with = "or_default")]
    spell1_id: u32,
    #[serde(default, deserialize_with = "or_default")]
    spell2_id: u32,
    /// The champion's id times 1000 plus the skin number, as in `103015`.
    #[serde(default, deserialize_with = "or_default")]
    selected_skin_id: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAction {
    actor_cell_id: i64,
    #[serde(default, deserialize_with = "champion_or_none")]
    champion_id: u32,
    #[serde(default, deserialize_with = "or_default")]
    completed: bool,
    #[serde(default, deserialize_with = "or_default")]
    is_in_progress: bool,
    #[serde(default, deserialize_with = "or_default")]
    is_ally_action: bool,
    #[serde(rename = "type", default, deserialize_with = "or_default")]
    kind: String,
}

/// Reads `null` as the type's default.
fn or_default<'de, D: Deserializer<'de>, T: Deserialize<'de> + Default>(d: D) -> Result<T, D::Error> {
    Ok(Option::<T>::deserialize(d)?.unwrap_or_default())
}

/// Reads a champion id, with `null` and the `-1` of a skipped ban as no champion.
fn champion_or_none<'de, D: Deserializer<'de>>(d: D) -> Result<u32, D::Error> {
    Ok(Option::<i64>::deserialize(d)?.and_then(|id| u32::try_from(id).ok()).unwrap_or_default())
}

/// Reads a champion select session payload.
///
/// # Errors
/// When the payload lacks the fields every session carries.
pub fn parse(session: &Value) -> Result<ChampSelect, serde_json::Error> {
    let raw = RawSession::deserialize(session)?;
    let actions: Vec<&RawAction> = raw.actions.iter().flatten().collect();

    let bans = |ally: bool| {
        actions
            .iter()
            .filter(|a| a.kind == "ban" && a.completed && a.is_ally_action == ally)
            .filter_map(|a| champion(a.champion_id))
            .collect()
    };
    let players = |members: &[RawMember], allies: bool| {
        members.iter().map(|m| player(m, &actions, raw.local_player_cell_id, allies)).collect()
    };

    Ok(ChampSelect {
        phase: raw.timer.phase,
        queue_id: raw.queue_id,
        allies: players(&raw.my_team, true),
        enemies: players(&raw.their_team, false),
        ally_bans: bans(true),
        enemy_bans: bans(false),
    })
}

fn player(member: &RawMember, actions: &[&RawAction], me: i64, ally: bool) -> Player {
    let own = || actions.iter().filter(|a| a.actor_cell_id == member.cell_id);
    let picks = || own().filter(|a| a.kind == "pick");

    let (pick, champion_id) = if let Some(locked) = picks().find(|a| a.completed) {
        (Pick::Locked, locked.champion_id)
    } else if let Some(hover) = picks().find(|a| a.is_in_progress && a.champion_id != 0) {
        (Pick::Hovering, hover.champion_id)
    } else if member.champion_pick_intent != 0 {
        (Pick::Intent, member.champion_pick_intent)
    } else if member.champion_id != 0 {
        // Picks swapped or locked outside the action list, as in finalization.
        (Pick::Locked, member.champion_id)
    } else {
        (Pick::None, 0)
    };

    Player {
        cell_id: member.cell_id,
        position: position(&member.assigned_position),
        champion: champion(champion_id),
        pick,
        is_me: ally && member.cell_id == me,
        acting: own().filter(|a| a.is_in_progress).find_map(|a| match a.kind.as_str() {
            "ban" => Some(Action::Ban),
            "pick" => Some(Action::Pick),
            _ => None,
        }),
        banning: own().find(|a| a.kind == "ban" && a.is_in_progress).and_then(|a| champion(a.champion_id)),
        summoner_spells: (ally && member.spell1_id != 0).then_some([member.spell1_id, member.spell2_id]),
        skin: skin(member.selected_skin_id, champion_id).filter(|_| ally),
    }
}

/// The skin number of a skin id, when the skin is of `champion`.
fn skin(skin_id: u32, champion: u32) -> Option<u16> {
    (champion != 0 && skin_id / 1000 == champion).then(|| u16::try_from(skin_id % 1000).ok()).flatten()
}

fn champion(id: u32) -> Option<ChampionId> {
    (id != 0).then_some(ChampionId(id))
}

fn position(name: &str) -> Option<Role> {
    match name {
        "top" => Some(Role::Top),
        "jungle" => Some(Role::Jungle),
        "middle" => Some(Role::Middle),
        "bottom" => Some(Role::Bottom),
        "utility" => Some(Role::Utility),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Session snapshots from a recorded ranked solo queue game, trimmed to the fields read here.
    fn fixture(name: &str) -> Value {
        let path = format!("{}/fixtures/champ-select/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    fn champions(players: &[Player]) -> Vec<(Pick, Option<u32>)> {
        players.iter().map(|p| (p.pick, p.champion.map(|c| c.0))).collect()
    }

    #[test]
    fn planning_starts_empty_with_positions_and_me() {
        let select = parse(&fixture("planning")).unwrap();

        assert_eq!(select.phase, Phase::Planning);
        assert_eq!(select.queue_id, 420);
        assert_eq!((select.allies.len(), select.enemies.len()), (5, 5));
        assert!(champions(&select.allies).iter().chain(&champions(&select.enemies)).all(|c| *c == (Pick::None, None)));
        assert!(select.ally_bans.is_empty() && select.enemy_bans.is_empty());
        assert_eq!(select.allies.iter().filter(|p| p.is_me).count(), 1);
        assert!(select.allies.iter().all(|p| p.position.is_some()));
        assert!(select.enemies.iter().all(|p| p.summoner_spells.is_none() && !p.is_me && p.position.is_none()));
    }

    #[test]
    fn mid_draft_has_bans_an_enemy_lock_and_two_teammates_on_the_clock() {
        let select = parse(&fixture("ban-pick")).unwrap();

        assert_eq!(select.phase, Phase::BanPick);
        assert_eq!((select.ally_bans.len(), select.enemy_bans.len()), (5, 5));
        assert_eq!(select.enemies[0].pick, Pick::Locked);
        assert_eq!(select.enemies[0].champion, Some(ChampionId(84)));

        let acting: Vec<_> =
            select.allies.iter().filter_map(|p| Some((p.cell_id, p.acting?, p.pick, p.champion))).collect();
        assert_eq!(
            acting,
            [(5, Action::Pick, Pick::None, None), (6, Action::Pick, Pick::Hovering, Some(ChampionId(99)))]
        );
        assert!(select.enemies.iter().all(|p| p.acting.is_none()));
    }

    #[test]
    fn an_intent_shows_until_the_teammate_hovers() {
        let mut session = fixture("ban-pick");
        session["myTeam"][2]["championPickIntent"] = 103.into();

        let select = parse(&session).unwrap();
        assert_eq!((select.allies[2].pick, select.allies[2].champion), (Pick::Intent, Some(ChampionId(103))));
    }

    #[test]
    fn finalization_has_every_champion_locked() {
        let select = parse(&fixture("finalization")).unwrap();

        assert_eq!(select.phase, Phase::Finalization);
        for team in [&select.allies, &select.enemies] {
            assert_eq!(team.len(), 5);
            assert!(champions(team).iter().all(|(pick, id)| *pick == Pick::Locked && id.is_some()));
        }
        assert!(select.allies.iter().all(|p| p.summoner_spells.is_some_and(|s| s[0] != 0)));
        assert!(select.allies.iter().chain(&select.enemies).all(|p| p.acting.is_none()));
    }

    #[test]
    fn teammates_show_their_chosen_skins_and_enemies_none() {
        let select = parse(&fixture("skins")).unwrap();

        let allies: Vec<_> = select.allies.iter().map(|p| (p.champion.map(|c| c.0), p.skin)).collect();
        assert_eq!(
            allies,
            [
                (Some(234), Some(18)),
                (Some(103), Some(0)),
                (Some(89), Some(0)),
                (Some(21), Some(18)),
                (Some(85), Some(4))
            ]
        );
        assert!(select.enemies.iter().all(|p| p.skin.is_none()), "the client hides enemy skins");
    }

    #[test]
    fn a_skin_of_another_champion_is_no_skin() {
        let mut session = fixture("skins");
        session["myTeam"][0]["selectedSkinId"] = 103_015.into();
        session["myTeam"][1]["selectedSkinId"] = 0.into();

        let select = parse(&session).unwrap();
        assert_eq!((select.allies[0].skin, select.allies[1].skin), (None, None));
        assert!(parse(&fixture("ban-pick")).unwrap().allies.iter().all(|p| p.skin.is_none()));
    }

    #[test]
    fn unknown_phases_and_positions_do_not_fail() {
        let mut session = fixture("planning");
        session["timer"]["phase"] = "SOMETHING_NEW".into();
        session["myTeam"][0]["assignedPosition"] = "".into();

        let select = parse(&session).unwrap();
        assert_eq!(select.phase, Phase::Unknown);
        assert_eq!(select.allies[0].position, None);
    }

    /// In ranked all ten players ban at once; a teammate's hovered ban shows before it locks.
    #[test]
    fn everyone_bans_at_once_and_a_hovered_ban_shows() {
        let mut session = fixture("planning");
        let ban = |cell: i64, champion: u32, ally: bool| {
            serde_json::json!({
                "actorCellId": cell, "championId": champion, "completed": false,
                "isInProgress": true, "isAllyAction": ally, "type": "ban",
            })
        };
        let cells = |team: &str| -> Vec<i64> {
            session[team].as_array().unwrap().iter().map(|m| m["cellId"].as_i64().unwrap()).collect()
        };
        let (mine, theirs) = (cells("myTeam"), cells("theirTeam"));
        let mut bans: Vec<_> = mine.iter().map(|&c| ban(c, 0, true)).collect();
        bans[0]["championId"] = 157.into();
        bans.extend(theirs.iter().map(|&c| ban(c, 0, false)));
        session["actions"] = serde_json::json!([bans]);
        session["timer"]["phase"] = "BAN_PICK".into();

        let select = parse(&session).unwrap();
        assert!(select.allies.iter().chain(&select.enemies).all(|p| p.acting == Some(Action::Ban)));
        assert_eq!(select.allies[0].banning, Some(ChampionId(157)));
        assert!(select.allies[1..].iter().all(|p| p.banning.is_none()));
        assert!(select.ally_bans.is_empty(), "a hovered ban is not a ban yet");
    }

    #[test]
    fn null_fields_read_as_empty_rather_than_dropping_the_update() {
        let mut session = fixture("ban-pick");
        session["myTeam"][1]["assignedPosition"] = serde_json::Value::Null;
        session["myTeam"][1]["championPickIntent"] = serde_json::Value::Null;
        session["actions"][0][0]["championId"] = serde_json::Value::Null;

        let select = parse(&session).unwrap();
        assert_eq!(select.allies[1].position, None);
    }

    /// A player who lets the ban timer run out bans champion -1.
    #[test]
    fn a_skipped_ban_is_no_ban_and_keeps_the_session() {
        let mut session = fixture("ban-pick");
        session["actions"][0][0]["championId"] = (-1).into();

        let select = parse(&session).unwrap();
        assert_eq!((select.ally_bans.len(), select.enemy_bans.len()), (5, 4));
    }

    #[test]
    fn rejects_a_payload_that_is_not_a_session() {
        assert!(parse(&serde_json::json!({ "errorCode": "RPC_ERROR" })).is_err());
    }
}

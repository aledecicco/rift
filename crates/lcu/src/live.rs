//! The game client's Live Client Data API on `https://127.0.0.1:2999`, which answers only while a
//! game runs. Reads what the overlay needs about the local player.

use crit_types::badges::{ASSISTS_IN_A_ROW, Feats};
use crit_types::{Ability, RiotId, Role};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::scoreboard::{self, Line, Team, Teams, role};

pub const ALL_GAME_DATA_URL: &str = "https://127.0.0.1:2999/liveclientdata/allgamedata";

/// What the overlay knows about the local player at one moment.
#[derive(Debug, Clone, Default, PartialEq)]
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
    /// Gold in hand, not yet spent.
    pub current_gold: u32,
    /// Seconds until the local player is back, while they are dead.
    pub respawn: Option<f64>,
    /// The local player's vision score in whole points. The game counts fractions of a point.
    pub vision_score: u32,
    /// Each time the local player died so far, oldest first.
    pub my_deaths: Vec<DeathEvent>,
    /// The local player's kills so far.
    pub my_kills: Kills,
    /// `Some` once the game has ended: whether the local player's team won.
    pub won: Option<bool>,
    /// All ten players, the local player's team first, each team from top to support.
    pub players: Vec<LivePlayer>,
    /// The scoreboard as the game shows it now, blue side first.
    pub teams: Teams,
    /// What the scoreboard and kill feed prove the local player did so far, for their badges.
    pub feats: Feats,
    /// The kill feed's takedowns by the local player and every objective taken, oldest first.
    pub feed: Vec<Moment>,
    /// The runes the local player wears; `None` when the game does not say.
    pub runes: Option<Runes>,
}

/// The runes a player wears in the running game, by id.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Runes {
    pub primary_style: u32,
    pub sub_style: u32,
    /// The keystone and the five other runes of both styles.
    pub runes: Vec<u32>,
    /// The three shards, from the offense row down.
    pub shards: Vec<u32>,
}

/// A line of the kill feed, from the local player's side. Their deaths are `LiveGame::my_deaths`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Moment {
    /// The local player killed `victim`, a champion. `streak` is the multikill it made, from 2 for
    /// a double kill to 5 for a pentakill, 1 for none; `ace` when it killed the last enemy standing.
    Kill { at: u32, victim: String, streak: u8, ace: bool },
    /// The local player helped kill `victim`.
    Assist { at: u32, victim: String },
    /// An epic monster or a structure taken, `ours` when by the local player's team. `count` is
    /// how many voidgrubs one team took together, 1 for anything else.
    Objective { at: u32, objective: Objective, ours: bool, stolen: bool, count: u8 },
}

/// What the kill feed says was taken: an epic monster, a tower or an inhibitor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Objective {
    Tower,
    Inhibitor,
    Voidgrub,
    Herald,
    Baron,
    CloudDragon,
    InfernalDragon,
    OceanDragon,
    MountainDragon,
    HextechDragon,
    ChemtechDragon,
    ElderDragon,
    /// A dragon of an element Crit does not know by name.
    Dragon,
}

impl Objective {
    /// A dragon by the element the kill feed names: `Air`, `Fire`, `Water`, `Earth`, `Hextech`,
    /// `Chemtech` or `Elder`.
    fn dragon(element: &str) -> Self {
        match element {
            "Air" => Self::CloudDragon,
            "Fire" => Self::InfernalDragon,
            "Water" => Self::OceanDragon,
            "Earth" => Self::MountainDragon,
            "Hextech" => Self::HextechDragon,
            "Chemtech" => Self::ChemtechDragon,
            "Elder" => Self::ElderDragon,
            _ => Self::Dragon,
        }
    }
}

/// One death of the local player, as the scoreboard showed it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DeathEvent {
    /// Whole seconds since the game started.
    pub at: u32,
    /// The killer's champion, `None` for a turret, minion or monster.
    pub killer: Option<String>,
    /// The killer's level when this snapshot was taken, about a second after the death.
    pub killer_level: Option<u8>,
    /// Enemy champions credited with the kill or an assist.
    pub enemies: u8,
}

/// The local player's kills, as the game announced them.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Kills {
    /// What the game calls the player: their Riot ID's game name, the name a replay knows them by.
    pub name: String,
    /// Oldest first.
    pub each: Vec<Kill>,
}

/// One kill by the local player.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Kill {
    /// Seconds since the game started.
    pub at: f64,
    /// The multikill it made, from 2 for a double kill to 5 for a pentakill; 1 for none.
    pub streak: u8,
    /// Whether it killed the last enemy standing, for an ace.
    pub ace: bool,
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
    /// The skin the player wears, by Data Dragon skin number. `None` when the game does not say,
    /// or names another champion's skin, as while Viego possesses a champion.
    pub skin: Option<u16>,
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

    /// The enemy in the local player's role, as the scoreboard shows them. `None` without a role,
    /// as in a game that assigns none.
    #[must_use]
    pub fn lane_opponent(&self) -> Option<&Line> {
        let role = self.position?;
        let enemies = self.teams.iter().find(|t| !t.players.iter().any(|p| p.me))?;
        enemies.players.iter().find(|p| p.role == Some(role))
    }
}

/// One game's snapshots as the player's own. While Viego possesses a champion, the game names that
/// champion as the player's, with its items in his slots, until the possession ends. The champion
/// the game's first snapshot names is the player's. The scoreboard stays as the game shows it.
#[derive(Debug, Default)]
pub struct Own {
    /// The last snapshot that showed the player as themselves.
    last: Option<LiveGame>,
}

impl Own {
    /// `game` with the player's champion, items and entry in `players` as the last snapshot before
    /// a possession showed them.
    #[must_use]
    pub fn follow(&mut self, mut game: LiveGame) -> LiveGame {
        match &self.last {
            Some(own) if own.champion != game.champion => {
                game.champion.clone_from(&own.champion);
                game.items.clone_from(&own.items);
                let mine = own.players.iter().find(|p| p.is_me);
                if let (Some(entry), Some(mine)) = (game.players.iter_mut().find(|p| p.is_me), mine) {
                    entry.clone_from(mine);
                }
            }
            _ => self.last = Some(game.clone()),
        }
        game
    }
}

/// A snapshot as the game sends it. Only what following the game needs is required: the game time,
/// the local player's Riot ID, and each player's Riot ID, champion and team. Any other field of an
/// unexpected shape reads as missing, so a change in a field Crit can do without never stops the
/// overlay.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Raw {
    game_data: RawGameData,
    active_player: RawActivePlayer,
    all_players: Vec<RawPlayer>,
    #[serde(default, deserialize_with = "lenient")]
    events: RawEvents,
}

#[derive(Deserialize, Default)]
struct RawEvents {
    /// Read one at a time, so an event of an unexpected shape is skipped, not the whole snapshot.
    #[serde(rename = "Events", default, deserialize_with = "lenient")]
    events: Vec<Value>,
}

/// Only the events read here.
#[derive(Deserialize)]
#[serde(tag = "EventName")]
enum RawEvent {
    ChampionKill {
        #[serde(rename = "EventTime")]
        time: f64,
        #[serde(rename = "KillerName")]
        killer: String,
        #[serde(rename = "VictimName")]
        victim: String,
        #[serde(rename = "Assisters", default)]
        assisters: Vec<String>,
    },
    /// Follows the kill that made it, at the same time.
    Multikill {
        #[serde(rename = "EventTime")]
        time: f64,
        #[serde(rename = "KillerName")]
        killer: String,
        /// 2 for a double kill, up to 5 for a pentakill.
        #[serde(rename = "KillStreak")]
        streak: u8,
    },
    /// Follows the kill of the last enemy standing, at the same time.
    Ace {
        #[serde(rename = "EventTime")]
        time: f64,
        #[serde(rename = "Acer")]
        acer: String,
    },
    BaronKill(RawMonster),
    HeraldKill(RawMonster),
    DragonKill(RawMonster),
    /// A voidgrub.
    HordeKill(RawMonster),
    TurretKilled {
        #[serde(rename = "EventTime", default)]
        time: f64,
        /// Names the tower's team, as an inhibitor's name does.
        #[serde(rename = "TurretKilled")]
        turret: String,
    },
    InhibKilled {
        #[serde(rename = "EventTime", default)]
        time: f64,
        /// Names the inhibitor's team: `Inhib_TChaos_L1_P1_...`.
        #[serde(rename = "InhibKilled")]
        inhibitor: String,
    },
    GameEnd {
        #[serde(rename = "Result")]
        result: String,
    },
    /// Every event not read here, such as `GameStart` or `MinionsSpawning`.
    #[serde(other)]
    Other,
}

#[derive(Deserialize)]
struct RawMonster {
    #[serde(rename = "EventTime", default)]
    time: f64,
    #[serde(rename = "KillerName")]
    killer: String,
    /// A dragon's element: `Air`, `Fire`, `Water` and so on.
    #[serde(rename = "DragonType", default)]
    element: String,
    /// `True` or `False`.
    #[serde(rename = "Stolen", default)]
    stolen: String,
    /// The killer's teammates who helped.
    #[serde(rename = "Assisters", default)]
    assisters: Vec<String>,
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
    #[serde(default, deserialize_with = "lenient")]
    level: u8,
    #[serde(default, deserialize_with = "lenient")]
    current_gold: f64,
    #[serde(default, deserialize_with = "lenient")]
    abilities: RawAbilities,
    /// `None` when the game leaves the runes out or shapes them another way.
    #[serde(default, deserialize_with = "lenient")]
    full_runes: Option<RawRunes>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawRunes {
    #[serde(default, deserialize_with = "each")]
    general_runes: Vec<RawId>,
    primary_rune_tree: RawId,
    secondary_rune_tree: RawId,
    #[serde(default, deserialize_with = "each")]
    stat_runes: Vec<RawId>,
}

#[derive(Deserialize)]
struct RawId {
    id: u32,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "PascalCase")]
struct RawAbilities {
    q: RawAbility,
    w: RawAbility,
    e: RawAbility,
    r: RawAbility,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RawAbility {
    #[serde(default, deserialize_with = "lenient")]
    ability_level: u8,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPlayer {
    riot_id: String,
    #[serde(default, deserialize_with = "lenient")]
    is_bot: bool,
    raw_champion_name: String,
    /// The Riot ID's game name, as kill events name the player.
    #[serde(default, deserialize_with = "lenient")]
    riot_id_game_name: String,
    #[serde(default, deserialize_with = "lenient")]
    summoner_name: String,
    #[serde(default, deserialize_with = "lenient")]
    level: u8,
    #[serde(default, deserialize_with = "lenient")]
    position: String,
    #[serde(rename = "skinID", default, deserialize_with = "lenient")]
    skin_id: Option<u16>,
    /// Names the skin's champion, as in `game_character_skin_displayname_Viego_18`.
    #[serde(default, deserialize_with = "lenient")]
    raw_skin_name: Option<String>,
    team: String,
    #[serde(default, deserialize_with = "lenient")]
    is_dead: bool,
    /// Seconds until a dead player is back, counting down; 0 while alive.
    #[serde(default, deserialize_with = "lenient")]
    respawn_timer: f64,
    #[serde(default, deserialize_with = "lenient")]
    scores: RawScores,
    /// Read one at a time, so an item of an unexpected shape is left out, not every item.
    #[serde(default, deserialize_with = "each")]
    items: Vec<RawItem>,
    #[serde(default, deserialize_with = "lenient")]
    summoner_spells: RawSpells,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RawSpells {
    #[serde(default, deserialize_with = "lenient")]
    summoner_spell_one: Option<RawSpell>,
    #[serde(default, deserialize_with = "lenient")]
    summoner_spell_two: Option<RawSpell>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSpell {
    /// Names the spell: `GeneratedTip_SummonerSpell_SummonerSmite_DisplayName`.
    raw_display_name: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct RawScores {
    #[serde(default, deserialize_with = "lenient")]
    creep_score: u32,
    #[serde(default, deserialize_with = "lenient")]
    kills: u16,
    #[serde(default, deserialize_with = "lenient")]
    deaths: u32,
    #[serde(default, deserialize_with = "lenient")]
    assists: u16,
    /// The vision score, which the game keeps with decimals.
    #[serde(default, deserialize_with = "lenient")]
    ward_score: Option<f64>,
}

impl RawScores {
    /// The vision score in whole points, as a point counts once it is whole.
    fn vision(&self) -> Option<u32> {
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "a vision score is small and positive"
        )]
        self.ward_score.map(|score| score.max(0.0).floor() as u32)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawItem {
    #[serde(rename = "itemID")]
    item_id: u32,
    /// 0 to 5, then 6 for the trinket.
    #[serde(default, deserialize_with = "lenient")]
    slot: Option<usize>,
}

const CHAMPION_PREFIX: &str = "game_character_displayname_";
const SKIN_PREFIX: &str = "game_character_skin_displayname_";

/// Why a snapshot, or a part of one, could not be read: where in the payload, and what was wrong
/// there, as in ``allPlayers[3]: missing field `team` ``. Never holds a player's name: of the
/// payload's strings, it holds only a champion's raw name that Crit could not read.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{path}: {message}")]
pub struct ParseError {
    pub path: String,
    pub message: String,
}

impl ParseError {
    /// Serde's error at its path under `within`.
    fn serde(error: &serde_path_to_error::Error<serde_json::Error>, within: &str) -> Self {
        let path = error.path().to_string();
        let path = match (within, path.as_str()) {
            ("", ".") => "snapshot".to_owned(),
            (_, ".") => within.to_owned(),
            ("", _) => path,
            _ => format!("{within}.{path}"),
        };
        Self { path, message: scrub(&error.inner().to_string()) }
    }

    fn at(path: String, message: &str) -> Self {
        Self { path, message: message.to_owned() }
    }
}

/// A snapshot, and the parts of it left out because they could not be read.
#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot {
    pub game: LiveGame,
    /// Other players whose champion the game names in a way Crit cannot read, and kill feed events
    /// of an unexpected shape, which the overlay goes on without.
    pub skipped: Vec<ParseError>,
}

/// Reads an `allgamedata` payload.
///
/// # Errors
/// For anything else, such as the error the API returns while a game loads, or a spectated game
/// with no local player; or a snapshot without what following the game needs.
pub fn parse(data: &Value) -> Result<LiveGame, ParseError> {
    read(data).map(|snapshot| snapshot.game)
}

/// Reads an `allgamedata` payload as `parse` does, and says what it left out.
///
/// # Errors
/// As `parse`.
pub fn read(data: &Value) -> Result<Snapshot, ParseError> {
    let raw: Raw = serde_path_to_error::deserialize(data).map_err(|e| ParseError::serde(&e, ""))?;
    let mine = raw.active_player.riot_id;
    let (at, me) = raw
        .all_players
        .iter()
        .enumerate()
        .find(|(_, p)| p.riot_id == mine)
        .ok_or_else(|| ParseError::at("activePlayer.riotId".into(), "not among allPlayers"))?;
    let champion_of = |i: usize, p: &RawPlayer| {
        champion(p).ok_or_else(|| {
            let raw = &p.raw_champion_name;
            // A champion's raw name is no player's; anything else in its place is left out.
            let shown =
                if raw.len() <= 64 && raw.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') { raw } else { "…" };
            ParseError::at(format!("allPlayers[{i}].rawChampionName"), &format!("names no champion: {shown}"))
        })
    };
    // The overlay is the player's own champion's, so without it there is nothing to show.
    let my_champion = champion_of(at, me)?;
    let mut skipped = Vec::new();
    let mut players: Vec<LivePlayer> = raw
        .all_players
        .iter()
        .enumerate()
        .filter_map(|(i, p)| match champion_of(i, p) {
            Ok(champion) => Some(LivePlayer {
                riot_id: if p.is_bot { None } else { RiotId::parse(&p.riot_id) },
                champion,
                position: role(&p.position),
                ally: p.team == me.team,
                is_me: p.riot_id == mine,
                skin: skin(p),
            }),
            Err(error) => {
                skipped.push(error);
                None
            }
        })
        .collect();
    // The API lists players in no fixed order, so each team goes top to support.
    players.sort_by_key(|p| (!p.ally, p.position.map_or(Role::ALL.len(), |r| r as usize)));
    let mut events = Vec::new();
    for (i, event) in raw.events.events.iter().enumerate() {
        match serde_path_to_error::deserialize(event) {
            Ok(RawEvent::Other) => {}
            Ok(read) => events.push(read),
            Err(e) => {
                let mut error = ParseError::serde(&e, &format!("events.Events[{i}]"));
                // Any other name reads as `Other`, so a failed event's name is one Crit reads.
                if let Some(name) = event.get("EventName").and_then(Value::as_str) {
                    error.message = format!("{name}: {}", error.message);
                }
                skipped.push(error);
            }
        }
    }
    let won = events.iter().find_map(|e| match e {
        RawEvent::GameEnd { result } => Some(result == "Win"),
        _ => None,
    });
    let abilities = raw.active_player.abilities;
    let ids = |runes: &[RawId]| runes.iter().map(|r| r.id).collect();
    let runes = raw.active_player.full_runes.map(|worn| Runes {
        primary_style: worn.primary_rune_tree.id,
        sub_style: worn.secondary_rune_tree.id,
        runes: ids(&worn.general_runes),
        shards: ids(&worn.stat_runes),
    });
    let game = LiveGame {
        runes,
        game_time: raw.game_data.game_time,
        champion: my_champion,
        position: role(&me.position),
        level: raw.active_player.level,
        ranks: [abilities.q, abilities.w, abilities.e, abilities.r].map(|a| a.ability_level),
        creep_score: me.scores.creep_score,
        deaths: me.scores.deaths,
        items: me.items.iter().map(|i| i.item_id).collect(),
        #[expect(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "gold in hand is small and never negative"
        )]
        current_gold: raw.active_player.current_gold.max(0.0) as u32,
        respawn: me.is_dead.then_some(me.respawn_timer.max(0.0)),
        vision_score: me.scores.vision().unwrap_or_default(),
        my_deaths: my_deaths(&events, &raw.all_players, me),
        my_kills: my_kills(&events, &raw.all_players, me),
        feats: feats(&events, &raw.all_players, me, won, raw.game_data.game_time),
        feed: feed(&events, &raw.all_players, me),
        won,
        players,
        teams: ["ORDER", "CHAOS"].map(|side| {
            let mut players: Vec<Line> =
                raw.all_players.iter().filter(|p| p.team == side).filter_map(|p| line(p, &mine)).collect();
            scoreboard::by_role(&mut players);
            Team { won: won.map(|won| won == (side == me.team)), players }
        }),
    };
    Ok(Snapshot { game, skipped })
}

/// Reads a field Crit can do without: one missing, or of an unexpected shape, reads as its default.
fn lenient<'de, D: Deserializer<'de>, T: DeserializeOwned + Default>(field: D) -> Result<T, D::Error> {
    Ok(T::deserialize(Value::deserialize(field)?).unwrap_or_default())
}

/// Reads a list one entry at a time, leaving out any entry of an unexpected shape.
fn each<'de, D: Deserializer<'de>, T: DeserializeOwned>(field: D) -> Result<Vec<T>, D::Error> {
    let entries: Vec<Value> = lenient(field)?;
    Ok(entries.into_iter().filter_map(|entry| T::deserialize(entry).ok()).collect())
}

/// Serde's message with every quoted value from the payload left out but numbers and booleans, as
/// a string may be a player's name: `invalid type: string "…", expected u8`. A missing field's name
/// stays, as it is one Crit reads.
fn scrub(message: &str) -> String {
    let mut out = String::with_capacity(message.len());
    let mut rest = message;
    while let Some(open) = rest.find(['"', '`']) {
        let quote = &rest[open..=open];
        out.push_str(&rest[..=open]);
        let quoted = &rest[open + 1..];
        let mut escaped = false;
        let close = quoted.char_indices().find_map(|(i, c)| {
            let closes = !escaped && quote.starts_with(c);
            escaped = !escaped && quote == "\"" && c == '\\';
            closes.then_some(i)
        });
        let inner = &quoted[..close.unwrap_or(quoted.len())];
        let kept = quote == "`"
            && (inner.parse::<f64>().is_ok()
                || inner == "true"
                || inner == "false"
                || out.ends_with("missing field `"));
        out.push_str(if kept { inner } else { "…" });
        out.push_str(quote);
        rest = close.map_or("", |close| &quoted[close + 1..]);
    }
    out.push_str(rest);
    out
}

/// A player's line on the live scoreboard, which shows no one's gold, damage or wards.
fn line(player: &RawPlayer, mine: &str) -> Option<Line> {
    let mut items = [0; 7];
    for (i, item) in player.items.iter().enumerate() {
        if let Some(slot) = items.get_mut(item.slot.unwrap_or(i)) {
            *slot = item.item_id;
        }
    }
    Some(Line {
        riot_id: if player.is_bot { None } else { RiotId::parse(&player.riot_id) },
        champion: champion(player)?,
        role: role(&player.position),
        level: player.level,
        kills: player.scores.kills,
        deaths: u16::try_from(player.scores.deaths).unwrap_or(u16::MAX),
        assists: player.scores.assists,
        cs: player.scores.creep_score,
        gold: None,
        damage: None,
        damage_taken: None,
        damage_turrets: None,
        damage_objectives: None,
        vision: player.scores.vision(),
        wards_placed: None,
        wards_killed: None,
        items,
        spells: None,
        skin: skin(player),
        me: player.riot_id == mine,
    })
}

/// Kill events name players by their game name, the part of the Riot ID before `#`, or by their
/// summoner name, depending on the client version, so any of them matches.
fn named<'a>(players: &'a [RawPlayer], name: &str) -> Option<&'a RawPlayer> {
    players.iter().find(|p| {
        p.riot_id == name
            || p.riot_id.split('#').next() == Some(name)
            || (!p.riot_id_game_name.is_empty() && p.riot_id_game_name == name)
            || (!p.summoner_name.is_empty() && p.summoner_name == name)
    })
}

/// The player's game name, as kill events name them.
fn game_name(player: &RawPlayer) -> String {
    if player.riot_id_game_name.is_empty() {
        player.riot_id.split('#').next().unwrap_or_default().to_owned()
    } else {
        player.riot_id_game_name.clone()
    }
}

fn my_deaths(events: &[RawEvent], players: &[RawPlayer], me: &RawPlayer) -> Vec<DeathEvent> {
    let enemy = |name: &str| named(players, name).filter(|p| p.team != me.team);
    events
        .iter()
        .filter_map(|e| match e {
            RawEvent::ChampionKill { time, killer, victim, assisters }
                if named(players, victim).is_some_and(|v| v.riot_id == me.riot_id) =>
            {
                let killer = enemy(killer);
                let mut credited: Vec<&str> = killer
                    .into_iter()
                    .chain(assisters.iter().filter_map(|a| enemy(a)))
                    .map(|p| p.riot_id.as_str())
                    .collect();
                credited.sort_unstable();
                credited.dedup();
                Some(DeathEvent {
                    at: whole(*time),
                    killer: killer.and_then(champion),
                    killer_level: killer.map(|k| k.level).filter(|&l| l > 0),
                    enemies: u8::try_from(credited.len()).unwrap_or(u8::MAX),
                })
            }
            _ => None,
        })
        .collect()
}

/// The player's own kills, each with the multikill and ace the game announced with it.
fn my_kills(events: &[RawEvent], players: &[RawPlayer], me: &RawPlayer) -> Kills {
    let mine = |name: &str| named(players, name).is_some_and(|p| p.riot_id == me.riot_id);
    let mut each: Vec<Kill> = Vec::new();
    for event in events {
        match event {
            RawEvent::ChampionKill { time, killer, .. } if mine(killer) => {
                each.push(Kill { at: *time, streak: 1, ace: false });
            }
            RawEvent::Multikill { time, killer, streak } if mine(killer) => {
                if let Some(kill) = same_time(&mut each, *time) {
                    kill.streak = *streak;
                }
            }
            RawEvent::Ace { time, acer } if mine(acer) => {
                if let Some(kill) = same_time(&mut each, *time) {
                    kill.ace = true;
                }
            }
            _ => {}
        }
    }
    Kills { name: game_name(me), each }
}

/// The latest kill, when it happened at `time`.
fn same_time(each: &mut [Kill], time: f64) -> Option<&mut Kill> {
    each.last_mut().filter(|kill| (kill.at - time).abs() < 1.0)
}

/// What the scoreboard and the kill feed so far prove the local player did. The feed starts over
/// when the game is rejoined, so its counts only ever fall short.
fn feats(events: &[RawEvent], players: &[RawPlayer], me: &RawPlayer, won: Option<bool>, game_time: f64) -> Feats {
    let is_me = |name: &str| named(players, name).is_some_and(|p| p.riot_id == me.riot_id);
    let kills = |ours: bool| -> u32 {
        players.iter().filter(|p| (p.team == me.team) == ours).map(|p| u32::from(p.scores.kills)).sum()
    };
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "game time is positive and small")]
    let seconds = game_time.max(0.0) as u32;
    let mut feats = Feats {
        won: won == Some(true),
        deaths: me.scores.deaths,
        seconds,
        kill_deficit: kills(false).saturating_sub(kills(true)),
        ..Feats::default()
    };
    let without_smite = carries_smite(me) == Some(false);
    let mut assists = 0;
    for event in events {
        match event {
            RawEvent::ChampionKill { killer, victim, assisters, .. } => {
                // Only assists count toward a run: the player's own kill or death ends it.
                if is_me(killer) || is_me(victim) {
                    assists = 0;
                } else if assisters.iter().any(|a| is_me(a)) {
                    assists += 1;
                    if assists == ASSISTS_IN_A_ROW {
                        feats.assist_runs += 1;
                        assists = 0;
                    }
                }
            }
            RawEvent::Multikill { killer, streak, .. } if *streak >= 5 && is_me(killer) => feats.pentas += 1,
            RawEvent::BaronKill(monster) | RawEvent::HeraldKill(monster) | RawEvent::DragonKill(monster)
                if is_me(&monster.killer) =>
            {
                let stolen = monster.stolen.eq_ignore_ascii_case("true");
                feats.smiteless_steals += u32::from(stolen && without_smite);
                let baron = matches!(event, RawEvent::BaronKill(_));
                feats.solo_barons += u32::from(baron && monster.assisters.is_empty());
            }
            RawEvent::InhibKilled { inhibitor, .. } => {
                feats.lost_inhibitor |= side_of(inhibitor) == Some(me.team.as_str());
            }
            _ => {}
        }
    }
    feats
}

/// Whole seconds since the game started, from an event's time.
fn whole(time: f64) -> u32 {
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "game time is positive and small")]
    let at = time.max(0.0) as u32;
    at
}

/// Voidgrubs one team takes within this many seconds of the first make one line of the feed.
const GRUBS_TOGETHER: u32 = 60;

/// The kill feed from the local player's side: their kills and assists, and every objective with
/// the team that took it. A monster goes to its killer's team; a structure to the team its name
/// does not give, whoever's minion or champion struck last.
fn feed(events: &[RawEvent], players: &[RawPlayer], me: &RawPlayer) -> Vec<Moment> {
    let player = |name: &str| named(players, name);
    let is_me = |name: &str| player(name).is_some_and(|p| p.riot_id == me.riot_id);
    let mut feed: Vec<Moment> = Vec::new();
    for event in events {
        let (time, objective, ours, stolen) = match event {
            RawEvent::ChampionKill { time, killer, victim, assisters } => {
                let Some(victim) = player(victim).and_then(champion) else { continue };
                let at = whole(*time);
                if is_me(killer) {
                    feed.push(Moment::Kill { at, victim, streak: 1, ace: false });
                } else if assisters.iter().any(|a| is_me(a)) {
                    feed.push(Moment::Assist { at, victim });
                }
                continue;
            }
            RawEvent::Multikill { time, killer, streak } if is_me(killer) => {
                if let Some(Moment::Kill { streak: made, .. }) = kill_at(&mut feed, *time) {
                    *made = *streak;
                }
                continue;
            }
            RawEvent::Ace { time, acer } if is_me(acer) => {
                if let Some(Moment::Kill { ace, .. }) = kill_at(&mut feed, *time) {
                    *ace = true;
                }
                continue;
            }
            RawEvent::BaronKill(m) | RawEvent::HeraldKill(m) | RawEvent::DragonKill(m) | RawEvent::HordeKill(m) => {
                let Some(killer) = player(&m.killer) else { continue };
                let objective = match event {
                    RawEvent::BaronKill(_) => Objective::Baron,
                    RawEvent::HeraldKill(_) => Objective::Herald,
                    RawEvent::HordeKill(_) => Objective::Voidgrub,
                    _ => Objective::dragon(&m.element),
                };
                (m.time, objective, killer.team == me.team, m.stolen.eq_ignore_ascii_case("true"))
            }
            RawEvent::TurretKilled { time, turret: structure }
            | RawEvent::InhibKilled { time, inhibitor: structure } => {
                let Some(side) = side_of(structure) else { continue };
                let tower = matches!(event, RawEvent::TurretKilled { .. });
                (*time, if tower { Objective::Tower } else { Objective::Inhibitor }, side != me.team, false)
            }
            _ => continue,
        };
        let at = whole(time);
        match feed.last_mut() {
            Some(Moment::Objective { at: first, objective: Objective::Voidgrub, ours: same, count, .. })
                if objective == Objective::Voidgrub && *same == ours && at.saturating_sub(*first) <= GRUBS_TOGETHER =>
            {
                *count += 1;
            }
            _ => feed.push(Moment::Objective { at, objective, ours, stolen, count: 1 }),
        }
    }
    feed
}

/// The latest line of `feed`, when it is a kill at `time`, which a multikill or an ace follows.
fn kill_at(feed: &mut [Moment], time: f64) -> Option<&mut Moment> {
    feed.last_mut().filter(|m| matches!(m, Moment::Kill { at, .. } if at.abs_diff(whole(time)) <= 1))
}

/// Whether the player took Smite; `None` when the game does not name both spells.
fn carries_smite(player: &RawPlayer) -> Option<bool> {
    let spells = &player.summoner_spells;
    let [one, two] = [&spells.summoner_spell_one, &spells.summoner_spell_two].map(Option::as_ref);
    Some([one?, two?].iter().any(|s| s.raw_display_name.contains("SummonerSmite")))
}

/// The team a structure belongs to, by its name: `Inhib_TChaos_L1_P1_...`, or `Barracks_T2_L1` in
/// older games, is CHAOS's.
fn side_of(structure: &str) -> Option<&'static str> {
    structure.split('_').find_map(|part| match part {
        "TOrder" | "T1" => Some("ORDER"),
        "TChaos" | "T2" => Some("CHAOS"),
        _ => None,
    })
}

fn champion(player: &RawPlayer) -> Option<String> {
    Some(champion_id(&player.raw_champion_name)?.to_owned())
}

/// The champion's Data Dragon id in the game's raw name. The game names most champions
/// `game_character_displayname_Ahri`, and some, Aatrox among them, `Character_Aatrox_Name`.
fn champion_id(raw: &str) -> Option<&str> {
    raw.strip_prefix(CHAMPION_PREFIX)
        .or_else(|| raw.strip_prefix("Character_")?.strip_suffix("_Name"))
        .filter(|id| !id.is_empty())
}

/// The skin number, while the skin's name, if the game sends one, names the player's champion.
fn skin(player: &RawPlayer) -> Option<u16> {
    let skin = player.skin_id?;
    let Some(name) = &player.raw_skin_name else { return Some(skin) };
    let owner = match name.strip_prefix(SKIN_PREFIX) {
        Some(named) => named.rsplit_once('_').map(|(champion, _)| champion),
        None => champion_id(name),
    };
    (owner == champion_id(&player.raw_champion_name)).then_some(skin)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// Snapshots from a recorded ranked game, trimmed to the fields read here.
    fn fixture(name: &str) -> Value {
        let path = format!("{}/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    /// A real ranked game named Aatrox `Character_Aatrox_Name`; before this, one such player left
    /// Crit with no snapshot at all, the whole game long.
    #[test]
    fn reads_champions_the_game_names_the_newer_way() {
        let mut data = fixture("mid");
        data["allPlayers"][0]["rawChampionName"] = "Character_Aatrox_Name".into();
        data["allPlayers"][0]["rawSkinName"] = "game_character_displayname_Aatrox".into();
        data["allPlayers"][0]["skinID"] = 0.into();

        let game = parse(&data).expect("a snapshot despite the newer name");
        let aatrox = game.players.iter().find(|p| p.champion == "Aatrox").expect("Aatrox is read");
        assert_eq!(aatrox.skin, Some(0));
        assert_eq!(game.champion, "Viego");
        assert_eq!(champion_id("Character__Name"), None);
        assert_eq!(champion_id("something_else"), None);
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
    fn explains_each_of_the_players_deaths() {
        let mid = parse(&fixture("mid")).unwrap();
        assert_eq!(mid.current_gold, 412);
        assert_eq!(
            mid.my_deaths,
            [DeathEvent { at: 412, killer: Some("Jax".into()), killer_level: Some(8), enemies: 2 }],
            "a kill by the player, a dragon and a malformed kill are not deaths"
        );
        assert_eq!(mid.won, None);

        let late = parse(&fixture("late")).unwrap();
        assert_eq!(late.my_deaths.len(), late.deaths as usize, "one event for each death on the scoreboard");
        let summary: Vec<_> = late.my_deaths.iter().map(|d| (d.at, d.killer.as_deref(), d.enemies)).collect();
        assert_eq!(
            summary,
            [
                (412, Some("Jax"), 2),
                (905, Some("Akali"), 3),
                (1203, None, 0),
                (1450, Some("Pantheon"), 1),
                (1702, Some("Caitlyn"), 4),
            ],
            "names match by Riot ID or game name, and a turret is no champion"
        );
    }

    /// A ranked game's snapshot a second after the player's second death, names replaced.
    #[test]
    fn reads_the_respawn_countdown_the_vision_score_and_the_lane_opponent() {
        let dead = parse(&fixture("dead")).unwrap();
        assert!(dead.respawn.is_some_and(|s| (s - 23.73).abs() < 0.01), "{:?}", dead.respawn);
        assert_eq!(dead.vision_score, 10, "10.31, a point once it is whole");
        assert_eq!(dead.my_deaths.len(), dead.deaths as usize);
        assert_eq!(
            dead.my_deaths.last(),
            Some(&DeathEvent { at: 753, killer: Some("KogMaw".into()), killer_level: Some(8), enemies: 3 })
        );
        let opponent = dead.lane_opponent().unwrap();
        assert_eq!((opponent.champion.as_str(), opponent.level), ("JarvanIV", 8), "the enemy jungler");
        assert!(opponent.items.contains(&6698), "Profane Hydra, on the scoreboard");

        let alive = parse(&fixture("mid")).unwrap();
        assert_eq!((alive.respawn, alive.vision_score), (None, 0), "alive, and a snapshot with no vision score");
        assert_eq!(LiveGame { position: None, ..dead }.lane_opponent(), None, "no role, no lane opponent");
    }

    #[test]
    fn keeps_the_players_own_kills_with_the_multikills_and_aces_they_made() {
        let ended = parse(&fixture("ended")).unwrap();
        assert_eq!(
            ended.my_kills,
            Kills { name: "Myself".into(), each: vec![Kill { at: 301.2, streak: 1, ace: false }] },
            "kills on the player, by others and without a victim are not theirs"
        );

        let mut data = fixture("ended");
        let kill = |at: f64, killer: &str| json!({ "EventName": "ChampionKill", "EventTime": at, "KillerName": killer, "VictimName": "Player1", "Assisters": [] });
        data["events"]["Events"].as_array_mut().unwrap().extend([
            kill(1500.0, "Myself#CRIT"),
            kill(1504.5, "Myself"),
            json!({ "EventName": "Multikill", "EventTime": 1504.5, "KillerName": "Myself", "KillStreak": 2 }),
            json!({ "EventName": "Ace", "EventTime": 1504.5, "Acer": "Myself", "AcingTeam": "ORDER" }),
            kill(1600.0, "Player2"),
            json!({ "EventName": "Multikill", "EventTime": 1600.0, "KillerName": "Player2", "KillStreak": 3 }),
            json!({ "EventName": "Ace", "EventTime": 1600.0, "Acer": "Player2", "AcingTeam": "CHAOS" }),
            json!({ "EventName": "Multikill", "EventTime": 1700.0, "KillerName": "Myself", "KillStreak": 3 }),
        ]);
        let kills = parse(&data).unwrap().my_kills.each;
        assert_eq!(
            kills[1..],
            [Kill { at: 1500.0, streak: 1, ace: false }, Kill { at: 1504.5, streak: 2, ace: true }],
            "another's multikill and ace are not the player's, nor one with no kill of theirs at its time"
        );

        let me = data["allPlayers"].as_array_mut().unwrap().iter_mut().find(|p| p["riotId"] == "Myself#CRIT").unwrap();
        me["riotIdGameName"] = "Moi".into();
        data["events"]["Events"].as_array_mut().unwrap().push(kill(1800.0, "Moi"));
        let named = parse(&data).unwrap().my_kills;
        assert_eq!((named.name.as_str(), named.each.len()), ("Moi", 4), "the game name as the game gives it");
    }

    #[test]
    fn reads_the_runes_the_player_wears_when_the_game_names_them() {
        assert_eq!(parse(&fixture("mid")).unwrap().runes, None, "a snapshot without them");

        let rune = |id: u32| serde_json::json!({ "id": id, "displayName": "x", "rawDescription": "y" });
        let general = [8112, 8126, 8138, 8135, 8226, 8237].map(rune);
        let mut data = fixture("mid");
        data["activePlayer"]["fullRunes"] = serde_json::json!({
            "keystone": rune(8112),
            "generalRunes": general,
            "primaryRuneTree": rune(8100),
            "secondaryRuneTree": rune(8200),
            "statRunes": [{ "id": 5008 }, { "id": 5008 }, { "id": 5001 }],
        });
        let runes = parse(&data).unwrap().runes.unwrap();
        assert_eq!((runes.primary_style, runes.sub_style), (8100, 8200));
        assert_eq!(runes.runes, [8112, 8126, 8138, 8135, 8226, 8237]);
        assert_eq!(runes.shards, [5008, 5008, 5001]);

        data["activePlayer"]["fullRunes"] = serde_json::json!({ "generalRunes": "none" });
        assert_eq!(parse(&data).unwrap().runes, None, "runes of another shape are left out, not the snapshot");
    }

    #[test]
    fn knows_the_result_once_the_game_ends() {
        assert_eq!(parse(&fixture("ended")).unwrap().won, Some(true));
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
        assert_eq!(game.players[0].riot_id.as_ref().unwrap().tag_line, "CRIT");
        let champions = |g: &LiveGame| g.players.iter().map(|p| p.champion.clone()).collect::<Vec<_>>();
        assert_eq!(champions(&game), champions(&parse(&fixture("mid")).unwrap()), "the same order all game");
    }

    /// While Viego possesses a champion, the game names that champion with Viego's skin.
    #[test]
    fn reads_each_players_skin_but_never_another_champions() {
        let game = parse(&fixture("possessed")).unwrap();

        let skins: Vec<_> = game.players.iter().map(|p| (p.champion.as_str(), p.skin)).collect();
        assert_eq!(
            skins,
            [
                ("Kennen", Some(4)),
                ("Brand", None),
                ("Ahri", Some(0)),
                ("MissFortune", Some(18)),
                ("Leona", Some(0)),
                ("Darius", Some(15)),
                ("JarvanIV", Some(7)),
                ("Brand", Some(0)),
                ("KogMaw", Some(0)),
                ("Teemo", Some(16)),
            ]
        );
        assert!(game.players[1].is_me);
    }

    #[test]
    fn a_skin_without_its_name_is_taken_as_sent() {
        let mut data = fixture("possessed");
        let me = data["allPlayers"].as_array_mut().unwrap().iter_mut().find(|p| p["riotId"] == "Myself#CRIT").unwrap();
        me.as_object_mut().unwrap().remove("rawSkinName");
        assert_eq!(parse(&data).unwrap().players[1].skin, Some(18));

        let silent = parse(&fixture("loading")).unwrap();
        assert!(silent.players.iter().all(|p| p.skin.is_none()), "a game that names no skin has none");
    }

    #[test]
    fn a_possession_keeps_the_player_as_themselves() {
        let possessed = fixture("possessed");
        let as_viego = |items: Value| {
            let mut data = possessed.clone();
            let me =
                data["allPlayers"].as_array_mut().unwrap().iter_mut().find(|p| p["riotId"] == "Myself#CRIT").unwrap();
            me["rawChampionName"] = "game_character_displayname_Viego".into();
            me["items"] = items;
            parse(&data).unwrap()
        };
        let mut own = Own::default();
        let seen = [
            as_viego(json!([{ "itemID": 1103 }, { "itemID": 3340 }])),
            parse(&possessed).unwrap(),
            as_viego(json!([{ "itemID": 1103 }, { "itemID": 3340 }, { "itemID": 1036 }])),
        ]
        .map(|game| {
            let game = own.follow(game);
            let me = game.players.iter().find(|p| p.is_me).unwrap();
            (game.champion.clone(), game.items.clone(), me.champion.clone(), me.skin)
        });

        let viego = |items: Vec<u32>| ("Viego".to_owned(), items, "Viego".to_owned(), Some(18));
        assert_eq!(
            seen,
            [viego(vec![1103, 3340]), viego(vec![1103, 3340]), viego(vec![1103, 3340, 1036])],
            "Brand's Tear of the Goddess is not the player's, and the items bought after show"
        );
    }

    #[test]
    fn bots_have_no_riot_id() {
        let mut data = fixture("loading");
        data["allPlayers"][0]["isBot"] = true.into();
        let game = parse(&data).unwrap();
        assert_eq!(game.players.iter().filter(|p| p.riot_id.is_none()).count(), 1);
    }

    #[test]
    fn keeps_both_teams_scoreboard_blue_side_first_with_the_result() {
        let game = parse(&fixture("ended")).unwrap();
        let champions = |t: &Team| t.players.iter().map(|p| p.champion.clone()).collect::<Vec<_>>();
        assert_eq!(champions(&game.teams[0]), ["Pantheon", "Jax", "Akali", "Caitlyn", "Lux"]);
        assert_eq!(champions(&game.teams[1]), ["Ahri", "Viego", "Jayce", "Lissandra", "Brand"]);
        assert_eq!(game.teams.each_ref().map(|t| t.won), [Some(false), Some(true)], "the player won on red");
        let me: Vec<_> = game.teams.iter().flat_map(|t| &t.players).filter(|p| p.me).collect();
        assert_eq!((me.len(), me[0].champion.as_str(), me[0].level, me[0].deaths, me[0].cs), (1, "Viego", 16, 5, 200));
        assert!(parse(&fixture("mid")).unwrap().teams.iter().all(|t| t.won.is_none()), "before the end");
    }

    #[test]
    fn a_line_holds_the_score_items_by_slot_vision_and_skin_but_no_gold_damage_wards_or_spells() {
        let player = |riot_id: &str, champion: &str, team: &str, bot: bool| {
            serde_json::json!({
                "riotId": riot_id, "isBot": bot, "team": team, "position": "", "level": 11, "skinID": 3,
                "rawChampionName": format!("game_character_displayname_{champion}"),
                "scores": { "kills": 4, "deaths": 2, "assists": 7, "creepScore": 130, "wardScore": 17.83 },
                "items": [{ "itemID": 3340, "slot": 6 }, { "itemID": 1055, "slot": 0 }, { "itemID": 3006, "slot": 3 }]
            })
        };
        let data = serde_json::json!({
            "gameData": { "gameTime": 900.0 },
            "activePlayer": { "riotId": "Myself#CRIT", "level": 11, "abilities": {
                "Q": { "abilityLevel": 5 }, "W": { "abilityLevel": 1 }, "E": { "abilityLevel": 2 }, "R": { "abilityLevel": 2 }
            } },
            "allPlayers": [player("Myself#CRIT", "Jinx", "ORDER", false), player("Jarvis", "Annie", "CHAOS", true)],
        });
        let game = parse(&data).unwrap();
        assert_eq!(
            game.teams[0].players,
            [Line {
                riot_id: RiotId::parse("Myself#CRIT"),
                champion: "Jinx".into(),
                role: None,
                level: 11,
                kills: 4,
                deaths: 2,
                assists: 7,
                cs: 130,
                gold: None,
                damage: None,
                damage_taken: None,
                damage_turrets: None,
                damage_objectives: None,
                vision: Some(17),
                wards_placed: None,
                wards_killed: None,
                items: [1055, 0, 0, 3006, 0, 0, 3340],
                spells: None,
                skin: Some(3),
                me: true,
            }]
        );
        assert_eq!(game.teams[1].players[0].riot_id, None, "a bot has no Riot ID");
    }

    /// A game the player, `Myself` on blue without Smite, won after trailing 3 to 18, with
    /// `events` in its kill feed.
    fn feed(events: &[serde_json::Value]) -> serde_json::Value {
        let player = |riot_id: &str, team: &str, kills: u16, spells: [&str; 2]| {
            let spell =
                |name: &str| json!({ "rawDisplayName": format!("GeneratedTip_SummonerSpell_{name}_DisplayName") });
            json!({
                "riotId": riot_id, "team": team, "level": 16, "position": "",
                "rawChampionName": "game_character_displayname_Ahri",
                "scores": { "kills": kills, "deaths": 0, "assists": 3, "creepScore": 200 }, "items": [],
                "summonerSpells": { "summonerSpellOne": spell(spells[0]), "summonerSpellTwo": spell(spells[1]) }
            })
        };
        let mut events = events.to_vec();
        events.push(json!({ "EventName": "GameEnd", "Result": "Win" }));
        json!({
            "gameData": { "gameTime": 1_250.0 },
            "activePlayer": { "riotId": "Myself#CRIT", "level": 16, "abilities": {
                "Q": { "abilityLevel": 5 }, "W": { "abilityLevel": 5 }, "E": { "abilityLevel": 3 }, "R": { "abilityLevel": 3 }
            } },
            "allPlayers": [
                player("Myself#CRIT", "ORDER", 2, ["SummonerFlash", "SummonerDot"]),
                player("Friend#CRIT", "ORDER", 1, ["SummonerFlash", "SummonerSmite"]),
                player("Foe#CRIT", "CHAOS", 18, ["SummonerFlash", "SummonerSmiteAvatarOffensive"]),
            ],
            "events": { "Events": events }
        })
    }

    fn kill(killer: &str, victim: &str, assisters: &[&str]) -> serde_json::Value {
        json!({ "EventName": "ChampionKill", "EventTime": 600.0, "KillerName": killer, "VictimName": victim, "Assisters": assisters })
    }

    fn monster(name: &str, killer: &str, stolen: bool, assisters: &[&str]) -> serde_json::Value {
        let stolen = if stolen { "True" } else { "False" };
        json!({ "EventName": name, "EventTime": 900.0, "KillerName": killer, "Stolen": stolen, "Assisters": assisters })
    }

    #[test]
    fn an_ordinary_game_proves_its_length_deaths_result_and_deficit_and_nothing_else() {
        let feats = parse(&feed(&[kill("Friend", "Foe", &["Myself"]), kill("Foe", "Myself", &[])])).unwrap().feats;
        assert_eq!(
            feats,
            Feats { won: true, deaths: 0, seconds: 1250, kill_deficit: 15, ..Feats::default() },
            "the deficit is the scoreboard's now"
        );
        assert!(!parse(&fixture("mid")).unwrap().feats.won);
    }

    #[test]
    fn the_kill_feed_proves_pentas_steals_solo_barons_lost_inhibitors_and_runs_of_assists() {
        let mut events = vec![
            json!({ "EventName": "Multikill", "EventTime": 700.0, "KillerName": "Myself", "KillStreak": 5 }),
            json!({ "EventName": "Multikill", "EventTime": 701.0, "KillerName": "Myself", "KillStreak": 4 }),
            json!({ "EventName": "Multikill", "EventTime": 702.0, "KillerName": "Foe", "KillStreak": 5 }),
            monster("BaronKill", "Myself", true, &[]),
            monster("BaronKill", "Myself", false, &["Friend"]),
            monster("HeraldKill", "Myself", true, &["Friend"]),
            monster("DragonKill", "Friend", true, &["Myself"]),
            json!({ "EventName": "InhibKilled", "EventTime": 1_000.0, "KillerName": "Foe", "InhibKilled": "Inhib_TChaos_L1_P1_1931666598_0_1073741882" }),
        ];
        // Eleven assists, a kill that ends the run, then twelve.
        events.extend((0..11).map(|_| kill("Friend", "Foe", &["Myself"])));
        events.push(kill("Myself", "Foe", &["Friend"]));
        events.extend((0..12).map(|_| kill("Friend", "Foe", &["Friend", "Myself"])));
        let feats = parse(&feed(&events)).unwrap().feats;
        assert_eq!(
            (feats.pentas, feats.smiteless_steals, feats.solo_barons, feats.assist_runs, feats.lost_inhibitor),
            (1, 2, 1, 1, false),
            "only the enemy's inhibitor fell"
        );

        events.push(json!({ "EventName": "InhibKilled", "EventTime": 1_100.0, "KillerName": "Foe", "InhibKilled": "Barracks_T1_L1" }));
        assert!(parse(&feed(&events)).unwrap().feats.lost_inhibitor, "the older name of the player's own");
    }

    #[test]
    fn a_steal_is_not_proven_without_smite_when_the_game_does_not_name_the_spells() {
        let mut data = feed(&[monster("DragonKill", "Myself", true, &[])]);
        data["allPlayers"][0].as_object_mut().unwrap().remove("summonerSpells");
        assert_eq!(parse(&data).unwrap().feats.smiteless_steals, 0);
        let mut data = feed(&[monster("DragonKill", "Myself", true, &[])]);
        data["allPlayers"][0]["summonerSpells"]["summonerSpellTwo"]["rawDisplayName"] =
            "GeneratedTip_SummonerSpell_SummonerSmite_DisplayName".into();
        assert_eq!(parse(&data).unwrap().feats.smiteless_steals, 0, "a jungler's steal may be Smite's");
    }

    #[test]
    fn the_feed_keeps_the_players_takedowns_and_every_objective_with_the_side_that_took_it() {
        let at = |mut event: serde_json::Value, time: f64| {
            event["EventTime"] = time.into();
            event
        };
        let taken = |name: &str, killer: &str, time: f64| json!({ "EventName": name, "EventTime": time, "KillerName": killer, "Assisters": [] });
        // The event names the structure under its own name: `"TurretKilled": "Turret_TChaos_L1_P3_..."`.
        let structure = |name: &str, team: &str, time: f64| {
            let mut event = taken(name, "Minion_T200L1S37N0123", time);
            event[name] = format!("{team}_L1_P3_1931666598_0_1073741882").into();
            event
        };
        let dragon = |element: &str, killer: &str, time: f64| {
            let mut event = taken("DragonKill", killer, time);
            event["DragonType"] = element.into();
            event
        };
        let events = [
            at(kill("Myself", "Foe", &[]), 300.4),
            json!({ "EventName": "Multikill", "EventTime": 300.4, "KillerName": "Myself", "KillStreak": 2 }),
            json!({ "EventName": "Ace", "EventTime": 300.4, "Acer": "Myself", "AcingTeam": "ORDER" }),
            at(kill("Friend", "Foe", &["Myself"]), 310.0),
            at(kill("Foe", "Friend", &[]), 320.0),
            at(kill("Foe", "Myself", &["Foe"]), 325.0),
            at(kill("Myself", "Nobody", &[]), 326.0),
            taken("HordeKill", "Friend", 330.0),
            taken("HordeKill", "Friend", 345.0),
            taken("HordeKill", "Friend", 389.0),
            taken("HordeKill", "Foe", 391.0),
            taken("HordeKill", "Foe", 600.0),
            dragon("Water", "Friend", 400.0),
            dragon("Elder", "Foe", 1_900.0),
            dragon("Lightning", "Myself", 1_950.0),
            at(monster("BaronKill", "Foe", true, &[]), 1_500.0),
            at(monster("HeraldKill", "Myself", false, &["Friend"]), 800.0),
            taken("DragonKill", "SRU_Dragon_Water", 401.0),
            structure("TurretKilled", "Turret_TChaos", 900.0),
            structure("TurretKilled", "Turret_TOrder", 910.0),
            structure("InhibKilled", "Inhib_TOrder", 920.0),
            structure("TurretKilled", "Turret_Unknown", 930.0),
        ];
        let mut data = feed(&events);
        data["allPlayers"][2]["rawChampionName"] = "game_character_displayname_Zed".into();
        let objective = |at: u32, objective: Objective, ours: bool, count: u8| Moment::Objective {
            at,
            objective,
            ours,
            stolen: false,
            count,
        };
        assert_eq!(
            parse(&data).unwrap().feed,
            [
                Moment::Kill { at: 300, victim: "Zed".into(), streak: 2, ace: true },
                Moment::Assist { at: 310, victim: "Zed".into() },
                objective(330, Objective::Voidgrub, true, 3),
                objective(391, Objective::Voidgrub, false, 1),
                objective(600, Objective::Voidgrub, false, 1),
                objective(400, Objective::OceanDragon, true, 1),
                objective(1_900, Objective::ElderDragon, false, 1),
                objective(1_950, Objective::Dragon, true, 1),
                Moment::Objective { at: 1_500, objective: Objective::Baron, ours: false, stolen: true, count: 1 },
                objective(800, Objective::Herald, true, 1),
                objective(900, Objective::Tower, true, 1),
                objective(910, Objective::Tower, false, 1),
                objective(920, Objective::Inhibitor, false, 1),
            ],
            "deaths, others' kills, a kill of no one, a monster's own name and a structure of no team are not lines; \
             grubs within a minute of the first are one line, another team's or a later one's are not"
        );

        let ended = parse(&fixture("ended")).unwrap();
        let kills: Vec<u32> = ended.feed.iter().filter(|m| matches!(m, Moment::Kill { .. })).map(at_of).collect();
        let announced: Vec<u32> = ended.my_kills.each.iter().map(|k| whole(k.at)).collect();
        assert_eq!(kills, announced, "the same kills the clips are made from");
    }

    fn at_of(moment: &Moment) -> u32 {
        match moment {
            Moment::Kill { at, .. } | Moment::Assist { at, .. } | Moment::Objective { at, .. } => *at,
        }
    }

    #[test]
    fn not_a_game_says_why() {
        let loading = json!({ "errorCode": "RESOURCE_NOT_FOUND", "httpStatus": 404 });
        assert_eq!(parse(&loading).unwrap_err().to_string(), "snapshot: missing field `gameData`");
        let mut spectating = fixture("mid");
        spectating["activePlayer"]["riotId"] = "someone else".into();
        assert_eq!(parse(&spectating).unwrap_err().to_string(), "activePlayer.riotId: not among allPlayers");
    }

    #[test]
    fn a_snapshot_without_what_following_the_game_needs_says_where() {
        type Break = fn(&mut Value);
        let cases: [(Break, &str); 4] = [
            (|d| d["gameData"] = json!({}), "gameData: missing field `gameTime`"),
            (
                |d| {
                    d["allPlayers"][3].as_object_mut().unwrap().remove("team");
                },
                "allPlayers[3]: missing field `team`",
            ),
            (
                |d| d["allPlayers"][3]["team"] = 100.into(),
                "allPlayers[3].team: invalid type: integer `100`, expected a string",
            ),
            (
                |d| d["allPlayers"][6]["rawChampionName"] = "Viego".into(),
                "allPlayers[6].rawChampionName: names no champion: Viego",
            ),
        ];
        for (break_it, why) in cases {
            let mut data = fixture("mid");
            break_it(&mut data);

            assert_eq!(read(&data).unwrap_err().to_string(), why);
        }
    }

    #[test]
    fn an_error_never_holds_a_string_from_the_snapshot() {
        for name in ["Myself#CRIT", "Quo\"ted#CRIT", "Tick`ed#CRIT"] {
            let mut data = fixture("mid");
            data["gameData"]["gameTime"] = name.into();

            let error = parse(&data).unwrap_err().to_string();

            assert_eq!(error, "gameData.gameTime: invalid type: string \"…\", expected f64", "{name}");
        }
        assert_eq!(
            scrub("unknown variant `Myself#CRIT`, expected one of `Win`; missing field `team`; integer `-3`, \"cut"),
            "unknown variant `…`, expected one of `…`; missing field `team`; integer `-3`, \"…\"",
            "a field Crit reads and a number stay"
        );
    }

    #[test]
    fn another_player_whose_champion_has_no_name_crit_reads_is_left_out_not_the_snapshot() {
        let mut data = fixture("mid");
        data["allPlayers"][0]["rawChampionName"] = "Character_Zed".into();
        data["allPlayers"][3]["rawChampionName"] = "Player3#CRIT".into();

        let snapshot = read(&data).unwrap();

        assert_eq!(
            snapshot.skipped.iter().map(ToString::to_string).take(2).collect::<Vec<_>>(),
            [
                "allPlayers[0].rawChampionName: names no champion: Character_Zed",
                "allPlayers[3].rawChampionName: names no champion: …",
            ],
            "the raw name, unless it may be something else than a champion's"
        );
        let expected = parse(&fixture("mid")).unwrap();
        let others = |game: &LiveGame| game.players.iter().filter(|p| p.riot_id.is_some()).count();
        assert_eq!(others(&snapshot.game), others(&expected) - 2);
        assert_eq!(snapshot.game.champion, expected.champion);
        assert_eq!(snapshot.game.teams.iter().map(|t| t.players.len()).sum::<usize>(), 8);
    }

    #[test]
    fn an_odd_event_or_optional_field_is_left_out_not_the_snapshot() {
        let clean = fixture("mid");
        let mut data = clean.clone();
        let events = data["events"]["Events"].as_array_mut().unwrap();
        let odd = events.len();
        events.extend([
            json!({ "EventName": "ChampionKill", "EventTime": "Myself#CRIT", "KillerName": "Player0", "VictimName": "Myself" }),
            json!({ "EventName": "SomethingNew", "Anything": [1, 2] }),
            json!({ "EventID": 9 }),
        ]);
        let other = &mut data["allPlayers"][0];
        other["level"] = Value::Null;
        other["scores"]["wardScore"] = "Myself#CRIT".into();
        other["items"] = json!([{ "itemID": "Myself#CRIT" }, { "itemID": 3340 }]);
        other["summonerSpells"] = json!("none");

        let snapshot = read(&data).unwrap();

        let mut skipped = read(&clean).unwrap().skipped;
        skipped.extend([
            ParseError::at(format!("events.Events[{odd}]"), "ChampionKill: invalid type: string \"…\", expected f64"),
            ParseError::at(format!("events.Events[{}]", odd + 2), "missing field `EventName`"),
        ]);
        assert_eq!(snapshot.skipped, skipped, "an event of a name Crit does not read is no error");
        let expected = parse(&clean).unwrap();
        assert_eq!(snapshot.game.feed, expected.feed, "every other event reads as before");
        assert_eq!(snapshot.game.players, expected.players);
        let line = snapshot.game.teams[0].players.iter().find(|l| l.riot_id == RiotId::parse("Player0#CRIT")).unwrap();
        assert_eq!((line.level, line.vision, line.items[0]), (0, None, 3340), "each odd field reads as missing");
    }
}

//! Turns a ranked match and its timeline into one row per player: what they played, how it went,
//! and the build they followed.

use crit_types::{Ability, ChampionId, Patch, Role, RunePage};
use serde::{Deserialize, Serialize};

use crate::badges::{self, Stats};
use crate::ddragon::ItemKinds;

pub const RANKED_SOLO: u16 = 420;
/// Purchases before minions spawn make up the starting items.
const STARTING_WINDOW_MS: u64 = 60_000;
/// Boots and three legendaries.
const CORE_ITEMS: usize = 4;
/// Fewer skill points than this say too little about which ability is maxed first.
const MIN_SKILL_POINTS: usize = 6;
const MILLIS_A_DAY: u64 = 86_400_000;

/// A ranked game, as stored.
#[derive(Debug, Clone, PartialEq)]
pub struct Game {
    pub id: String,
    pub patch: Patch,
    /// How long the game ran.
    pub seconds: u32,
    /// The day the game was played, in days since the Unix epoch by UTC; 0 when Riot does not say.
    pub day: u32,
    pub picks: Vec<Pick>,
    pub bans: Vec<ChampionId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pick {
    pub champion: ChampionId,
    pub role: Role,
    pub win: bool,
    pub runes: RunePage,
    /// Flash first when taken, so the same pair on other keys counts as one.
    pub spells: [u32; 2],
    /// The basic abilities in the order they were maxed. `None` for very short games.
    pub skill_priority: Option<[Ability; 3]>,
    pub starting_items: Vec<u32>,
    pub core_items: Vec<u32>,
    /// The enemy in the same role.
    #[serde(default)]
    pub opponent: Option<ChampionId>,
    /// Seconds into the game each of `core_items` was bought.
    #[serde(default)]
    pub core_item_times: Vec<u32>,
    /// The first legendary of `core_items`: with the keystone, what a build is known by. `None`
    /// without one, and for picks crawled before it was kept.
    #[serde(default)]
    pub first_legendary: Option<u32>,
    /// Minions and monsters killed by the end of each minute, from minute 1, up to `PACE_MINUTES`.
    #[serde(default)]
    pub cs: Vec<u16>,
    /// Gold earned by the end of each minute, alongside `cs`.
    #[serde(default)]
    pub gold: Vec<u32>,
    /// The ids of the badges earned. `None` for picks crawled before badges existed.
    #[serde(default)]
    pub badges: Option<Vec<String>>,
    /// Damage dealt to champions: physical, magic and true. `None` for picks crawled before it
    /// was kept.
    #[serde(default)]
    pub damage: Option<[u32; 3]>,
}

#[derive(Deserialize)]
pub struct Match {
    pub metadata: Metadata,
    pub info: Info,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    pub match_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub queue_id: u16,
    /// Such as `16.23.512.4891`.
    pub game_version: String,
    /// Seconds.
    #[serde(default)]
    pub game_duration: u32,
    /// When the game was made, in Unix milliseconds.
    #[serde(default)]
    pub game_creation: u64,
    #[serde(default)]
    teams: Vec<Team>,
    participants: Vec<Participant>,
}

#[derive(Deserialize)]
struct Team {
    #[serde(default)]
    bans: Vec<Ban>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ban {
    /// -1 when the team banned nothing.
    champion_id: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
#[expect(clippy::struct_field_names, reason = "named after match-v5's fields")]
struct Participant {
    participant_id: u32,
    #[serde(default)]
    team_id: u32,
    champion_id: u32,
    #[serde(default)]
    team_position: String,
    win: bool,
    #[serde(default)]
    game_ended_in_early_surrender: bool,
    summoner1_id: u32,
    summoner2_id: u32,
    perks: Perks,
    #[serde(default)]
    challenges: serde_json::Map<String, serde_json::Value>,
    /// The rest of match-v5's fields, for badges.
    #[serde(flatten)]
    fields: serde_json::Map<String, serde_json::Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Perks {
    stat_perks: StatPerks,
    styles: Vec<Style>,
}

#[derive(Deserialize)]
struct StatPerks {
    offense: u32,
    flex: u32,
    defense: u32,
}

#[derive(Deserialize)]
#[expect(clippy::struct_field_names, reason = "named after match-v5's fields")]
struct Style {
    description: String,
    style: u32,
    selections: Vec<Selection>,
}

#[derive(Deserialize)]
struct Selection {
    perk: u32,
}

#[derive(Deserialize)]
pub struct Timeline {
    info: TimelineInfo,
}

#[derive(Deserialize)]
struct TimelineInfo {
    frames: Vec<Frame>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Frame {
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
    minions_killed: u16,
    #[serde(default)]
    jungle_minions_killed: u16,
    #[serde(default)]
    total_gold: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Event {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    participant_id: u32,
    #[serde(default)]
    timestamp: u64,
    #[serde(default)]
    skill_slot: u8,
    #[serde(default)]
    level_up_type: String,
    #[serde(default)]
    item_id: u32,
}

impl Match {
    /// `major.minor` of the game's version.
    pub fn patch(&self) -> Option<Patch> {
        Patch::from_ddragon_version(&self.info.game_version)
    }

    /// Ranked solo games on Summoner's Rift that counted. Remakes and other queues are `None`.
    pub fn is_countable(&self) -> bool {
        self.info.queue_id == RANKED_SOLO && !self.info.participants.iter().any(|p| p.game_ended_in_early_surrender)
    }
}

/// Every player's row. `None` for games that do not count.
pub fn game(m: &Match, timeline: &Timeline, kinds: &ItemKinds) -> Option<Game> {
    if !m.is_countable() {
        return None;
    }
    let events: Vec<&Event> = timeline.info.frames.iter().flat_map(|f| &f.events).collect();
    // A player without a role or a full rune page is left out, not the whole game.
    let teams: Vec<(u32, Pick)> = m
        .info
        .participants
        .iter()
        .filter_map(|p| {
            let mut pick = pick(p, &events, kinds)?;
            (pick.cs, pick.gold) = minutes(&timeline.info.frames, p.participant_id);
            Some((p.team_id, pick))
        })
        .collect();
    let picks: Vec<Pick> = teams
        .iter()
        .map(|(team, pick)| {
            let opponent =
                teams.iter().find(|(t, other)| t != team && other.role == pick.role).map(|(_, o)| o.champion);
            Pick { opponent, ..pick.clone() }
        })
        .collect();
    if picks.is_empty() {
        return None;
    }
    let mut bans: Vec<ChampionId> = m
        .info
        .teams
        .iter()
        .flat_map(|t| &t.bans)
        .filter_map(|b| u32::try_from(b.champion_id).ok().map(ChampionId))
        .collect();
    bans.sort_unstable();
    bans.dedup();
    let day = u32::try_from(m.info.game_creation / MILLIS_A_DAY).unwrap_or(0);
    Some(Game { id: m.metadata.match_id.clone(), patch: m.patch()?, seconds: m.info.game_duration, day, picks, bans })
}

fn pick(p: &Participant, events: &[&Event], kinds: &ItemKinds) -> Option<Pick> {
    let role = Role::from_team_position(&p.team_position)?;
    let style = |name: &str| p.perks.styles.iter().find(|s| s.description == name);
    let (primary, sub) = (style("primaryStyle")?, style("subStyle")?);
    let mut perks = [0; 9];
    let chosen: Vec<u32> = primary.selections.iter().chain(&sub.selections).map(|s| s.perk).collect();
    if chosen.len() != 6 {
        return None;
    }
    perks[..6].copy_from_slice(&chosen);
    perks[6..].copy_from_slice(&[p.perks.stat_perks.offense, p.perks.stat_perks.flex, p.perks.stat_perks.defense]);

    let mine = || events.iter().filter(|e| e.participant_id == p.participant_id);
    let purchases: Vec<(u64, u32)> =
        mine().filter(|e| e.kind == "ITEM_PURCHASED").map(|e| (e.timestamp, e.item_id)).collect();
    let starting_items = purchases.iter().filter(|(t, _)| *t < STARTING_WINDOW_MS).map(|&(_, id)| id).collect();
    let mut core: Vec<(u64, u32)> = Vec::new();
    for &(time, id) in &purchases {
        let boots_again = kinds.boots.contains(&id) && core.iter().any(|(_, c)| kinds.boots.contains(c));
        if kinds.is_core(id) && !core.iter().any(|&(_, c)| c == id) && !boots_again {
            core.push((time, id));
        }
    }
    core.truncate(CORE_ITEMS);
    let core_items = core.iter().map(|&(_, id)| id).collect();
    let first_legendary = core.iter().map(|&(_, id)| id).find(|id| kinds.legendary.contains(id));
    let core_item_times = core.iter().map(|&(time, _)| u32::try_from(time / 1000).unwrap_or(u32::MAX)).collect();

    let skills: Vec<u8> =
        mine().filter(|e| e.kind == "SKILL_LEVEL_UP" && e.level_up_type == "NORMAL").map(|e| e.skill_slot).collect();

    Some(Pick {
        champion: ChampionId(p.champion_id),
        role,
        win: p.win,
        runes: RunePage { primary_style: primary.style, sub_style: sub.style, perks },
        spells: flash_first([p.summoner1_id, p.summoner2_id]),
        skill_priority: skill_priority(&skills),
        starting_items,
        core_items,
        opponent: None,
        core_item_times,
        first_legendary,
        cs: Vec::new(),
        gold: Vec::new(),
        badges: Some(
            badges::earned(&Stats { fields: &p.fields, challenges: &p.challenges, win: p.win })
                .iter()
                .map(|rule| rule.id.to_owned())
                .collect(),
        ),
        damage: damage(&p.fields),
    })
}

/// Damage to champions by kind, as match-v5 names it. `None` unless all three are there.
fn damage(fields: &serde_json::Map<String, serde_json::Value>) -> Option<[u32; 3]> {
    let of =
        |kind: &str| fields.get(&format!("{kind}DamageDealtToChampions"))?.as_u64().and_then(|n| u32::try_from(n).ok());
    Some([of("physical")?, of("magic")?, of("true")?])
}

/// Pace is followed through the laning phase and mid game, where it says the most.
pub const PACE_MINUTES: usize = 30;

/// CS and gold at the end of each full minute, from the timeline's frames, one a minute.
fn minutes(frames: &[Frame], participant: u32) -> (Vec<u16>, Vec<u32>) {
    let key = participant.to_string();
    frames
        .iter()
        .filter(|f| f.timestamp >= 60_000 && f.timestamp % 60_000 == 0)
        .take(PACE_MINUTES)
        .map_while(|f| f.participant_frames.get(&key))
        .map(|p| (p.minions_killed + p.jungle_minions_killed, p.total_gold))
        .unzip()
}

const FLASH: u32 = 4;

fn flash_first(spells: [u32; 2]) -> [u32; 2] {
    match spells {
        [a, FLASH] => [FLASH, a],
        [FLASH, b] => [FLASH, b],
        [a, b] => [a.min(b), a.max(b)],
    }
}

/// Q, W and E by when they reached rank 5; those never maxed by points taken, then by the first one.
fn skill_priority(slots: &[u8]) -> Option<[Ability; 3]> {
    if slots.len() < MIN_SKILL_POINTS {
        return None;
    }
    let basics = [Ability::Q, Ability::W, Ability::E];
    let mut ranks = [0u8; 3];
    // (point at which it was maxed, points taken, point of its first rank)
    let mut keys = [(usize::MAX, 0u8, usize::MAX); 3];
    for (n, &slot) in slots.iter().enumerate() {
        let Some(i) = usize::from(slot).checked_sub(1).filter(|&i| i < 3) else { continue };
        ranks[i] += 1;
        keys[i].1 = ranks[i];
        keys[i].2 = keys[i].2.min(n);
        if ranks[i] == 5 {
            keys[i].0 = n;
        }
    }
    let mut order = [0, 1, 2];
    order.sort_by_key(|&i| (keys[i].0, std::cmp::Reverse(keys[i].1), keys[i].2));
    Some(order.map(|i| basics[i]))
}

#[cfg(test)]
pub mod tests {
    use Ability::{E, Q, W};
    use serde_json::Value;

    use super::*;
    use crate::ddragon;

    pub fn fixture<T: serde::de::DeserializeOwned>(name: &str) -> T {
        let path = format!("{}/fixtures/riot/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    pub async fn game_fixture(n: u8) -> Option<Game> {
        let kinds = ddragon::tests::kinds().await;
        game(&fixture(&format!("ranked-{n}")), &fixture(&format!("ranked-{n}-timeline")), &kinds)
    }

    #[tokio::test]
    async fn reads_each_players_build_from_the_match_and_timeline() {
        let game = game_fixture(1).await.unwrap();

        assert_eq!((game.id.as_str(), game.patch.as_str()), ("EUW1_7400000001", "16.23"));
        assert_eq!(game.picks.len(), 10);
        let ahri = &game.picks[0];
        assert_eq!(
            *ahri,
            Pick {
                champion: ChampionId(103),
                role: Role::Middle,
                win: true,
                runes: RunePage {
                    primary_style: 8100,
                    sub_style: 8200,
                    perks: [8112, 8126, 8137, 8135, 8226, 8210, 5008, 5008, 5011],
                },
                spells: [4, 14],
                skill_priority: Some([Q, E, W]),
                starting_items: vec![1056, 2003, 2003],
                core_items: vec![3020, 6655, 3089, 4645],
                opponent: Some(ChampionId(61)),
                core_item_times: vec![500, 700, 1100, 1300],
                first_legendary: Some(6655),
                cs: ahri.cs.clone(),
                gold: ahri.gold.clone(),
                badges: Some(vec!["penta".into(), "dance".into()]),
                damage: None,
            }
        );
        assert_eq!(ahri.cs.len(), 30, "a minute at a time, up to 30");
        assert_eq!((ahri.cs[0], ahri.cs[9], ahri.gold[9]), (0, 59, 4500), "minions arrive after a minute and a half");
        assert_eq!(game.picks[2].cs[9], 68, "jungle camps count as CS");
        assert_eq!(game.picks[1].core_items, [3047], "everyone's purchases are their own");
        assert_eq!(game.picks[1].skill_priority, None, "one skill point says nothing");
        assert_eq!(game.bans.len(), 9, "the empty ban is left out");

        let kinds = ddragon::tests::kinds().await;
        let mut roleless: Value = fixture("ranked-1");
        roleless["info"]["participants"][4]["teamPosition"] = "".into();
        let roleless = super::game(&serde_json::from_value(roleless).unwrap(), &fixture("ranked-1-timeline"), &kinds);
        assert_eq!(roleless.unwrap().picks.len(), 9, "only the player without a role is left out");
    }

    #[tokio::test]
    async fn remakes_and_other_queues_do_not_count() {
        assert_eq!(game_fixture(4).await, None);

        let kinds = ddragon::tests::kinds().await;
        let mut normal: Value = fixture("ranked-1");
        normal["info"]["queueId"] = 400.into();
        let normal: Match = serde_json::from_value(normal).unwrap();
        assert_eq!(game(&normal, &fixture("ranked-1-timeline"), &kinds), None);
    }

    #[test]
    fn spells_put_flash_first() {
        assert_eq!(flash_first([14, 4]), [4, 14]);
        assert_eq!(flash_first([4, 14]), [4, 14]);
        assert_eq!(flash_first([12, 6]), [6, 12]);
    }

    #[test]
    fn priority_follows_what_was_maxed_first() {
        let slots =
            |s: &str| s.chars().map(|c| u8::try_from("QWER".find(c).unwrap()).unwrap() + 1).collect::<Vec<u8>>();
        assert_eq!(skill_priority(&slots("QWEQQRQEQERWEEWW")), Some([Q, E, W]));
        assert_eq!(skill_priority(&slots("QEWEERE")), Some([E, Q, W]), "unmaxed: most points, then first point");
        assert_eq!(skill_priority(&slots("WQEWWRWQWQRQQEE")), Some([W, Q, E]));
        assert_eq!(skill_priority(&slots("QWEQQ")), None);
    }
}

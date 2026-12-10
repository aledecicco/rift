//! One player's timeline of one game, from match-v5's match and timeline: what the desktop app
//! reads to study the player's own games.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use rift_types::{ChampionId, Minute, PlayerTimeline, Region, Role, TimelineEvent};
use serde::Deserialize;

use crate::badges;
use crate::riot::{Cluster, Error, Host, Riot};

/// Games kept after a lookup. A player opens their recent games a few times, then not again.
const CACHED_GAMES: usize = 2_000;

#[derive(Deserialize)]
struct Match {
    info: MatchInfo,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MatchInfo {
    /// Seconds.
    game_duration: u32,
    participants: Vec<Participant>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
#[expect(clippy::struct_field_names, reason = "named after match-v5's fields")]
struct Participant {
    participant_id: u32,
    puuid: String,
    team_id: u32,
    champion_id: u32,
    #[serde(default)]
    team_position: String,
    win: bool,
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
struct Style {
    selections: Vec<Selection>,
}

#[derive(Deserialize)]
struct Selection {
    perk: u32,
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
    #[serde(default)]
    events: Vec<Event>,
    #[serde(default)]
    participant_frames: HashMap<String, ParticipantFrame>,
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct ParticipantFrame {
    #[serde(default)]
    total_gold: u32,
    #[serde(default)]
    xp: u32,
    #[serde(default)]
    level: u8,
    #[serde(default)]
    minions_killed: u32,
    #[serde(default)]
    jungle_minions_killed: u32,
    #[serde(default)]
    position: Position,
}

#[derive(Deserialize, Default, Clone, Copy)]
struct Position {
    x: i32,
    y: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Event {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    timestamp: u64,
    #[serde(default)]
    participant_id: u32,
    #[serde(default)]
    item_id: u32,
    #[serde(default)]
    before_id: u32,
    #[serde(default)]
    skill_slot: u8,
    #[serde(default)]
    killer_id: u32,
    #[serde(default)]
    victim_id: u32,
    #[serde(default)]
    assisting_participant_ids: Vec<u32>,
    #[serde(default)]
    creator_id: u32,
    #[serde(default)]
    killer_team_id: u32,
    /// For a building, the team that lost it.
    #[serde(default)]
    team_id: u32,
    #[serde(default)]
    monster_type: String,
    #[serde(default)]
    position: Position,
}

/// Games looked up lately, by match id.
#[derive(Default)]
pub struct Cache(Mutex<HashMap<String, Arc<(Match, Timeline)>>>);

impl std::fmt::Debug for Cache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let games = self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).len();
        f.debug_struct("Cache").field("games", &games).finish()
    }
}

impl Cache {
    fn get(&self, id: &str) -> Option<Arc<(Match, Timeline)>> {
        self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(id).cloned()
    }

    fn put(&self, id: String, game: Arc<(Match, Timeline)>) {
        let mut games = self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if games.len() >= CACHED_GAMES {
            games.clear();
        }
        games.insert(id, game);
    }
}

/// `None` while Riot has not published the game, or for a player who was not in it.
///
/// # Errors
/// When Riot's API fails.
pub async fn player_timeline(
    riot: &Riot,
    cache: &Cache,
    region: Region,
    game_id: u64,
    puuid: &str,
) -> Result<Option<PlayerTimeline>, Error> {
    let match_id = format!("{}_{game_id}", region.as_str());
    let game = if let Some(game) = cache.get(&match_id) {
        game
    } else {
        let host = Host::Cluster(Cluster::for_matches(region));
        let path = ["lol", "match", "v5", "matches", match_id.as_str()];
        let Some(m) = riot.get::<Match>(host, &path, &[]).await? else { return Ok(None) };
        let timeline_path = ["lol", "match", "v5", "matches", match_id.as_str(), "timeline"];
        let Some(t) = riot.get::<Timeline>(host, &timeline_path, &[]).await? else { return Ok(None) };
        let game = Arc::new((m, t));
        cache.put(match_id.clone(), Arc::clone(&game));
        game
    };
    Ok(cut(match_id, &game.0, &game.1, puuid))
}

/// One player's view of a game.
fn cut(match_id: String, m: &Match, t: &Timeline, puuid: &str) -> Option<PlayerTimeline> {
    let me = m.info.participants.iter().find(|p| p.puuid == puuid)?;
    let role = Role::from_team_position(&me.team_position);
    let opponent = m
        .info
        .participants
        .iter()
        .find(|p| p.team_id != me.team_id && role.is_some() && Role::from_team_position(&p.team_position) == role);
    let team_of: HashMap<u32, u32> = m.info.participants.iter().map(|p| (p.participant_id, p.team_id)).collect();
    let champion_of: HashMap<u32, u32> =
        m.info.participants.iter().map(|p| (p.participant_id, p.champion_id)).collect();

    let minutes = |id: u32| -> Vec<Minute> {
        t.info
            .frames
            .iter()
            .skip(1)
            .map(|f| {
                let p = f.participant_frames.get(&id.to_string()).copied().unwrap_or_default();
                Minute {
                    gold: p.total_gold,
                    xp: p.xp,
                    level: p.level,
                    cs: p.minions_killed + p.jungle_minions_killed,
                    x: p.position.x,
                    y: p.position.y,
                }
            })
            .collect()
    };
    let gold_lead = t
        .info
        .frames
        .iter()
        .skip(1)
        .map(|f| {
            f.participant_frames
                .iter()
                .map(|(id, p)| {
                    let mine = id.parse().ok().and_then(|id: u32| team_of.get(&id)) == Some(&me.team_id);
                    if mine { i64::from(p.total_gold) } else { -i64::from(p.total_gold) }
                })
                .sum()
        })
        .collect();

    let events = t
        .info
        .frames
        .iter()
        .flat_map(|f| &f.events)
        .filter_map(|e| event(e, me.participant_id, me.team_id, &champion_of))
        .collect();

    let runes = me
        .perks
        .styles
        .iter()
        .flat_map(|s| s.selections.iter().map(|sel| sel.perk))
        .chain([me.perks.stat_perks.offense, me.perks.stat_perks.flex, me.perks.stat_perks.defense])
        .collect();

    Some(PlayerTimeline {
        match_id,
        champion: ChampionId(me.champion_id),
        role,
        win: me.win,
        duration: m.info.game_duration,
        runes,
        me: minutes(me.participant_id),
        opponent: opponent.map_or_else(Vec::new, |o| minutes(o.participant_id)),
        gold_lead,
        events,
        badges: Some(
            badges::earned(&badges::Stats { fields: &me.fields, challenges: &me.challenges, win: me.win })
                .iter()
                .map(|rule| rule.badge())
                .collect(),
        ),
    })
}

fn event(e: &Event, me: u32, team: u32, champion_of: &HashMap<u32, u32>) -> Option<TimelineEvent> {
    let at = e.timestamp;
    let (x, y) = (e.position.x, e.position.y);
    Some(match e.kind.as_str() {
        "ITEM_PURCHASED" if e.participant_id == me => TimelineEvent::Bought { at, item: e.item_id },
        "ITEM_SOLD" if e.participant_id == me => TimelineEvent::Sold { at, item: e.item_id },
        "ITEM_UNDO" if e.participant_id == me => TimelineEvent::Undo { at, item: e.before_id },
        "SKILL_LEVEL_UP" if e.participant_id == me => TimelineEvent::Skill { at, slot: e.skill_slot },
        "CHAMPION_KILL" if e.killer_id == me => TimelineEvent::Kill { at, x, y },
        "CHAMPION_KILL" if e.victim_id == me => {
            TimelineEvent::Death { at, x, y, killer: champion_of.get(&e.killer_id).map(|&c| ChampionId(c)) }
        }
        "CHAMPION_KILL" if e.assisting_participant_ids.contains(&me) => TimelineEvent::Assist { at, x, y },
        "WARD_PLACED" if e.creator_id == me => TimelineEvent::Ward { at },
        "WARD_KILL" if e.killer_id == me => TimelineEvent::WardKill { at },
        "ELITE_MONSTER_KILL" => {
            TimelineEvent::Monster { at, monster: e.monster_type.clone(), ours: e.killer_team_id == team }
        }
        "BUILDING_KILL" => TimelineEvent::Building { at, ours: e.team_id != team },
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn fixture(name: &str) -> Value {
        let path = format!("{}/fixtures/riot/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    /// The first ranked fixture, with the events and positions real timelines carry added.
    fn timeline() -> Value {
        let mut t = fixture("ranked-1-timeline");
        let frames = t["info"]["frames"].as_array_mut().unwrap();
        for frame in frames.iter_mut() {
            for p in frame["participantFrames"].as_object_mut().unwrap().values_mut() {
                p["position"] = json!({ "x": 7000, "y": 7400 });
            }
        }
        frames[6]["events"].as_array_mut().unwrap().extend([
            json!({ "type": "CHAMPION_KILL", "timestamp": 361_250, "killerId": 1, "victimId": 6, "assistingParticipantIds": [2], "position": { "x": 6500, "y": 6900 } }),
            json!({ "type": "CHAMPION_KILL", "timestamp": 395_100, "killerId": 6, "victimId": 1, "assistingParticipantIds": [], "position": { "x": 8200, "y": 8100 } }),
            json!({ "type": "CHAMPION_KILL", "timestamp": 398_000, "killerId": 2, "victimId": 7, "assistingParticipantIds": [1, 3], "position": { "x": 1, "y": 2 } }),
            json!({ "type": "WARD_PLACED", "timestamp": 300_500, "creatorId": 1, "wardType": "YELLOW_TRINKET" }),
            json!({ "type": "WARD_KILL", "timestamp": 310_000, "killerId": 1 }),
            json!({ "type": "ELITE_MONSTER_KILL", "timestamp": 330_000, "killerTeamId": 200, "monsterType": "DRAGON" }),
            json!({ "type": "BUILDING_KILL", "timestamp": 340_000, "teamId": 200 }),
            json!({ "type": "ITEM_UNDO", "timestamp": 341_000, "participantId": 1, "beforeId": 1056, "afterId": 0 }),
        ]);
        t
    }

    fn cut_fixture(puuid: &str) -> Option<PlayerTimeline> {
        let m: Match = serde_json::from_value(fixture("ranked-1")).unwrap();
        let t: Timeline = serde_json::from_value(timeline()).unwrap();
        cut("EUW1_7400000001".into(), &m, &t, puuid)
    }

    #[test]
    fn cuts_one_players_view_of_the_game() {
        let mine = cut_fixture("puuid-1-1").unwrap();
        assert_eq!((mine.champion, mine.role, mine.win), (ChampionId(103), Some(Role::Middle), true));
        assert_eq!(mine.me.len(), 31, "a minute for each frame after the start");
        assert_eq!(mine.opponent.len(), 31);
        assert_eq!(mine.me[9].cs, 59, "Ahri farms 7 a minute from 1:30 in game 1");
        assert_eq!((mine.me[9].x, mine.me[9].y), (7000, 7400));
        assert_eq!(mine.gold_lead.len(), 31);
        assert!(mine.runes.len() >= 9, "keystone, runes and shards: {:?}", mine.runes);

        let around: Vec<_> = mine
            .events
            .iter()
            .filter(|e| !matches!(e, TimelineEvent::Bought { .. } | TimelineEvent::Skill { .. }))
            .collect();
        assert_eq!(
            around,
            [
                &TimelineEvent::Kill { at: 361_250, x: 6500, y: 6900 },
                &TimelineEvent::Death { at: 395_100, x: 8200, y: 8100, killer: Some(mine_killer()) },
                &TimelineEvent::Assist { at: 398_000, x: 1, y: 2 },
                &TimelineEvent::Ward { at: 300_500 },
                &TimelineEvent::WardKill { at: 310_000 },
                &TimelineEvent::Monster { at: 330_000, monster: "DRAGON".into(), ours: false },
                &TimelineEvent::Building { at: 340_000, ours: true },
                &TimelineEvent::Undo { at: 341_000, item: 1056 },
            ]
        );
        assert!(mine.events.iter().any(|e| matches!(e, TimelineEvent::Skill { slot: 1, .. })));
        assert!(mine.events.iter().any(|e| matches!(e, TimelineEvent::Bought { .. })));
    }

    /// The champion of participant 6 in the fixture.
    fn mine_killer() -> ChampionId {
        let m = fixture("ranked-1");
        let six = m["info"]["participants"].as_array().unwrap().iter().find(|p| p["participantId"] == 6).unwrap();
        ChampionId(u32::try_from(six["championId"].as_u64().unwrap()).unwrap())
    }

    #[test]
    fn nobody_outside_the_game_gets_a_view() {
        assert_eq!(cut_fixture("puuid-somebody-else"), None);
    }

    #[tokio::test]
    async fn fetches_a_game_once_and_waits_for_riot_to_publish_it() {
        let server = MockServer::start().await;
        Mock::given(path("/europe/lol/match/v5/matches/EUW1_7400000001"))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("ranked-1")))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(path("/europe/lol/match/v5/matches/EUW1_7400000001/timeline"))
            .respond_with(ResponseTemplate::new(200).set_body_json(timeline()))
            .expect(1)
            .mount(&server)
            .await;
        let riot = Riot::new("key".into(), Some(server.uri()), Arc::new(crate::limit::Limiter::development())).unwrap();
        let cache = Cache::default();
        let first = player_timeline(&riot, &cache, Region::Euw1, 7_400_000_001, "puuid-1-1").await.unwrap();
        let again = player_timeline(&riot, &cache, Region::Euw1, 7_400_000_001, "puuid-1-6").await.unwrap();
        assert!(first.unwrap().win);
        assert!(!again.unwrap().win, "the other team, from the cache");
        assert_eq!(
            player_timeline(&riot, &cache, Region::Euw1, 1, "puuid-1-1").await.unwrap(),
            None,
            "not yet published"
        );
    }
}

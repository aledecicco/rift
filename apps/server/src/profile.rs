//! Builds a [`Profile`] from account-v1, summoner-v4, league-v4 and match-v5.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::{StreamExt, TryStreamExt, stream};
use rift_types::{
    ChampionId, MatchDetail, MatchSummary, PlayerDetail, Profile, RankedEntry, RankedQueue, Region, RiotId, Role,
    TeamDetail, Tier,
};
use serde::Deserialize;

use crate::riot::{Cluster, Error, Host, Riot};

pub const MATCHES: usize = 20;
/// Match requests in flight at once, so one profile cannot use the whole rate limit in a burst.
const PARALLEL_MATCHES: usize = 4;
/// How long a looked-up profile is reused. Ranks and new games show up after this.
const PROFILE_TTL: Duration = Duration::from_secs(120);
/// Matches never change, but the cache must not grow without end. Each holds all ten players.
const MAX_CACHED_MATCHES: usize = 10_000;
/// Custom games stay private: Riot allows showing them only to their own player.
const CUSTOM_QUEUE: u16 = 0;
/// match-v5 `teamId`s, in the order [`MatchDetail::teams`] lists them.
const SIDES: [u16; 2] = [100, 200];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    puuid: String,
    game_name: String,
    tag_line: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Summoner {
    profile_icon_id: u32,
    summoner_level: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LeagueEntry {
    queue_type: String,
    tier: String,
    rank: String,
    league_points: u16,
    wins: u32,
    losses: u32,
}

#[derive(Debug, Deserialize)]
struct Match {
    metadata: MatchMetadata,
    info: MatchInfo,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MatchMetadata {
    match_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MatchInfo {
    queue_id: u16,
    game_start_timestamp: i64,
    /// Seconds.
    game_duration: u32,
    participants: Vec<Participant>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Participant {
    puuid: String,
    /// Empty for bots.
    #[serde(default)]
    riot_id_game_name: String,
    #[serde(default)]
    riot_id_tagline: String,
    team_id: u16,
    champion_id: u32,
    champ_level: u8,
    #[serde(default)]
    team_position: String,
    win: bool,
    #[serde(default)]
    game_ended_in_early_surrender: bool,
    kills: u16,
    deaths: u16,
    assists: u16,
    total_minions_killed: u32,
    neutral_minions_killed: u32,
    gold_earned: u32,
    total_damage_dealt_to_champions: u32,
    #[serde(default)]
    total_damage_taken: Option<u32>,
    #[serde(default)]
    vision_score: Option<u32>,
    #[serde(default)]
    wards_placed: Option<u32>,
    #[serde(default)]
    wards_killed: Option<u32>,
    item0: u32,
    item1: u32,
    item2: u32,
    item3: u32,
    item4: u32,
    item5: u32,
    item6: u32,
    summoner1_id: u32,
    summoner2_id: u32,
}

/// Profiles kept for a short while, matches for as long as there is room.
#[derive(Debug, Default)]
pub struct Cache {
    profiles: Mutex<HashMap<String, (Instant, Profile)>>,
    /// By match id; `None` for a custom game.
    matches: Mutex<HashMap<String, Option<Arc<Match>>>>,
}

fn profile_key(region: Region, id: &RiotId) -> String {
    format!("{}/{}#{}", region.as_str(), id.game_name, id.tag_line).to_lowercase()
}

/// Looks a player up. `None` when Riot knows no such Riot ID.
///
/// # Errors
/// When Riot fails or limits the rate beyond a short wait.
pub async fn profile(riot: &Riot, cache: &Cache, region: Region, id: &RiotId) -> Result<Option<Profile>, Error> {
    let key = profile_key(region, id);
    if let Some((at, profile)) = cache.profiles.lock().ok().and_then(|p| p.get(&key).cloned())
        && at.elapsed() < PROFILE_TTL
    {
        return Ok(Some(profile));
    }

    let accounts = Host::Cluster(Cluster::for_accounts(region));
    let path = ["riot", "account", "v1", "accounts", "by-riot-id", &id.game_name, &id.tag_line];
    let Some(account) = riot.get::<Account>(accounts, &path, &[]).await? else { return Ok(None) };
    let puuid = account.puuid.as_str();

    let platform = Host::Platform(region);
    // A Riot ID from another region has an account but no summoner here.
    let Some(summoner) =
        riot.get::<Summoner>(platform, &["lol", "summoner", "v4", "summoners", "by-puuid", puuid], &[]).await?
    else {
        return Ok(None);
    };
    let ranked = riot
        .get::<Vec<LeagueEntry>>(platform, &["lol", "league", "v4", "entries", "by-puuid", puuid], &[])
        .await?
        .unwrap_or_default()
        .iter()
        .filter_map(ranked_entry)
        .collect();

    let matches = Host::Cluster(Cluster::for_matches(region));
    let count = MATCHES.to_string();
    let ids = riot
        .get::<Vec<String>>(matches, &["lol", "match", "v5", "matches", "by-puuid", puuid, "ids"], &[("count", &count)])
        .await?
        .unwrap_or_default();
    let matches: Vec<MatchSummary> = stream::iter(ids)
        .map(|match_id| summary(riot, cache, matches, match_id, puuid))
        .buffered(PARALLEL_MATCHES)
        .try_collect::<Vec<_>>()
        .await?
        .into_iter()
        .flatten()
        .collect();

    let profile = Profile {
        riot_id: RiotId { game_name: account.game_name, tag_line: account.tag_line },
        region,
        level: summoner.summoner_level,
        profile_icon: summoner.profile_icon_id,
        ranked,
        matches,
    };
    if let Ok(mut profiles) = cache.profiles.lock() {
        profiles.retain(|_, (at, _)| at.elapsed() < PROFILE_TTL);
        profiles.insert(key, (Instant::now(), profile.clone()));
    }
    Ok(Some(profile))
}

/// Both teams of one match. `None` for custom games and matches Riot does not have.
///
/// # Errors
/// When Riot fails or limits the rate beyond a short wait.
pub async fn match_detail(riot: &Riot, cache: &Cache, region: Region, id: &str) -> Result<Option<MatchDetail>, Error> {
    // Every match id starts with its platform; anything else is not worth asking Riot about.
    let game = id.strip_prefix(region.as_str()).and_then(|rest| rest.strip_prefix('_'));
    if !game.is_some_and(|g| !g.is_empty() && g.bytes().all(|b| b.is_ascii_digit())) {
        return Ok(None);
    }
    let found = fetch_match(riot, cache, Host::Cluster(Cluster::for_matches(region)), id).await?;
    Ok(found.map(|m| to_detail(&m)))
}

/// The player's side of one match. `None` for custom games and matches without the player.
async fn summary(
    riot: &Riot,
    cache: &Cache,
    host: Host,
    match_id: String,
    puuid: &str,
) -> Result<Option<MatchSummary>, Error> {
    Ok(fetch_match(riot, cache, host, &match_id).await?.and_then(|m| to_summary(&m, puuid)))
}

/// One fetch per match serves both profiles and match details. `None` for custom games.
async fn fetch_match(riot: &Riot, cache: &Cache, host: Host, id: &str) -> Result<Option<Arc<Match>>, Error> {
    if let Some(cached) = cache.matches.lock().ok().and_then(|m| m.get(id).cloned()) {
        return Ok(cached);
    }
    let Some(found) = riot.get::<Match>(host, &["lol", "match", "v5", "matches", id], &[]).await? else {
        return Ok(None);
    };
    let found = (found.info.queue_id != CUSTOM_QUEUE).then(|| Arc::new(found));
    if let Ok(mut matches) = cache.matches.lock() {
        if matches.len() >= MAX_CACHED_MATCHES {
            matches.clear();
        }
        matches.insert(id.to_owned(), found.clone());
    }
    Ok(found)
}

fn to_detail(m: &Match) -> MatchDetail {
    let team = |side: u16| {
        let players: Vec<&Participant> = m.info.participants.iter().filter(|p| p.team_id == side).collect();
        TeamDetail { win: players.iter().any(|p| p.win), players: players.into_iter().map(to_player).collect() }
    };
    MatchDetail {
        id: m.metadata.match_id.clone(),
        queue_id: m.info.queue_id,
        started_at: m.info.game_start_timestamp,
        duration_seconds: m.info.game_duration,
        teams: SIDES.map(team),
    }
}

fn to_player(p: &Participant) -> PlayerDetail {
    PlayerDetail {
        riot_id: (!p.riot_id_game_name.is_empty())
            .then(|| RiotId { game_name: p.riot_id_game_name.clone(), tag_line: p.riot_id_tagline.clone() }),
        champion: ChampionId(p.champion_id),
        role: Role::from_team_position(&p.team_position),
        champion_level: p.champ_level,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        creep_score: p.total_minions_killed + p.neutral_minions_killed,
        gold: p.gold_earned,
        damage: p.total_damage_dealt_to_champions,
        damage_taken: p.total_damage_taken,
        vision: p.vision_score,
        wards_placed: p.wards_placed,
        wards_killed: p.wards_killed,
        items: [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5, p.item6],
        summoner_spells: [p.summoner1_id, p.summoner2_id],
    }
}

fn to_summary(m: &Match, puuid: &str) -> Option<MatchSummary> {
    let p = m.info.participants.iter().find(|p| p.puuid == puuid)?;
    Some(MatchSummary {
        id: m.metadata.match_id.clone(),
        queue_id: m.info.queue_id,
        started_at: m.info.game_start_timestamp,
        duration_seconds: m.info.game_duration,
        champion: ChampionId(p.champion_id),
        role: Role::from_team_position(&p.team_position),
        win: p.win,
        remake: p.game_ended_in_early_surrender,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        creep_score: p.total_minions_killed + p.neutral_minions_killed,
        items: [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5, p.item6],
        summoner_spells: [p.summoner1_id, p.summoner2_id],
    })
}

/// Solo and flex entries only; Riot may list other queues.
fn ranked_entry(entry: &LeagueEntry) -> Option<RankedEntry> {
    let queue = match entry.queue_type.as_str() {
        "RANKED_SOLO_5x5" => RankedQueue::Solo,
        "RANKED_FLEX_SR" => RankedQueue::Flex,
        _ => return None,
    };
    let tier = serde_json::from_value::<Tier>(serde_json::Value::String(entry.tier.clone())).ok()?;
    let division = match entry.rank.as_str() {
        "I" => 1,
        "II" => 2,
        "III" => 3,
        "IV" => 4,
        _ => return None,
    };
    Some(RankedEntry {
        queue,
        tier,
        division,
        league_points: entry.league_points,
        wins: entry.wins,
        losses: entry.losses,
    })
}

#[cfg(test)]
pub mod tests {
    use serde_json::Value;
    use wiremock::matchers::{header, method, path, path_regex, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn fixture(name: &str) -> Value {
        let path = format!("{}/fixtures/riot/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    async fn serve(server: &MockServer, route: &str, body: Value) {
        Mock::given(method("GET"))
            .and(path(route))
            .and(header("X-Riot-Token", "test-key"))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .mount(server)
            .await;
    }

    /// Riot with Caps on EUW1: three recent games, one of them custom.
    pub async fn fake_riot() -> MockServer {
        let server = MockServer::start().await;
        // Riot IDs match without regard to case.
        Mock::given(method("GET"))
            .and(path_regex("(?i)^/europe/riot/account/v1/accounts/by-riot-id/caps/euw$"))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("account")))
            .mount(&server)
            .await;
        serve(&server, "/euw1/lol/summoner/v4/summoners/by-puuid/puuid-caps", fixture("summoner")).await;
        serve(&server, "/euw1/lol/league/v4/entries/by-puuid/puuid-caps", fixture("league")).await;
        Mock::given(path("/europe/lol/match/v5/matches/by-puuid/puuid-caps/ids"))
            .and(query_param("count", "20"))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("match-ids")))
            .mount(&server)
            .await;
        for n in 1..=3 {
            serve(&server, &format!("/europe/lol/match/v5/matches/EUW1_730000000{n}"), fixture(&format!("match-{n}")))
                .await;
        }
        Mock::given(wiremock::matchers::any()).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        server
    }

    pub fn riot(server: &MockServer) -> Riot {
        // Loose limits: the limiter has its own tests, and these should not wait on it.
        let limits = crate::limit::Limiter::new(vec![(10_000, std::time::Duration::from_secs(1))]);
        Riot::new("test-key".into(), Some(server.uri()), std::sync::Arc::new(limits)).unwrap()
    }

    fn caps() -> RiotId {
        RiotId::parse("caps#euw").unwrap()
    }

    #[tokio::test]
    async fn builds_a_profile_from_riot_data() {
        let server = fake_riot().await;

        let profile = profile(&riot(&server), &Cache::default(), Region::Euw1, &caps()).await.unwrap().unwrap();

        assert_eq!(profile.riot_id, RiotId { game_name: "Caps".into(), tag_line: "EUW".into() }, "Riot's casing");
        assert_eq!((profile.level, profile.profile_icon), (412, 6));
        assert_eq!(
            profile.ranked,
            [
                RankedEntry {
                    queue: RankedQueue::Flex,
                    tier: Tier::Master,
                    division: 1,
                    league_points: 240,
                    wins: 30,
                    losses: 22
                },
                RankedEntry {
                    queue: RankedQueue::Solo,
                    tier: Tier::Emerald,
                    division: 3,
                    league_points: 61,
                    wins: 120,
                    losses: 110
                },
            ],
            "unknown queues are left out"
        );
        assert_eq!(profile.matches.len(), 2, "the custom game is left out");
        let ranked = &profile.matches[0];
        assert_eq!(
            *ranked,
            MatchSummary {
                id: "EUW1_7300000003".into(),
                queue_id: 420,
                started_at: 1_796_396_400_000,
                duration_seconds: 1694,
                champion: ChampionId(103),
                role: Some(Role::Middle),
                win: true,
                remake: false,
                kills: 5,
                deaths: 2,
                assists: 9,
                creep_score: 211,
                items: [3089, 3020, 0, 6655, 0, 0, 3340],
                summoner_spells: [4, 14],
            }
        );
        let aram = &profile.matches[1];
        assert_eq!((aram.role, aram.remake, aram.champion), (None, true, ChampionId(62)));
    }

    #[tokio::test]
    async fn unknown_players_are_none() {
        let server = fake_riot().await;
        let riot = riot(&server);
        let cache = Cache::default();

        let nobody = RiotId::parse("Nobody#EUW").unwrap();
        assert_eq!(profile(&riot, &cache, Region::Euw1, &nobody).await.unwrap(), None);
        // Caps's account exists, but has no summoner on KR.
        let on_kr = profile(&riot, &cache, Region::Kr, &caps()).await.unwrap();
        assert_eq!(on_kr, None);
    }

    #[tokio::test]
    async fn profiles_and_matches_are_reused() {
        let server = fake_riot().await;
        let riot = riot(&server);
        let cache = Cache::default();

        let first = profile(&riot, &cache, Region::Euw1, &caps()).await.unwrap();
        let again = profile(&riot, &cache, Region::Euw1, &RiotId::parse("CAPS#EUW").unwrap()).await.unwrap();
        assert_eq!(first, again);
        let requests = server.received_requests().await.unwrap().len();
        assert_eq!(requests, 7, "one round of lookups for both");

        cache.profiles.lock().unwrap().clear();
        profile(&riot, &cache, Region::Euw1, &caps()).await.unwrap();
        let matches = server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .filter(|r| r.url.path().starts_with("/europe/lol/match/v5/matches/EUW1_"))
            .count();
        assert_eq!(matches, 3, "matches are fetched once, custom ones included");
    }

    fn match_requests(requests: &[wiremock::Request]) -> usize {
        requests.iter().filter(|r| r.url.path().starts_with("/europe/lol/match/v5/matches/EUW1_")).count()
    }

    #[tokio::test]
    async fn details_both_teams_blue_side_first() {
        let server = fake_riot().await;

        let detail = match_detail(&riot(&server), &Cache::default(), Region::Euw1, "EUW1_7300000003").await.unwrap();

        let caps = PlayerDetail {
            riot_id: Some(RiotId { game_name: "Caps".into(), tag_line: "EUW".into() }),
            champion: ChampionId(103),
            role: Some(Role::Middle),
            champion_level: 16,
            kills: 5,
            deaths: 2,
            assists: 9,
            creep_score: 211,
            gold: 12_000,
            damage: 23_874,
            damage_taken: Some(18_220),
            vision: Some(21),
            wards_placed: Some(11),
            wards_killed: Some(3),
            items: [3089, 3020, 0, 6655, 0, 0, 3340],
            summoner_spells: [4, 14],
        };
        let someone = PlayerDetail {
            riot_id: Some(RiotId { game_name: "Someone".into(), tag_line: "EUW".into() }),
            champion: ChampionId(62),
            role: Some(Role::Top),
            champion_level: 15,
            kills: 1,
            deaths: 5,
            assists: 2,
            creep_score: 154,
            gold: 12_000,
            damage: 14_210,
            damage_taken: None,
            vision: None,
            wards_placed: None,
            wards_killed: None,
            items: [0; 7],
            summoner_spells: [4, 12],
        };
        assert_eq!(
            detail,
            Some(MatchDetail {
                id: "EUW1_7300000003".into(),
                queue_id: 420,
                started_at: 1_796_396_400_000,
                duration_seconds: 1694,
                teams: [
                    TeamDetail { win: true, players: vec![caps] },
                    TeamDetail { win: false, players: vec![someone] },
                ],
            }),
            "Riot lists the red side's player first"
        );
    }

    #[tokio::test]
    async fn bots_have_no_riot_id() {
        let server = MockServer::start().await;
        let mut game = fixture("match-3");
        game["info"]["participants"][0]["riotIdGameName"] = "".into();
        game["info"]["participants"][0]["riotIdTagline"] = "".into();
        serve(&server, "/europe/lol/match/v5/matches/EUW1_7300000003", game).await;

        let detail = match_detail(&riot(&server), &Cache::default(), Region::Euw1, "EUW1_7300000003").await.unwrap();

        let [blue, red] = detail.unwrap().teams;
        assert_eq!(red.players[0].riot_id, None);
        assert!(blue.players[0].riot_id.is_some());
    }

    #[tokio::test]
    async fn details_reuse_the_profiles_fetch_and_leave_out_custom_and_unknown_games() {
        let server = fake_riot().await;
        let riot = riot(&server);
        let cache = Cache::default();

        profile(&riot, &cache, Region::Euw1, &caps()).await.unwrap();
        let fetched = match_requests(&server.received_requests().await.unwrap());
        assert!(match_detail(&riot, &cache, Region::Euw1, "EUW1_7300000003").await.unwrap().is_some());
        assert_eq!(match_requests(&server.received_requests().await.unwrap()), fetched, "no second fetch");

        assert_eq!(match_detail(&riot, &cache, Region::Euw1, "EUW1_7300000001").await.unwrap(), None, "custom");
        assert_eq!(match_detail(&riot, &cache, Region::Euw1, "EUW1_7399999999").await.unwrap(), None, "unknown");
        let asked = server.received_requests().await.unwrap().len();
        for other in ["KR_7300000003", "EUW1_", "EUW1_73x", "EUW1-7300000003", "EUW17300000003"] {
            assert_eq!(match_detail(&riot, &cache, Region::Euw1, other).await.unwrap(), None, "{other}");
        }
        assert_eq!(server.received_requests().await.unwrap().len(), asked, "ids of no game on EUW1 never reach Riot");
    }
}

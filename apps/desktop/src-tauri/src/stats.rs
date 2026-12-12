//! Champion stats. Comes from the Crit stats server once it exists; until then from a
//! deterministic mock with the same shape.

use crit_types::{
    AbilityChange, BadgeBoard, BadgeRarity, Benchmark, Board, ChampionBuild, ChampionId, ChampionRoleStats, DayStats,
    GameClaim, LENGTHS, LengthStats, MatchDetail, Matchup, Matchups, Pairing, Patch, PatchPair, PlayerTimeline,
    Profile, RankFilter, Region, RiotId, Role, Session, SignInFinish, SignInStart, Spread, StatsSnapshot, routes,
};
use serde::Serialize;

use crate::Error;
use crate::ddragon::{ChampionDetail, GameData};
use crate::{builds, profiles};

#[derive(Debug)]
pub enum StatsSource {
    Mock,
    Remote { base_url: String },
}

impl StatsSource {
    /// `CRIT_STATS_URL` points at a stats server. Unset or empty means mock data.
    pub fn from_env() -> Self {
        Self::from_url(std::env::var("CRIT_STATS_URL").ok())
    }

    /// `CRIT_SERVER_URL` points at the Crit server, which serves profiles from the Riot API.
    /// Unset or empty means mock profiles. Stats stay separate until the crawler runs there.
    pub fn profiles_from_env() -> Self {
        Self::from_url(std::env::var("CRIT_SERVER_URL").ok())
    }

    fn from_url(url: Option<String>) -> Self {
        match url {
            Some(base_url) if !base_url.is_empty() => Self::Remote { base_url },
            _ => Self::Mock,
        }
    }

    /// Where the server answers; `None` on mock data.
    pub fn base_url(&self) -> Option<&str> {
        match self {
            Self::Remote { base_url } => Some(base_url),
            Self::Mock => None,
        }
    }

    pub fn is_mock(&self) -> bool {
        matches!(self, Self::Mock)
    }

    pub async fn snapshot(
        &self,
        http: &reqwest::Client,
        patch: &Patch,
        rank: RankFilter,
        champions: &[ChampionId],
    ) -> Result<StatsSnapshot, Error> {
        match self {
            Self::Mock => Ok(mock_snapshot(patch, rank, champions)),
            Self::Remote { base_url } => Ok(http
                .get(format!("{base_url}{}", routes::STATS))
                .query(&StatsQuery { patch, rank })
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?),
        }
    }
}

impl StatsSource {
    /// The ability damage `to` changed since `from`, which the server reads from the game's own
    /// files. The mock knows of none.
    pub async fn ability_changes(
        &self,
        http: &reqwest::Client,
        from: &Patch,
        to: &Patch,
    ) -> Result<Vec<AbilityChange>, Error> {
        match self {
            Self::Mock => Ok(vec![]),
            Self::Remote { base_url } => Ok(http
                .get(format!("{base_url}{}", routes::ABILITY_CHANGES))
                .query(&PatchPair { from: from.clone(), to: to.clone() })
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?),
        }
    }

    /// Each champion's games and wins on each day of `patch`, oldest first. The mock has no days.
    pub async fn days(&self, http: &reqwest::Client, patch: &Patch) -> Result<Vec<DayStats>, Error> {
        match self {
            Self::Mock => Ok(vec![]),
            Self::Remote { base_url } => Ok(http
                .get(format!("{base_url}{}", routes::DAYS))
                .query(&StatsQuery { patch, rank: RankFilter::All })
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?),
        }
    }

    /// The most played build for a champion in a role. The mock picks from `data`, so it is
    /// always valid for the patch; a remote build is checked when it is resolved.
    pub async fn build(
        &self,
        http: &reqwest::Client,
        champion: &ChampionDetail,
        role: Role,
        patch: &Patch,
        rank: RankFilter,
        data: &GameData,
    ) -> Result<ChampionBuild, Error> {
        match self {
            Self::Mock => {
                let class = champion.tags.first().map_or("Fighter", String::as_str);
                builds::mock(champion.id, class, role, patch, rank, data)
            }
            Self::Remote { base_url } => Ok(http
                .get(format!("{base_url}{}/{}/{}", routes::BUILDS, champion.id.0, role.as_str()))
                .query(&StatsQuery { patch, rank })
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?),
        }
    }
}

impl StatsSource {
    /// How games on a champion in a role usually go. `None` until the server has enough of them.
    pub async fn benchmark(
        &self,
        http: &reqwest::Client,
        champion: ChampionId,
        role: Role,
        patch: &Patch,
        rank: RankFilter,
    ) -> Result<Option<Benchmark>, Error> {
        match self {
            Self::Mock => Ok(Some(mock_benchmark(champion, role, patch, rank))),
            Self::Remote { base_url } => {
                let response = http
                    .get(format!("{base_url}{}/{}/{}", routes::BENCHMARKS, champion.0, role.as_str()))
                    .query(&StatsQuery { patch, rank })
                    .send()
                    .await?;
                if response.status() == reqwest::StatusCode::NOT_FOUND {
                    return Ok(None);
                }
                Ok(Some(response.error_for_status()?.json().await?))
            }
        }
    }

    /// A champion's record against each lane opponent in a role. The mock covers every champion
    /// in `champions`.
    pub async fn matchups(
        &self,
        http: &reqwest::Client,
        champion: ChampionId,
        role: Role,
        patch: &Patch,
        rank: RankFilter,
        champions: &[ChampionId],
    ) -> Result<Matchups, Error> {
        match self {
            Self::Mock => Ok(mock_matchups(champion, role, patch, rank, champions)),
            Self::Remote { base_url } => Ok(http
                .get(format!("{base_url}{}/{}/{}", routes::MATCHUPS, champion.0, role.as_str()))
                .query(&StatsQuery { patch, rank })
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?),
        }
    }
}

/// Minutes of play the mock covers.
const MOCK_MINUTES: u32 = 30;

/// Curves of the usual shape: minions from about 90 seconds in, supports far below, the middle
/// half of players about 12% either side of the median.
fn mock_benchmark(champion: ChampionId, role: Role, patch: &Patch, rank: RankFilter) -> Benchmark {
    let seed = splitmix64(u64::from(champion.0) ^ ((role as u64) << 40) ^ ((rank as u64) << 48));
    #[expect(clippy::cast_precision_loss, reason = "a value below 100")]
    let jitter = ((seed % 100) as f64 - 50.0) / 100.0;
    let (cs_rate, gold_rate) = match role {
        Role::Utility => (1.1, 310.0),
        Role::Jungle => (5.6 + jitter, 390.0),
        _ => (7.0 + jitter, 400.0),
    };
    let spread = |mid: f64| Spread { low: (mid * 0.88).round(), mid: mid.round(), high: (mid * 1.12).round() };
    let minutes = || (1..=MOCK_MINUTES).map(f64::from);
    Benchmark {
        champion,
        role,
        patch: patch.clone(),
        rank,
        games: 2_000 + u32::try_from(seed % 8_000).unwrap_or(0),
        cs: minutes().map(|m| spread((m - 1.5).max(0.0) * cs_rate)).collect(),
        gold: minutes().map(|m| spread(500.0 + m * gold_rate)).collect(),
        core_item_times: [11.0, 18.0, 24.0, 30.0].map(|m: f64| spread((m + jitter) * 60.0)).to_vec(),
    }
}

/// Records between 44% and 56%, on 30 to 430 games, the same for a pair across runs. Each champion
/// has a record with and against every other, on 100 to 900 games.
fn mock_matchups(
    champion: ChampionId,
    role: Role,
    patch: &Patch,
    rank: RankFilter,
    champions: &[ChampionId],
) -> Matchups {
    let mut opponents: Vec<Matchup> = champions
        .iter()
        .filter(|&&opponent| opponent != champion)
        .map(|&opponent| {
            let seed = splitmix64((u64::from(champion.0) << 32) ^ u64::from(opponent.0) ^ ((rank as u64) << 56));
            let games = 30 + u32::try_from(seed % 400).unwrap_or(0);
            let basis_points = 4_400 + u32::try_from((seed >> 20) % 1_200).unwrap_or(0);
            Matchup { opponent, games, wins: games * basis_points / 10_000 }
        })
        .collect();
    opponents.sort_by_key(|m| (std::cmp::Reverse(m.games), m.opponent.0));
    let pairings = |salt: u64| {
        let mut all: Vec<Pairing> = champions
            .iter()
            .filter(|&&other| other != champion)
            .map(|&other| {
                let seed = splitmix64((u64::from(champion.0) << 32) ^ u64::from(other.0) ^ (salt << 60));
                let games = 100 + u32::try_from(seed % 800).unwrap_or(0);
                let basis_points = 4_400 + u32::try_from((seed >> 20) % 1_200).unwrap_or(0);
                Pairing { champion: other, games, wins: games * basis_points / 10_000 }
            })
            .collect();
        all.sort_by_key(|p| (std::cmp::Reverse(p.games), p.champion.0));
        all
    };
    Matchups { champion, role, patch: patch.clone(), rank, opponents, allies: pairings(1), enemies: pairings(2) }
}

impl StatsSource {
    /// A player's ranks and recent matches. `None` when no such player exists.
    pub async fn profile(
        &self,
        http: &reqwest::Client,
        region: Region,
        riot_id: &RiotId,
        champions: &[ChampionId],
        data: &GameData,
    ) -> Result<Option<Profile>, Error> {
        match self {
            Self::Mock => Ok(Some(profiles::mock(riot_id, region, now(), champions, data))),
            Self::Remote { base_url } => {
                let path = [region.as_str(), &riot_id.game_name, &riot_id.tag_line];
                get_found(http, base_url, routes::PROFILES, &path).await
            }
        }
    }

    /// Both teams of one of `owner`'s games. `None` for a game the server or the mock does not know.
    pub async fn match_detail(
        &self,
        http: &reqwest::Client,
        region: Region,
        owner: &RiotId,
        match_id: &str,
        champions: &[ChampionId],
        data: &GameData,
    ) -> Result<Option<MatchDetail>, Error> {
        match self {
            Self::Mock => Ok(profiles::mock_detail(owner, region, now(), match_id, champions, data)),
            Self::Remote { base_url } => get_found(http, base_url, routes::MATCHES, &[region.as_str(), match_id]).await,
        }
    }

    /// The player's own view of one of their games. `None` from the mock, which has no games to
    /// show, and while Riot has not published the game.
    pub async fn timeline(
        &self,
        http: &reqwest::Client,
        region: Region,
        game_id: u64,
        puuid: &str,
    ) -> Result<Option<PlayerTimeline>, Error> {
        let Self::Remote { base_url } = self else { return Ok(None) };
        get_found(http, base_url, routes::TIMELINES, &[region.as_str(), &game_id.to_string(), puuid]).await
    }

    /// Sends one of the player's games for the boards of the role they played.
    pub async fn submit_game(
        &self,
        http: &reqwest::Client,
        claim: &GameClaim,
        token: Option<&str>,
    ) -> Result<Submitted, Error> {
        let Self::Remote { base_url } = self else { return Ok(Submitted::NoServer) };
        let response = signed(http.post(format!("{base_url}{}", routes::BOARDS)), token).json(claim).send().await?;
        Ok(match response.status() {
            reqwest::StatusCode::NOT_FOUND => Submitted::NotYet,
            reqwest::StatusCode::UNPROCESSABLE_ENTITY => Submitted::Rejected { reason: response.text().await? },
            _ => Submitted::Placed { boards: response.error_for_status()?.json().await? },
        })
    }

    /// The boards of one role, of every champion or `champion`'s, with where the signed-in
    /// player, or else `puuid`, stands. Empty without a server.
    pub async fn boards(
        &self,
        http: &reqwest::Client,
        role: Role,
        champion: Option<ChampionId>,
        puuid: Option<&str>,
        token: Option<&str>,
    ) -> Result<Vec<Board>, Error> {
        let Self::Remote { base_url } = self else { return Ok(Vec::new()) };
        let champion = champion.map(|c| c.0.to_string());
        let query: Vec<_> =
            puuid.map(|p| ("puuid", p)).into_iter().chain(champion.as_deref().map(|c| ("champion", c))).collect();
        let url = format!("{base_url}{}/{}", routes::BOARDS, role.as_str());
        Ok(signed(http.get(url), token).query(&query).send().await?.error_for_status()?.json().await?)
    }

    /// Who earned each badge most often, on every champion or `champion`, with where the
    /// signed-in player, or else `puuid`, stands. Empty without a server.
    pub async fn badge_boards(
        &self,
        http: &reqwest::Client,
        champion: Option<ChampionId>,
        puuid: Option<&str>,
        token: Option<&str>,
    ) -> Result<Vec<BadgeBoard>, Error> {
        let Self::Remote { base_url } = self else { return Ok(Vec::new()) };
        let champion = champion.map(|c| c.0.to_string());
        let query: Vec<_> =
            puuid.map(|p| ("puuid", p)).into_iter().chain(champion.as_deref().map(|c| ("champion", c))).collect();
        let url = format!("{base_url}{}", routes::BADGES);
        Ok(signed(http.get(url), token).query(&query).send().await?.error_for_status()?.json().await?)
    }

    /// How often each badge is earned in crawled ranked games of `patch`, of every rank. Empty
    /// without a server: rarity is never made up.
    pub async fn badge_rarity(&self, http: &reqwest::Client, patch: &Patch) -> Result<Vec<BadgeRarity>, Error> {
        let Self::Remote { base_url } = self else { return Ok(Vec::new()) };
        let url = format!("{base_url}{}", routes::BADGE_RARITY);
        let query = StatsQuery { patch, rank: RankFilter::All };
        Ok(http.get(url).query(&query).send().await?.error_for_status()?.json().await?)
    }

    /// Starts signing in with Riot. `None` without a server, or while the server has no Riot Sign
    /// On client.
    pub async fn start_sign_in(&self, http: &reqwest::Client) -> Result<Option<SignInStart>, Error> {
        let Self::Remote { base_url } = self else { return Ok(None) };
        let response = http.post(format!("{base_url}{}", routes::SIGN_IN)).send().await?;
        if response.status() == reqwest::StatusCode::SERVICE_UNAVAILABLE {
            return Ok(None);
        }
        Ok(Some(response.error_for_status()?.json().await?))
    }

    /// The session once the player has signed in in their browser; `None` until then.
    pub async fn finish_sign_in(&self, http: &reqwest::Client, handle: &str) -> Result<Option<Session>, Error> {
        let Self::Remote { base_url } = self else { return Ok(None) };
        let finish = SignInFinish { handle: handle.to_owned() };
        let response = http.post(format!("{base_url}{}", routes::SIGN_IN_FINISH)).json(&finish).send().await?;
        if response.status() == reqwest::StatusCode::ACCEPTED {
            return Ok(None);
        }
        Ok(Some(response.error_for_status()?.json().await?))
    }

    /// Ends the session on the server.
    pub async fn sign_out(&self, http: &reqwest::Client, token: &str) -> Result<(), Error> {
        let Self::Remote { base_url } = self else { return Ok(()) };
        http.delete(format!("{base_url}{}", routes::SESSION)).bearer_auth(token).send().await?.error_for_status()?;
        Ok(())
    }
}

/// The request, as the signed-in player when there is one.
/// Unix time in milliseconds, where mock games end.
fn now() -> i64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    i64::try_from(now.as_millis()).unwrap_or(i64::MAX)
}

/// GETs `route` followed by `segments` from the server. `None` on 404.
async fn get_found<T: serde::de::DeserializeOwned>(
    http: &reqwest::Client,
    base_url: &str,
    route: &str,
    segments: &[&str],
) -> Result<Option<T>, Error> {
    let mut url: reqwest::Url = base_url.parse().map_err(|_| Error::Malformed("stats server URL"))?;
    // Names can hold spaces and any script, so each part is its own encoded segment.
    url.path_segments_mut()
        .map_err(|()| Error::Malformed("stats server URL"))?
        .pop_if_empty()
        .extend(route.trim_start_matches('/').split('/'))
        .extend(segments);
    let response = http.get(url).send().await?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    Ok(Some(response.error_for_status()?.json().await?))
}

impl StatsSource {
    /// The names the server holds for the groups the signed-in player is a member of. `None`
    /// without a server.
    pub async fn group_names(
        &self,
        http: &reqwest::Client,
        token: &str,
    ) -> Result<Option<Vec<crit_types::GroupName>>, Error> {
        let Self::Remote { base_url } = self else { return Ok(None) };
        let url = format!("{base_url}{}", routes::GROUP_NAMES);
        Ok(Some(http.get(url).bearer_auth(token).send().await?.error_for_status()?.json().await?))
    }

    /// Names a group for all its members; an empty name takes the name away. `false` without a
    /// server.
    pub async fn name_group(
        &self,
        http: &reqwest::Client,
        token: &str,
        group: &crit_types::GroupName,
    ) -> Result<bool, Error> {
        let Self::Remote { base_url } = self else { return Ok(false) };
        let url = format!("{base_url}{}", routes::GROUP_NAMES);
        http.put(url).bearer_auth(token).json(group).send().await?.error_for_status()?;
        Ok(true)
    }
}

fn signed(request: reqwest::RequestBuilder, token: Option<&str>) -> reqwest::RequestBuilder {
    match token {
        Some(token) => request.bearer_auth(token),
        None => request,
    }
}

/// What became of a game sent for the boards.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Submitted {
    /// On the boards of its role.
    Placed { boards: Vec<Board> },
    /// Riot has not published the game yet.
    NotYet,
    /// It does not go on the boards, and why.
    Rejected { reason: String },
    /// No Crit server to send it to.
    NoServer,
}

#[derive(Serialize)]
struct StatsQuery<'a> {
    patch: &'a Patch,
    rank: RankFilter,
}

const MOCK_TOTAL_MATCHES: u32 = 250_000;

/// Plausible numbers that stay the same for a champion across runs and change per rank,
/// so the UI can be built against realistic spreads.
fn mock_snapshot(patch: &Patch, rank: RankFilter, champions: &[ChampionId]) -> StatsSnapshot {
    let rank_salt = rank as u64;
    let mut rows = Vec::new();
    let mut bans = Vec::new();

    for &champion in champions {
        let seed = splitmix64(u64::from(champion.0) ^ (rank_salt << 32));
        let main_index = (seed % 5) as usize;
        let main = Role::ALL[main_index];
        rows.push(mock_row(champion, main, seed, 2_000, 18_000));

        // About a third of champions also see play in a second role.
        if (seed >> 8).is_multiple_of(3) {
            let off = Role::ALL[(main_index + 1 + ((seed >> 12) % 4) as usize) % 5];
            rows.push(mock_row(champion, off, splitmix64(seed), 200, 2_500));
        }
        bans.push((champion, ((seed >> 40) % 40_000) as u32));
    }

    let lengths = rows.iter().map(mock_lengths).collect();
    StatsSnapshot { patch: patch.clone(), rank, total_matches: MOCK_TOTAL_MATCHES, bans, rows, lengths }
}

/// Share of games, in thousandths, that end in each length.
const MOCK_LENGTH_SHARE: [u32; LENGTHS] = [80, 220, 330, 240, 130];

/// A row's games split by length, the champion leaning early or late by up to 4 points of win
/// rate from its shortest games to its longest, the same across runs.
#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo bounds below u32::MAX")]
fn mock_lengths(row: &ChampionRoleStats) -> LengthStats {
    let seed = splitmix64(u64::from(row.champion.0) ^ ((row.role as u64) << 36) ^ 0x1E46);
    // Basis points of win rate gained or lost with each longer length.
    let (step, rising) = ((seed % 201) as u32, (seed >> 32).is_multiple_of(2));
    let base = (u64::from(row.wins) * 10_000 / u64::from(row.games.max(1))) as u32;
    let mut stats = LengthStats { champion: row.champion, role: row.role, games: [0; LENGTHS], wins: [0; LENGTHS] };
    for (i, share) in MOCK_LENGTH_SHARE.into_iter().enumerate() {
        let shift = step * u32::try_from(i.abs_diff(2)).unwrap_or(0);
        let rate = if (i > 2) == rising { (base + shift).min(10_000) } else { base.saturating_sub(shift) };
        let games = row.games * share / 1_000;
        stats.games[i] = games;
        stats.wins[i] = (u64::from(games) * u64::from(rate) / 10_000) as u32;
    }
    stats
}

#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo bounds below u32::MAX")]
fn mock_row(champion: ChampionId, role: Role, seed: u64, min_games: u32, spread: u32) -> ChampionRoleStats {
    let games = min_games + ((seed >> 16) % u64::from(spread)) as u32;
    // Win rate between 45.5% and 54.5%.
    let basis_points = 4_550 + ((seed >> 24) % 900) as u32;
    let wins = (u64::from(games) * u64::from(basis_points) / 10_000) as u32;
    // Most champions lean one way: 15% to 85% of about 20,000 damage physical, a little of it true.
    let physical = 3_000 + ((seed >> 44) % 14_000) as u32;
    let damage = [physical, 19_000 - physical, 400 + ((seed >> 52) % 1_200) as u32];
    ChampionRoleStats { champion, role, games, wins, damage }
}

pub fn splitmix64(x: u64) -> u64 {
    let mut z = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

#[cfg(test)]
mod benchmark_tests {
    use super::*;

    #[tokio::test]
    async fn the_mock_has_a_full_game_and_supports_farm_less() {
        let patch = Patch::from_ddragon_version("16.23.1").unwrap();
        let http = reqwest::Client::new();
        let mid = StatsSource::Mock.benchmark(&http, ChampionId(103), Role::Middle, &patch, RankFilter::All).await;
        let mid = mid.unwrap().unwrap();
        assert_eq!((mid.cs.len(), mid.gold.len(), mid.core_item_times.len()), (30, 30, 4));
        assert!(mid.cs[0].mid.abs() < f64::EPSILON, "no minions in the first minute");
        assert!((55.0..=72.0).contains(&mid.cs[9].mid), "{:?}", mid.cs[9]);
        assert!(mid.cs[9].low < mid.cs[9].mid && mid.cs[9].mid < mid.cs[9].high);

        let support = StatsSource::Mock.benchmark(&http, ChampionId(412), Role::Utility, &patch, RankFilter::All).await;
        assert!(support.unwrap().unwrap().cs[9].mid < 15.0);
    }

    #[tokio::test]
    async fn the_server_answers_or_has_too_few_games() {
        use wiremock::matchers::{path, query_param};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let patch = Patch::from_ddragon_version("16.23.1").unwrap();
        let expected = mock_benchmark(ChampionId(103), Role::Middle, &patch, RankFilter::Gold);
        let server = MockServer::start().await;
        Mock::given(path("/v1/benchmarks/103/MIDDLE"))
            .and(query_param("patch", "16.23"))
            .and(query_param("rank", "GOLD"))
            .respond_with(ResponseTemplate::new(200).set_body_json(&expected))
            .mount(&server)
            .await;
        Mock::given(path("/v1/benchmarks/1/TOP")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        let remote = StatsSource::Remote { base_url: server.uri() };
        let http = reqwest::Client::new();

        let got = remote.benchmark(&http, ChampionId(103), Role::Middle, &patch, RankFilter::Gold).await.unwrap();
        assert_eq!(got, Some(expected));
        assert_eq!(remote.benchmark(&http, ChampionId(1), Role::Top, &patch, RankFilter::Gold).await.unwrap(), None);
    }
}

#[cfg(test)]
mod matchup_tests {
    use wiremock::matchers::{path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn patch() -> Patch {
        Patch::from_ddragon_version("16.23.1").unwrap()
    }

    #[tokio::test]
    async fn the_mock_covers_every_other_champion_and_stays_the_same() {
        let (http, patch) = (reqwest::Client::new(), patch());
        let all = [ChampionId(103), ChampionId(238), ChampionId(61)];
        let first = StatsSource::Mock.matchups(&http, ChampionId(103), Role::Middle, &patch, RankFilter::All, &all);
        let first = first.await.unwrap();
        let ids: Vec<u32> = first.opponents.iter().map(|m| m.opponent.0).collect();
        assert_eq!(ids.len(), 2);
        assert!(!ids.contains(&103));
        assert!(first.opponents.windows(2).all(|w| w[0].games >= w[1].games), "most played first");
        for m in &first.opponents {
            let rate = f64::from(m.wins) / f64::from(m.games);
            assert!((0.43..0.57).contains(&rate), "{m:?}");
        }
        let again = StatsSource::Mock.matchups(&http, ChampionId(103), Role::Middle, &patch, RankFilter::All, &all);
        assert_eq!(again.await.unwrap(), first);
    }

    #[tokio::test]
    async fn asks_the_server_for_one_champion_and_role() {
        let expected = mock_matchups(ChampionId(103), Role::Middle, &patch(), RankFilter::Gold, &[ChampionId(238)]);
        let server = MockServer::start().await;
        Mock::given(path("/v1/matchups/103/MIDDLE"))
            .and(query_param("rank", "GOLD"))
            .respond_with(ResponseTemplate::new(200).set_body_json(&expected))
            .mount(&server)
            .await;
        let remote = StatsSource::Remote { base_url: server.uri() };
        let got = remote
            .matchups(&reqwest::Client::new(), ChampionId(103), Role::Middle, &patch(), RankFilter::Gold, &[])
            .await
            .unwrap();
        assert_eq!(got, expected);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn patch() -> Patch {
        Patch::from_ddragon_version("16.23.1").unwrap()
    }

    #[test]
    fn mock_is_stable_and_plausible() {
        let champs: Vec<_> = (1..=170).map(ChampionId).collect();
        let a = mock_snapshot(&patch(), RankFilter::All, &champs);
        assert_eq!(a, mock_snapshot(&patch(), RankFilter::All, &champs));
        for row in &a.rows {
            let rate = f64::from(row.wins) / f64::from(row.games);
            assert!((0.45..0.55).contains(&rate), "{row:?}");
        }
        assert!(a.rows.len() > champs.len());
    }

    #[test]
    fn mock_changes_with_rank() {
        let champs: Vec<_> = (1..=20).map(ChampionId).collect();
        assert_ne!(
            mock_snapshot(&patch(), RankFilter::All, &champs).rows,
            mock_snapshot(&patch(), RankFilter::Diamond, &champs).rows
        );
    }

    #[test]
    fn empty_or_missing_url_means_mock() {
        assert!(StatsSource::from_url(None).is_mock());
        assert!(StatsSource::from_url(Some(String::new())).is_mock());
        assert!(!StatsSource::from_url(Some("http://localhost:8080".into())).is_mock());
    }

    #[tokio::test]
    async fn remote_sends_patch_and_rank_and_parses_snapshot() {
        use wiremock::matchers::{method, path, query_param};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let expected = mock_snapshot(&patch(), RankFilter::Diamond, &[ChampionId(1)]);
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path(routes::STATS))
            .and(query_param("patch", "16.23"))
            .and(query_param("rank", "DIAMOND"))
            .respond_with(ResponseTemplate::new(200).set_body_json(&expected))
            .expect(1)
            .mount(&server)
            .await;

        let source = StatsSource::from_url(Some(server.uri()));
        let got = source.snapshot(&reqwest::Client::new(), &patch(), RankFilter::Diamond, &[]).await.unwrap();
        assert_eq!(got, expected);
    }

    #[tokio::test]
    async fn remote_surfaces_server_errors() {
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let server = MockServer::start().await;
        Mock::given(wiremock::matchers::any()).respond_with(ResponseTemplate::new(500)).mount(&server).await;

        let source = StatsSource::from_url(Some(server.uri()));
        let err = source.snapshot(&reqwest::Client::new(), &patch(), RankFilter::All, &[]).await.unwrap_err();
        assert!(matches!(err, Error::Http(_)));
    }

    #[tokio::test]
    async fn remote_build_is_fetched_by_champion_and_role() {
        use wiremock::matchers::{method, path, query_param};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let data = crate::ddragon::tests::game_data().await;
        let expected = builds::mock(ChampionId(103), "Mage", Role::Middle, &patch(), RankFilter::Gold, &data).unwrap();
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/builds/103/MIDDLE"))
            .and(query_param("patch", "16.23"))
            .and(query_param("rank", "GOLD"))
            .respond_with(ResponseTemplate::new(200).set_body_json(&expected))
            .expect(1)
            .mount(&server)
            .await;

        let source = StatsSource::from_url(Some(server.uri()));
        let ahri = crate::ddragon::tests::ahri();
        let got = source
            .build(&reqwest::Client::new(), &ahri, Role::Middle, &patch(), RankFilter::Gold, &data)
            .await
            .unwrap();
        assert_eq!(got, expected);
    }

    #[tokio::test]
    async fn remote_profiles_are_looked_up_by_encoded_riot_id() {
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let data = crate::ddragon::tests::game_data().await;
        let id = RiotId::parse("Hide on bush#KR1").unwrap();
        let expected = profiles::mock(&id, Region::Kr, 0, &[ChampionId(103)], &data);
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/profiles/KR/Hide%20on%20bush/KR1"))
            .respond_with(ResponseTemplate::new(200).set_body_json(&expected))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET")).respond_with(ResponseTemplate::new(404)).mount(&server).await;

        let source = StatsSource::from_url(Some(format!("{}/", server.uri())));
        let http = reqwest::Client::new();
        assert_eq!(source.profile(&http, Region::Kr, &id, &[], &data).await.unwrap(), Some(expected));
        let nobody = RiotId::parse("Nobody#0000").unwrap();
        assert_eq!(source.profile(&http, Region::Kr, &nobody, &[], &data).await.unwrap(), None);
    }

    #[tokio::test]
    async fn signs_in_through_the_server_and_out() {
        use crit_types::{Account, RiotId};
        use wiremock::matchers::{body_partial_json, header, method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let server = MockServer::start().await;
        let start = SignInStart { url: "https://auth.riotgames.com/authorize?state=s".into(), handle: "h".into() };
        let session = Session {
            token: "tok".into(),
            account: Account {
                puuid: "p".into(),
                riot_id: RiotId { game_name: "Caps".into(), tag_line: "EUW".into() },
            },
        };
        Mock::given(method("POST"))
            .and(path("/v1/auth/start"))
            .respond_with(ResponseTemplate::new(200).set_body_json(&start))
            .mount(&server)
            .await;
        Mock::given(path("/v1/auth/finish"))
            .and(body_partial_json(serde_json::json!({ "handle": "h" })))
            .respond_with(ResponseTemplate::new(200).set_body_json(&session))
            .mount(&server)
            .await;
        Mock::given(path("/v1/auth/finish")).respond_with(ResponseTemplate::new(202)).mount(&server).await;
        Mock::given(method("DELETE"))
            .and(path("/v1/auth/session"))
            .and(header("authorization", "Bearer tok"))
            .respond_with(ResponseTemplate::new(204))
            .mount(&server)
            .await;
        Mock::given(method("DELETE")).respond_with(ResponseTemplate::new(500)).mount(&server).await;

        let http = reqwest::Client::new();
        let source = StatsSource::from_url(Some(server.uri()));
        assert_eq!(source.start_sign_in(&http).await.unwrap(), Some(start));
        assert_eq!(source.finish_sign_in(&http, "other").await.unwrap(), None);
        assert_eq!(source.finish_sign_in(&http, "h").await.unwrap(), Some(session));
        source.sign_out(&http, "tok").await.unwrap();
        assert!(source.sign_out(&http, "stale").await.is_err());

        let off = MockServer::start().await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(503)).mount(&off).await;
        assert_eq!(StatsSource::from_url(Some(off.uri())).start_sign_in(&http).await.unwrap(), None);
        assert_eq!(StatsSource::Mock.start_sign_in(&http).await.unwrap(), None);
        assert_eq!(StatsSource::Mock.finish_sign_in(&http, "h").await.unwrap(), None);
        StatsSource::Mock.sign_out(&http, "tok").await.unwrap();
    }

    #[tokio::test]
    async fn reads_and_sends_group_names_as_the_signed_in_player() {
        use wiremock::matchers::{body_json, header, method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let group = crit_types::GroupName { members: vec!["ana".into(), "me".into()], name: "Thursdays".into() };
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/groups/names"))
            .and(header("authorization", "Bearer tok"))
            .respond_with(ResponseTemplate::new(200).set_body_json([&group]))
            .mount(&server)
            .await;
        Mock::given(method("PUT"))
            .and(path("/v1/groups/names"))
            .and(header("authorization", "Bearer tok"))
            .and(body_json(&group))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&server)
            .await;
        let http = reqwest::Client::new();
        let source = StatsSource::Remote { base_url: server.uri() };

        assert_eq!(source.group_names(&http, "tok").await.unwrap(), Some(vec![group.clone()]));
        assert!(source.name_group(&http, "tok", &group).await.unwrap());
        assert!(source.group_names(&http, "other").await.is_err(), "not signed in as far as the server knows");
        assert_eq!(StatsSource::Mock.group_names(&http, "tok").await.unwrap(), None);
        assert!(!StatsSource::Mock.name_group(&http, "tok", &group).await.unwrap());
    }

    #[tokio::test]
    async fn sends_a_game_for_the_boards_and_reads_them() {
        use crit_types::{Better, BoardRow, Unit};
        use wiremock::matchers::{body_partial_json, method, path, query_param};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let board = Board {
            id: "jungle-cs-10".into(),
            role: Role::Jungle,
            title: "Jungle CS by 10 minutes".into(),
            unit: Unit::Count,
            better: Better::Higher,
            players: 1,
            top: vec![BoardRow { rank: 1, value: 71.0, champion: ChampionId(64), name: None }],
            yours: None,
        };
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/boards/JUNGLE"))
            .and(query_param("puuid", "me"))
            .and(query_param("champion", "64"))
            .respond_with(ResponseTemplate::new(200).set_body_json([&board]))
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/v1/boards"))
            .and(wiremock::matchers::header("authorization", "Bearer tok"))
            .and(body_partial_json(serde_json::json!({ "game_id": 1 })))
            .respond_with(ResponseTemplate::new(200).set_body_json([&board]))
            .mount(&server)
            .await;
        Mock::given(body_partial_json(serde_json::json!({ "game_id": 2 })))
            .respond_with(ResponseTemplate::new(404))
            .mount(&server)
            .await;
        Mock::given(body_partial_json(serde_json::json!({ "game_id": 3 })))
            .respond_with(ResponseTemplate::new(422).set_body_string("only ranked games go on the boards"))
            .mount(&server)
            .await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(500)).mount(&server).await;

        let http = reqwest::Client::new();
        let source = StatsSource::from_url(Some(server.uri()));
        let claim = |game_id| GameClaim { region: Region::Euw1, game_id, puuid: "me".into() };
        let placed = Submitted::Placed { boards: vec![board.clone()] };
        assert_eq!(source.submit_game(&http, &claim(1), Some("tok")).await.unwrap(), placed);
        assert_eq!(source.submit_game(&http, &claim(2), None).await.unwrap(), Submitted::NotYet);
        assert_eq!(
            source.submit_game(&http, &claim(3), None).await.unwrap(),
            Submitted::Rejected { reason: "only ranked games go on the boards".into() }
        );
        assert!(source.submit_game(&http, &claim(4), None).await.is_err());
        assert_eq!(StatsSource::Mock.submit_game(&http, &claim(1), None).await.unwrap(), Submitted::NoServer);

        assert_eq!(source.boards(&http, Role::Jungle, Some(ChampionId(64)), Some("me"), None).await.unwrap(), [board]);
        assert!(source.boards(&http, Role::Top, None, None, Some("tok")).await.is_err());
        assert_eq!(StatsSource::Mock.boards(&http, Role::Top, None, None, None).await.unwrap(), [] as [Board; 0]);
    }

    #[tokio::test]
    async fn reads_the_badge_boards() {
        use crit_types::{Badge, BadgeRow};
        use wiremock::matchers::{header, path, query_param};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let board = BadgeBoard {
            badge: Badge { id: "penta".into(), title: "Penta".into(), description: "A pentakill".into() },
            players: 1,
            top: vec![BadgeRow { rank: 1, games: 2, name: None }],
            yours: None,
        };
        let server = MockServer::start().await;
        Mock::given(path("/v1/badges"))
            .and(query_param("champion", "103"))
            .and(header("authorization", "Bearer tok"))
            .respond_with(ResponseTemplate::new(200).set_body_json([&board]))
            .mount(&server)
            .await;
        let http = reqwest::Client::new();
        let source = StatsSource::from_url(Some(server.uri()));
        assert_eq!(source.badge_boards(&http, Some(ChampionId(103)), Some("me"), Some("tok")).await.unwrap(), [board]);
        assert!(source.badge_boards(&http, None, None, None).await.is_err());
        assert_eq!(StatsSource::Mock.badge_boards(&http, None, None, None).await.unwrap(), [] as [BadgeBoard; 0]);
    }

    #[tokio::test]
    async fn badge_rarity_comes_from_the_server_and_never_from_the_mock() {
        use crit_types::Badge;
        use wiremock::matchers::{path, query_param};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let penta = Badge { id: "penta".into(), title: "Penta".into(), description: "A pentakill".into() };
        let rarity = BadgeRarity { badge: penta, games: 3, of: 4_000 };
        let server = MockServer::start().await;
        Mock::given(path(routes::BADGE_RARITY))
            .and(query_param("patch", "16.23"))
            .and(query_param("rank", "ALL"))
            .respond_with(ResponseTemplate::new(200).set_body_json([&rarity]))
            .mount(&server)
            .await;
        let http = reqwest::Client::new();
        let source = StatsSource::from_url(Some(server.uri()));
        assert_eq!(source.badge_rarity(&http, &patch()).await.unwrap(), [rarity]);
        let other = Patch::from_ddragon_version("16.22.1").unwrap();
        assert!(source.badge_rarity(&http, &other).await.is_err(), "a failed answer is an error, not no rarity");
        assert_eq!(StatsSource::Mock.badge_rarity(&http, &patch()).await.unwrap(), [] as [BadgeRarity; 0]);
    }

    #[tokio::test]
    async fn timelines_come_from_the_server_and_never_from_the_mock() {
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let timeline = PlayerTimeline {
            match_id: "EUW1_42".into(),
            champion: ChampionId(103),
            role: Some(Role::Middle),
            win: false,
            duration: 1500,
            runes: vec![],
            me: vec![],
            opponent: vec![],
            gold_lead: vec![],
            events: vec![],
            badges: Some(vec![]),
        };
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/timelines/EUW1/42/puuid-me"))
            .respond_with(ResponseTemplate::new(200).set_body_json(&timeline))
            .mount(&server)
            .await;
        Mock::given(method("GET")).respond_with(ResponseTemplate::new(404)).mount(&server).await;

        let http = reqwest::Client::new();
        let source = StatsSource::from_url(Some(server.uri()));
        assert_eq!(source.timeline(&http, Region::Euw1, 42, "puuid-me").await.unwrap(), Some(timeline));
        assert_eq!(source.timeline(&http, Region::Euw1, 43, "puuid-me").await.unwrap(), None);
        assert_eq!(StatsSource::Mock.timeline(&http, Region::Euw1, 42, "puuid-me").await.unwrap(), None);
    }

    #[tokio::test]
    async fn match_details_come_from_the_server_or_the_mock() {
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        let data = crate::ddragon::tests::game_data().await;
        let owner = RiotId::parse("Caps#EUW").unwrap();
        let champions = [ChampionId(62), ChampionId(103)];
        let game = &profiles::mock(&owner, Region::Euw1, 0, &champions, &data).matches[0];
        let detail = profiles::mock_detail(&owner, Region::Euw1, 0, &game.id, &champions, &data).unwrap();
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path(format!("/v1/matches/EUW1/{}", game.id)))
            .respond_with(ResponseTemplate::new(200).set_body_json(&detail))
            .mount(&server)
            .await;
        Mock::given(method("GET")).respond_with(ResponseTemplate::new(404)).mount(&server).await;

        let http = reqwest::Client::new();
        let source = StatsSource::from_url(Some(server.uri()));
        let remote = source.match_detail(&http, Region::Euw1, &owner, &game.id, &[], &data).await.unwrap();
        assert_eq!(remote, Some(detail.clone()));
        assert_eq!(source.match_detail(&http, Region::Euw1, &owner, "EUW1_1", &[], &data).await.unwrap(), None);

        let mocked = StatsSource::Mock.match_detail(&http, Region::Euw1, &owner, &game.id, &champions, &data).await;
        assert_eq!(mocked.unwrap().map(|d| d.teams), Some(detail.teams), "the same players, ending now");
    }

    #[tokio::test]
    async fn mock_profiles_end_now() {
        let data = crate::ddragon::tests::game_data().await;
        let id = RiotId::parse("Caps#EUW").unwrap();
        let profile = StatsSource::Mock
            .profile(&reqwest::Client::new(), Region::Euw1, &id, &[ChampionId(103)], &data)
            .await
            .unwrap()
            .unwrap();
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
        let newest = u128::try_from(profile.matches[0].started_at).unwrap();
        assert!(newest < now && now - newest < 12 * 3_600_000);
    }
}

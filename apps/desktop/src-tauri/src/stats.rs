//! Champion stats. Comes from the Rift stats server once it exists; until then from a
//! deterministic mock with the same shape.

use rift_types::{
    ChampionBuild, ChampionId, ChampionRoleStats, Patch, Profile, RankFilter, Region, RiotId, Role, StatsSnapshot,
    routes,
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
    /// `RIFT_STATS_URL` points at a stats server. Unset or empty means mock data.
    pub fn from_env() -> Self {
        Self::from_url(std::env::var("RIFT_STATS_URL").ok())
    }

    /// `RIFT_SERVER_URL` points at the Rift server, which serves profiles from the Riot API.
    /// Unset or empty means mock profiles. Stats stay separate until the crawler runs there.
    pub fn profiles_from_env() -> Self {
        Self::from_url(std::env::var("RIFT_SERVER_URL").ok())
    }

    fn from_url(url: Option<String>) -> Self {
        match url {
            Some(base_url) if !base_url.is_empty() => Self::Remote { base_url },
            _ => Self::Mock,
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
            Self::Mock => {
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
                let now = i64::try_from(now.as_millis()).unwrap_or(i64::MAX);
                Ok(Some(profiles::mock(riot_id, region, now, champions, data)))
            }
            Self::Remote { base_url } => {
                let mut url: reqwest::Url = base_url.parse().map_err(|_| Error::Malformed("stats server URL"))?;
                // Names can hold spaces and any script, so each part is its own encoded segment.
                url.path_segments_mut()
                    .map_err(|()| Error::Malformed("stats server URL"))?
                    .pop_if_empty()
                    .extend(routes::PROFILES.trim_start_matches('/').split('/'))
                    .extend([region.as_str(), &riot_id.game_name, &riot_id.tag_line]);
                let response = http.get(url).send().await?;
                if response.status() == reqwest::StatusCode::NOT_FOUND {
                    return Ok(None);
                }
                Ok(Some(response.error_for_status()?.json().await?))
            }
        }
    }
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

    StatsSnapshot { patch: patch.clone(), rank, total_matches: MOCK_TOTAL_MATCHES, bans, rows }
}

#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo bounds below u32::MAX")]
fn mock_row(champion: ChampionId, role: Role, seed: u64, min_games: u32, spread: u32) -> ChampionRoleStats {
    let games = min_games + ((seed >> 16) % u64::from(spread)) as u32;
    // Win rate between 45.5% and 54.5%.
    let basis_points = 4_550 + ((seed >> 24) % 900) as u32;
    let wins = (u64::from(games) * u64::from(basis_points) / 10_000) as u32;
    ChampionRoleStats { champion, role, games, wins }
}

pub fn splitmix64(x: u64) -> u64 {
    let mut z = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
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

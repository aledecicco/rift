//! Samples ranked solo games on one platform, tier by tier, for the current patch. Each game is
//! tagged with the tier of the player it was found through, as other stats sites do, since a
//! match has no rank of its own.

use std::sync::Arc;
use std::time::Duration;

use rift_types::{Patch, RankFilter, Region, Tier};
use serde::Deserialize;

use crate::ddragon::{self, ItemKinds};
use crate::ingest::{self, Match, RANKED_SOLO, Timeline};
use crate::riot::{Cluster, Error, Host, Riot};
use crate::store::Store;

/// Players taken from each tier per round, so every tier gets sampled early.
const PLAYERS_PER_TIER: usize = 5;
/// Recent games read per player.
const MATCHES_PER_PLAYER: usize = 20;
/// A player is read again after this long.
const RECRAWL_AFTER_SECONDS: i64 = 24 * 3_600;
const QUEUE: &str = "RANKED_SOLO_5x5";

#[derive(Debug)]
pub struct Crawler {
    /// At background priority, so lookups keep room.
    pub riot: Riot,
    pub store: Arc<Store>,
    pub region: Region,
    pub http: reqwest::Client,
    pub ddragon_url: String,
}

#[derive(Debug, thiserror::Error)]
pub enum CrawlError {
    #[error(transparent)]
    Riot(#[from] Error),
    #[error("Data Dragon: {0}")]
    Ddragon(#[from] reqwest::Error),
    #[error("Data Dragon has no patch")]
    NoPatch,
}

#[derive(Deserialize)]
struct Entry {
    puuid: String,
}

#[derive(Deserialize)]
struct League {
    entries: Vec<Entry>,
}

/// The tiers to sample, low to high.
pub const TIERS: [Tier; 10] = [
    Tier::Iron,
    Tier::Bronze,
    Tier::Silver,
    Tier::Gold,
    Tier::Platinum,
    Tier::Emerald,
    Tier::Diamond,
    Tier::Master,
    Tier::Grandmaster,
    Tier::Challenger,
];

fn rank(tier: Tier) -> RankFilter {
    match tier {
        Tier::Iron => RankFilter::Iron,
        Tier::Bronze => RankFilter::Bronze,
        Tier::Silver => RankFilter::Silver,
        Tier::Gold => RankFilter::Gold,
        Tier::Platinum => RankFilter::Platinum,
        Tier::Emerald => RankFilter::Emerald,
        Tier::Diamond => RankFilter::Diamond,
        Tier::Master => RankFilter::Master,
        Tier::Grandmaster => RankFilter::Grandmaster,
        Tier::Challenger => RankFilter::Challenger,
    }
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
}

impl Crawler {
    /// Crawls for the life of the server. Failures wait a minute and start the round over.
    pub async fn run(self) {
        let mut round = 0;
        loop {
            match self.round(round).await {
                Ok(stored) => tracing::info!(round, stored, "crawl round done"),
                Err(err) => {
                    tracing::warn!(%err, "crawl round failed");
                    tokio::time::sleep(Duration::from_secs(60)).await;
                }
            }
            round += 1;
        }
    }

    /// One pass over every tier. Returns how many games it stored.
    ///
    /// # Errors
    /// When Data Dragon or Riot fail.
    pub async fn round(&self, round: usize) -> Result<usize, CrawlError> {
        let version = ddragon::latest_version(&self.http, &self.ddragon_url).await?;
        let patch = Patch::from_ddragon_version(&version).ok_or(CrawlError::NoPatch)?;
        let kinds = ddragon::item_kinds(&self.http, &self.ddragon_url, &version).await?;
        let mut stored = 0;
        for tier in TIERS {
            for puuid in self.players(tier, round).await?.into_iter().take(PLAYERS_PER_TIER) {
                if self.store.crawled_since(&puuid, now() - RECRAWL_AFTER_SECONDS) {
                    continue;
                }
                stored += self.player(&puuid, tier, &patch, &kinds).await?;
                self.store.mark_crawled(&puuid, now());
            }
        }
        Ok(stored)
    }

    /// A page of players from a tier. Divisions take turns from round to round.
    async fn players(&self, tier: Tier, round: usize) -> Result<Vec<String>, Error> {
        let platform = Host::Platform(self.region);
        let tier_name = serde_json::to_value(tier).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default();
        let entries = if tier.has_divisions() {
            let division = ["I", "II", "III", "IV"][round % 4];
            self.riot
                .get::<Vec<Entry>>(
                    platform,
                    &["lol", "league", "v4", "entries", QUEUE, &tier_name, division],
                    &[("page", "1")],
                )
                .await?
                .unwrap_or_default()
        } else {
            let league = format!("{}leagues", tier_name.to_lowercase());
            self.riot
                .get::<League>(platform, &["lol", "league", "v4", &league, "by-queue", QUEUE], &[])
                .await?
                .map_or_else(Vec::new, |l| l.entries)
        };
        // Start at a different player each round, so the same few are not read every time.
        let mut puuids: Vec<String> = entries.into_iter().map(|e| e.puuid).collect();
        if !puuids.is_empty() {
            let shift = (round * PLAYERS_PER_TIER) % puuids.len();
            puuids.rotate_left(shift);
        }
        Ok(puuids)
    }

    /// Stores a player's recent games on `patch`, newest first, until an older patch shows up.
    async fn player(&self, puuid: &str, tier: Tier, patch: &Patch, kinds: &ItemKinds) -> Result<usize, Error> {
        let cluster = Host::Cluster(Cluster::for_matches(self.region));
        let (queue, count) = (RANKED_SOLO.to_string(), MATCHES_PER_PLAYER.to_string());
        let ids = self
            .riot
            .get::<Vec<String>>(
                cluster,
                &["lol", "match", "v5", "matches", "by-puuid", puuid, "ids"],
                &[("queue", &queue), ("count", &count)],
            )
            .await?
            .unwrap_or_default();
        let mut stored = 0;
        for id in ids {
            if self.store.has_match(&id) {
                // Newest first: a stored game from an older patch means the rest are older too.
                if self.store.is_from_other_patch(&id, patch) {
                    break;
                }
                continue;
            }
            let Some(m) = self.riot.get::<Match>(cluster, &["lol", "match", "v5", "matches", &id], &[]).await? else {
                continue;
            };
            let game_patch = m.patch();
            if game_patch.as_ref() != Some(patch) {
                // Newest first: everything after this is older too.
                self.store.skip_match(&id, game_patch.as_ref());
                break;
            }
            if !m.is_countable() {
                self.store.skip_match(&id, game_patch.as_ref());
                continue;
            }
            let timeline =
                self.riot.get::<Timeline>(cluster, &["lol", "match", "v5", "matches", &id, "timeline"], &[]).await?;
            match timeline.and_then(|t| ingest::game(&m, &t, kinds)) {
                Some(game) => {
                    self.store.insert_game(&game, rank(tier));
                    stored += 1;
                }
                None => self.store.skip_match(&id, game_patch.as_ref()),
            }
        }
        Ok(stored)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use wiremock::matchers::{method, path, path_regex, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;
    use crate::ingest::tests::fixture;

    async fn serve(server: &MockServer, route: &str, body: Value) {
        Mock::given(method("GET"))
            .and(path(route))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .mount(server)
            .await;
    }

    /// Riot with one Gold player and one Challenger, who share the four fixture games. A fifth,
    /// older game sits behind them and must never be fetched.
    async fn fake_riot() -> MockServer {
        let server = MockServer::start().await;
        for division in ["I", "II", "III", "IV"] {
            let route = format!("/euw1/lol/league/v4/entries/RANKED_SOLO_5x5/GOLD/{division}");
            serve(&server, &route, json!([{ "puuid": "gold-player", "tier": "GOLD", "rank": division }])).await;
        }
        serve(
            &server,
            "/euw1/lol/league/v4/challengerleagues/by-queue/RANKED_SOLO_5x5",
            json!({ "entries": [{ "puuid": "apex-player" }] }),
        )
        .await;
        Mock::given(path_regex("^/euw1/lol/league/v4/entries/"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([])))
            .mount(&server)
            .await;
        Mock::given(path_regex("^/europe/lol/match/v5/matches/by-puuid/[^/]+/ids$"))
            .and(query_param("queue", "420"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([
                "EUW1_7400000001",
                "EUW1_7400000004",
                "EUW1_7400000002",
                "EUW1_7400000003",
                "EUW1_7300000000",
                "EUW1_7200000000"
            ])))
            .mount(&server)
            .await;
        for n in 1..=4 {
            serve(&server, &format!("/europe/lol/match/v5/matches/EUW1_740000000{n}"), fixture(&format!("ranked-{n}")))
                .await;
            serve(
                &server,
                &format!("/europe/lol/match/v5/matches/EUW1_740000000{n}/timeline"),
                fixture(&format!("ranked-{n}-timeline")),
            )
            .await;
        }
        let mut old: Value = fixture("ranked-1");
        old["metadata"]["matchId"] = "EUW1_7300000000".into();
        old["info"]["gameVersion"] = "16.22.401.1".into();
        serve(&server, "/europe/lol/match/v5/matches/EUW1_7300000000", old).await;
        server
    }

    async fn crawler(riot: &MockServer, store: Arc<Store>) -> (Crawler, MockServer) {
        let ddragon = crate::ddragon::tests::fake_ddragon().await;
        let crawler = Crawler {
            riot: crate::profile::tests::riot(riot).background(),
            store,
            region: Region::Euw1,
            http: reqwest::Client::new(),
            ddragon_url: ddragon.uri(),
        };
        (crawler, ddragon)
    }

    #[tokio::test]
    async fn stores_this_patchs_ranked_games_tagged_with_the_players_tier() {
        let riot = fake_riot().await;
        let store = Arc::new(Store::in_memory());
        let (crawler, _ddragon) = crawler(&riot, Arc::clone(&store)).await;

        let stored = crawler.round(0).await.unwrap();

        assert_eq!(stored, 3, "three ranked games; the remake does not count");
        let patch = Patch::from_ddragon_version("16.23.1").unwrap();
        assert_eq!(store.snapshot(&patch, RankFilter::Gold).total_matches, 3, "found through the Gold player first");
        assert_eq!(store.snapshot(&patch, RankFilter::Challenger).total_matches, 0);
        assert!(store.has_match("EUW1_7400000004"), "the remake is remembered");
        assert!(store.has_match("EUW1_7300000000"), "the older game is remembered");

        let requests = riot.received_requests().await.unwrap();
        let fetched = |p: &str| requests.iter().filter(|r| r.url.path() == p).count();
        assert_eq!(fetched("/europe/lol/match/v5/matches/EUW1_7200000000"), 0, "nothing past the older patch");
        assert_eq!(fetched("/europe/lol/match/v5/matches/EUW1_7400000001"), 1, "the second player reuses stored games");
        assert_eq!(fetched("/europe/lol/match/v5/matches/EUW1_7400000004/timeline"), 0, "no timeline for a remake");
    }

    #[tokio::test]
    async fn players_read_today_are_not_read_again() {
        let riot = fake_riot().await;
        let store = Arc::new(Store::in_memory());
        let (crawler, _ddragon) = crawler(&riot, Arc::clone(&store)).await;

        crawler.round(0).await.unwrap();
        let before = riot.received_requests().await.unwrap().len();
        assert_eq!(crawler.round(1).await.unwrap(), 0);

        let after: Vec<String> =
            riot.received_requests().await.unwrap()[before..].iter().map(|r| r.url.path().to_owned()).collect();
        assert!(after.iter().all(|p| p.starts_with("/euw1/lol/league/")), "only the ladders: {after:?}");
    }

    #[tokio::test]
    async fn riot_failures_end_the_round() {
        let riot = MockServer::start().await;
        Mock::given(wiremock::matchers::any()).respond_with(ResponseTemplate::new(500)).mount(&riot).await;
        let (crawler, _ddragon) = crawler(&riot, Arc::new(Store::in_memory())).await;
        assert!(matches!(crawler.round(0).await, Err(CrawlError::Riot(Error::Status(500)))));
    }

    #[test]
    fn tiers_map_to_rank_filters() {
        assert_eq!(rank(Tier::Emerald), RankFilter::Emerald);
        assert_eq!(rank(Tier::Challenger), RankFilter::Challenger);
    }
}

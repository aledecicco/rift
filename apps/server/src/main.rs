//! The Rift server: holds the Riot API key and serves what the desktop app needs from the Riot
//! Web API: profiles looked up on demand, and stats and builds from the games it crawls.

mod crawl;
mod ddragon;
mod ingest;
mod limit;
mod profile;
mod records;
mod riot;
mod store;
mod timeline;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use rift_types::{ChampionId, ClearClaim, Patch, RankFilter, Region, RiotId, Role, routes};
use serde::Deserialize;

#[derive(Debug)]
struct App {
    riot: riot::Riot,
    cache: profile::Cache,
    store: Arc<store::Store>,
    timelines: timeline::Cache,
}

/// What the desktop app sends with stats and build requests.
#[derive(Deserialize)]
struct StatsQuery {
    patch: Patch,
    #[serde(default)]
    rank: RankFilter,
}

fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route(&format!("{}/{{region}}/{{name}}/{{tag}}", routes::PROFILES), get(get_profile))
        .route(routes::STATS, get(get_stats))
        .route(&format!("{}/{{champion}}/{{role}}", routes::BUILDS), get(get_build))
        .route(&format!("{}/{{champion}}/{{role}}", routes::MATCHUPS), get(get_matchups))
        .route(&format!("{}/{{champion}}/{{role}}", routes::BENCHMARKS), get(get_benchmark))
        .route(&format!("{}/{{region}}/{{game_id}}/{{puuid}}", routes::TIMELINES), get(get_timeline))
        .route(routes::CLEAR_RECORDS, post(post_clear))
        .with_state(app)
}

async fn get_stats(State(app): State<Arc<App>>, Query(q): Query<StatsQuery>) -> Response {
    Json(app.store.snapshot(&q.patch, q.rank)).into_response()
}

async fn get_build(
    State(app): State<Arc<App>>,
    Path((champion, role)): Path<(u32, Role)>,
    Query(q): Query<StatsQuery>,
) -> Response {
    match app.store.build(ChampionId(champion), role, &q.patch, q.rank) {
        Some(build) => Json(build).into_response(),
        None => (StatusCode::NOT_FOUND, "no games crawled for this champion and role yet").into_response(),
    }
}

async fn get_matchups(
    State(app): State<Arc<App>>,
    Path((champion, role)): Path<(u32, Role)>,
    Query(q): Query<StatsQuery>,
) -> Response {
    Json(app.store.matchups(ChampionId(champion), role, &q.patch, q.rank)).into_response()
}

async fn get_benchmark(
    State(app): State<Arc<App>>,
    Path((champion, role)): Path<(u32, Role)>,
    Query(q): Query<StatsQuery>,
) -> Response {
    match app.store.benchmark(ChampionId(champion), role, &q.patch, q.rank) {
        Some(benchmark) => Json(benchmark).into_response(),
        None => (StatusCode::NOT_FOUND, "too few games crawled for this champion and role yet").into_response(),
    }
}

async fn get_timeline(
    State(app): State<Arc<App>>,
    Path((region, game_id, puuid)): Path<(Region, u64, String)>,
) -> Response {
    match timeline::player_timeline(&app.riot, &app.timelines, region, game_id, &puuid).await {
        Ok(Some(timeline)) => Json(timeline).into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, "Riot has not published this game for this player yet").into_response(),
        Err(err) => riot_failure(&err, "timeline lookup failed"),
    }
}

/// Checks a full clear against Riot's record of the game, keeps it, and answers with the board
/// of its champion. Answers 404 while Riot has not published the game, and 422 for a claim that
/// does not fit it.
async fn post_clear(State(app): State<Arc<App>>, Json(claim): Json<ClearClaim>) -> Response {
    let game =
        match timeline::player_timeline(&app.riot, &app.timelines, claim.region, claim.game_id, &claim.puuid).await {
            Ok(Some(game)) => game,
            Ok(None) => {
                return (StatusCode::NOT_FOUND, "Riot has not published this game for this player yet").into_response();
            }
            Err(err) => return riot_failure(&err, "timeline lookup failed"),
        };
    match records::verify(&claim, &game) {
        Ok(full) => {
            app.store.add_clear(claim.game_id, &claim.puuid, game.champion, full, &claim.camps);
            Json(app.store.clear_board(game.champion, &claim.puuid)).into_response()
        }
        Err(rejected) => (StatusCode::UNPROCESSABLE_ENTITY, rejected.to_string()).into_response(),
    }
}

/// Riot's API failing, as an answer: busy with a retry time when rate limited.
fn riot_failure(err: &riot::Error, what: &str) -> Response {
    if let riot::Error::RateLimited(seconds) = err {
        let mut response = (StatusCode::SERVICE_UNAVAILABLE, "busy; try again shortly").into_response();
        response.headers_mut().insert(header::RETRY_AFTER, HeaderValue::from(*seconds));
        return response;
    }
    tracing::error!(%err, "{what}");
    (StatusCode::BAD_GATEWAY, "Riot's API failed").into_response()
}

async fn get_profile(
    State(app): State<Arc<App>>,
    Path((region, name, tag)): Path<(Region, String, String)>,
) -> Response {
    let Some(id) = RiotId::parse(&format!("{name}#{tag}")) else {
        return (StatusCode::BAD_REQUEST, "not a Riot ID").into_response();
    };
    match profile::profile(&app.riot, &app.cache, region, &id).await {
        Ok(Some(profile)) => Json(profile).into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, "no such player").into_response(),
        Err(err) => riot_failure(&err, "profile lookup failed"),
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let key = std::env::var("RIOT_API_KEY").map_err(|_| "set RIOT_API_KEY to a key from developer.riotgames.com")?;
    let bind: SocketAddr = std::env::var("RIFT_BIND").unwrap_or_else(|_| "127.0.0.1:8787".into()).parse()?;
    let limits = match std::env::var("RIOT_RATE_LIMITS") {
        Ok(spec) => {
            limit::Limiter::parse(&spec).ok_or("RIOT_RATE_LIMITS takes counts per seconds, like 20:1,100:120")?
        }
        Err(_) => limit::Limiter::development(),
    };
    let riot = riot::Riot::new(key, None, Arc::new(limits))?;
    let db = std::env::var("RIFT_DB").unwrap_or_else(|_| "rift.db".into());
    let store = Arc::new(store::Store::open(std::path::Path::new(&db))?);

    // The crawler only runs when told which platform to sample, such as EUW1.
    if let Ok(region) = std::env::var("RIFT_CRAWL_REGION") {
        let region: Region =
            serde_json::from_value(region.into()).map_err(|_| "RIFT_CRAWL_REGION takes a platform, like EUW1")?;
        let crawler = crawl::Crawler {
            riot: riot.background(),
            store: Arc::clone(&store),
            region,
            http: reqwest::Client::new(),
            ddragon_url: ddragon::BASE_URL.to_owned(),
        };
        tracing::info!(region = region.as_str(), "crawling");
        tokio::spawn(crawler.run());
    }

    let app = Arc::new(App { riot, cache: profile::Cache::default(), store, timelines: timeline::Cache::default() });

    let listener = tokio::net::TcpListener::bind(bind).await?;
    tracing::info!(%bind, "listening");
    axum::serve(listener, router(app)).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

/// Ctrl-C, or SIGTERM from a container runtime.
async fn shutdown() {
    #[cfg(unix)]
    if let Ok(mut term) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = term.recv() => {}
        }
        return;
    }
    let _ = tokio::signal::ctrl_c().await;
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::Request;
    use tower::ServiceExt;
    use wiremock::matchers::any;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    async fn call(server: &MockServer, uri: &str) -> (StatusCode, Option<String>, String) {
        call_with(server, Arc::new(store::Store::in_memory()), uri).await
    }

    async fn call_with(
        server: &MockServer,
        store: Arc<store::Store>,
        uri: &str,
    ) -> (StatusCode, Option<String>, String) {
        send(server, store, Request::get(uri).body(Body::empty()).unwrap()).await
    }

    async fn send(
        server: &MockServer,
        store: Arc<store::Store>,
        request: Request<Body>,
    ) -> (StatusCode, Option<String>, String) {
        let app = Arc::new(App {
            riot: profile::tests::riot(server),
            cache: profile::Cache::default(),
            store,
            timelines: timeline::Cache::default(),
        });
        let response = router(app).oneshot(request).await.unwrap();
        let status = response.status();
        let retry = response.headers().get(header::RETRY_AFTER).map(|v| v.to_str().unwrap().to_owned());
        let body = axum::body::to_bytes(response.into_body(), 1 << 20).await.unwrap();
        (status, retry, String::from_utf8(body.to_vec()).unwrap())
    }

    #[tokio::test]
    async fn serves_profiles_by_region_and_riot_id() {
        let riot = profile::tests::fake_riot().await;

        let (status, _, body) = call(&riot, "/v1/profiles/EUW1/Caps/EUW").await;

        assert_eq!(status, StatusCode::OK);
        let profile: rift_types::Profile = serde_json::from_str(&body).unwrap();
        assert_eq!(profile.riot_id.game_name, "Caps");
        assert_eq!(profile.matches.len(), 2);
    }

    #[tokio::test]
    async fn answers_404_400_and_503_as_the_desktop_app_expects() {
        let riot = profile::tests::fake_riot().await;
        assert_eq!(call(&riot, "/v1/profiles/EUW1/Nobody/EUW").await.0, StatusCode::NOT_FOUND);
        assert_eq!(call(&riot, "/v1/profiles/EUW1/x/EUW").await.0, StatusCode::BAD_REQUEST, "name too short");
        assert_eq!(call(&riot, "/v1/profiles/MOON/Caps/EUW").await.0, StatusCode::BAD_REQUEST);
        assert_eq!(call(&riot, "/healthz").await.0, StatusCode::OK);

        let busy = MockServer::start().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "60"))
            .mount(&busy)
            .await;
        let (status, retry, _) = call(&busy, "/v1/profiles/EUW1/Caps/EUW").await;
        assert_eq!((status, retry.as_deref()), (StatusCode::SERVICE_UNAVAILABLE, Some("60")));

        let broken = MockServer::start().await;
        Mock::given(any()).respond_with(ResponseTemplate::new(500)).mount(&broken).await;
        assert_eq!(call(&broken, "/v1/profiles/EUW1/Caps/EUW").await.0, StatusCode::BAD_GATEWAY);
    }

    #[tokio::test]
    async fn serves_a_players_timeline_and_404_until_riot_publishes_it() {
        let riot = MockServer::start().await;
        let fixture = |name: &str| -> serde_json::Value {
            let path = format!("{}/fixtures/riot/{name}.json", env!("CARGO_MANIFEST_DIR"));
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
        };
        Mock::given(wiremock::matchers::path("/europe/lol/match/v5/matches/EUW1_7400000001"))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("ranked-1")))
            .mount(&riot)
            .await;
        Mock::given(wiremock::matchers::path("/europe/lol/match/v5/matches/EUW1_7400000001/timeline"))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("ranked-1-timeline")))
            .mount(&riot)
            .await;
        Mock::given(any()).respond_with(ResponseTemplate::new(404)).mount(&riot).await;

        let (status, _, body) = call(&riot, "/v1/timelines/EUW1/7400000001/puuid-1-1").await;
        assert_eq!(status, StatusCode::OK);
        let timeline: rift_types::PlayerTimeline = serde_json::from_str(&body).unwrap();
        assert_eq!(timeline.match_id, "EUW1_7400000001");
        assert_eq!(call(&riot, "/v1/timelines/EUW1/7400000009/puuid-1-1").await.0, StatusCode::NOT_FOUND);

        let busy = MockServer::start().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "30"))
            .mount(&busy)
            .await;
        let (status, retry, _) = call(&busy, "/v1/timelines/EUW1/7400000001/puuid-1-1").await;
        assert_eq!((status, retry.as_deref()), (StatusCode::SERVICE_UNAVAILABLE, Some("30")));
    }

    #[tokio::test]
    async fn checks_a_clear_against_riots_record_and_ranks_it() {
        let riot = MockServer::start().await;
        let fixture = |name: &str| -> serde_json::Value {
            let path = format!("{}/fixtures/riot/{name}.json", env!("CARGO_MANIFEST_DIR"));
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
        };
        Mock::given(wiremock::matchers::path("/europe/lol/match/v5/matches/EUW1_7400000001"))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("ranked-1")))
            .mount(&riot)
            .await;
        Mock::given(wiremock::matchers::path("/europe/lol/match/v5/matches/EUW1_7400000001/timeline"))
            .respond_with(ResponseTemplate::new(200).set_body_json(fixture("ranked-1-timeline")))
            .mount(&riot)
            .await;
        Mock::given(any()).respond_with(ResponseTemplate::new(404)).mount(&riot).await;
        let store = Arc::new(store::Store::in_memory());
        let claim = |game_id: u64, puuid: &str, full: f64| {
            let camps: Vec<f64> = (0..6).map(|i| full - f64::from(5 - i) * 15.0).collect();
            let body = serde_json::json!({ "region": "EUW1", "game_id": game_id, "puuid": puuid, "camps": camps });
            Request::post(routes::CLEAR_RECORDS)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_string()))
                .unwrap()
        };

        // The jungler has 12 CS at 3:00 and 20 at 4:00.
        let (status, _, body) = send(&riot, store.clone(), claim(7_400_000_001, "puuid-1-3", 185.4)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let board: rift_types::ClearBoard = serde_json::from_str(&body).unwrap();
        assert_eq!(board.fastest, [185.4]);
        assert_eq!(board.yours, Some(rift_types::ClearPlace { time: 185.4, rank: 1 }));

        let (status, _, body) = send(&riot, store.clone(), claim(7_400_000_001, "puuid-1-3", 170.0)).await;
        assert_eq!(
            (status, body.as_str()),
            (StatusCode::UNPROCESSABLE_ENTITY, "Riot's record of the game does not show a full clear by then")
        );
        assert_eq!(
            send(&riot, store.clone(), claim(7_400_000_001, "puuid-1-1", 185.0)).await.0,
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(send(&riot, store, claim(7_400_000_009, "puuid-1-3", 185.0)).await.0, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn names_with_spaces_and_other_scripts_are_decoded() {
        let riot = MockServer::start().await;
        Mock::given(wiremock::matchers::path("/asia/riot/account/v1/accounts/by-riot-id/Hide%20on%20bush/KR1"))
            .respond_with(ResponseTemplate::new(404))
            .expect(1)
            .mount(&riot)
            .await;
        Mock::given(wiremock::matchers::path(
            "/asia/riot/account/v1/accounts/by-riot-id/%ED%8E%98%EC%9D%B4%EC%BB%A4/KR1",
        ))
        .respond_with(ResponseTemplate::new(404))
        .expect(1)
        .mount(&riot)
        .await;

        assert_eq!(call(&riot, "/v1/profiles/KR/Hide%20on%20bush/KR1").await.0, StatusCode::NOT_FOUND);
        assert_eq!(call(&riot, "/v1/profiles/KR/%ED%8E%98%EC%9D%B4%EC%BB%A4/KR1").await.0, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn serves_stats_and_builds_from_crawled_games() {
        let riot = MockServer::start().await;
        let store = Arc::new(store::tests::crawled().await);

        let (status, _, body) = call_with(&riot, Arc::clone(&store), "/v1/stats?patch=16.23&rank=GOLD").await;
        assert_eq!(status, StatusCode::OK);
        let snapshot: rift_types::StatsSnapshot = serde_json::from_str(&body).unwrap();
        assert_eq!((snapshot.total_matches, snapshot.rank), (2, RankFilter::Gold));

        let (_, _, body) = call_with(&riot, Arc::clone(&store), "/v1/stats?patch=16.23").await;
        let snapshot: rift_types::StatsSnapshot = serde_json::from_str(&body).unwrap();
        assert_eq!(snapshot.total_matches, 3, "no rank means every rank");

        let (status, _, body) =
            call_with(&riot, Arc::clone(&store), "/v1/builds/103/MIDDLE?patch=16.23&rank=ALL").await;
        assert_eq!(status, StatusCode::OK);
        let build: rift_types::ChampionBuild = serde_json::from_str(&body).unwrap();
        assert_eq!((build.champion, build.games), (ChampionId(103), 3));

        let (status, _, body) =
            call_with(&riot, Arc::clone(&store), "/v1/matchups/103/MIDDLE?patch=16.23&rank=ALL").await;
        assert_eq!(status, StatusCode::OK);
        let matchups: rift_types::Matchups = serde_json::from_str(&body).unwrap();
        assert_eq!(matchups.opponents.len(), 1);

        let (status, _, body) =
            call_with(&riot, Arc::clone(&store), "/v1/benchmarks/103/MIDDLE?patch=16.23&rank=ALL").await;
        assert_eq!(status, StatusCode::OK);
        let benchmark: rift_types::Benchmark = serde_json::from_str(&body).unwrap();
        assert_eq!((benchmark.games, benchmark.cs.len()), (3, 30));
        let few = call_with(&riot, Arc::clone(&store), "/v1/benchmarks/103/MIDDLE?patch=16.23&rank=GOLD").await;
        assert_eq!(few.0, StatusCode::NOT_FOUND);

        let missing = call_with(&riot, Arc::clone(&store), "/v1/builds/103/TOP?patch=16.23&rank=ALL").await;
        assert_eq!(missing.0, StatusCode::NOT_FOUND);
        assert_eq!(
            call_with(&riot, Arc::clone(&store), "/v1/builds/103/MID?patch=16.23").await.0,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(call_with(&riot, store, "/v1/stats").await.0, StatusCode::BAD_REQUEST, "the patch is required");
    }
}

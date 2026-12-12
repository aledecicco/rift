//! The Crit server: holds the Riot API key and serves what the desktop app needs from the Riot
//! Web API: profiles looked up on demand, and stats and builds from the games it crawls.

mod auth;
mod badges;
mod boards;
mod crawl;
mod ddragon;
mod duels;
mod groups;
mod ingest;
mod kits;
mod limit;
mod profile;
mod riot;
mod store;
mod timeline;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use crit_types::{ChampionId, GameClaim, Patch, PatchPair, RankFilter, Region, RiotId, Role, routes};
use serde::Deserialize;

#[derive(Debug)]
struct App {
    riot: riot::Riot,
    /// `None` while the server has no Riot Sign On client.
    rso: Option<auth::Rso>,
    logins: auth::Logins,
    cache: profile::Cache,
    store: Arc<store::Store>,
    timelines: timeline::Cache,
    kits: kits::Kits,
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
        .route(&format!("{}/{{region}}/{{match_id}}", routes::MATCHES), get(get_match))
        .route(routes::STATS, get(get_stats))
        .route(routes::DAYS, get(get_days))
        .route(routes::ABILITY_CHANGES, get(get_ability_changes))
        .route(&format!("{}/{{champion}}/{{role}}", routes::BUILDS), get(get_build))
        .route(&format!("{}/{{champion}}/{{role}}", routes::MATCHUPS), get(get_matchups))
        .route(&format!("{}/{{champion}}/{{role}}", routes::BENCHMARKS), get(get_benchmark))
        .route(&format!("{}/{{region}}/{{game_id}}/{{puuid}}", routes::TIMELINES), get(get_timeline))
        .route(routes::BOARDS, post(post_board_game))
        .route(&format!("{}/{{role}}", routes::BOARDS), get(get_boards))
        .route(routes::BADGES, get(get_badges))
        .route(routes::BADGE_RARITY, get(get_badge_rarity))
        .route(routes::SIGN_IN, post(post_sign_in))
        .route(routes::SIGN_IN_CALLBACK, get(get_sign_in_callback))
        .route(routes::SIGN_IN_FINISH, post(post_sign_in_finish))
        .route(routes::SESSION, get(get_session).delete(delete_session))
        .route(routes::GROUP_NAMES, get(get_group_names).put(put_group_name))
        .route(routes::DUELS, get(get_duels).post(post_duel))
        .route(routes::DUEL_QUEUE, post(post_duel_queue).delete(delete_duel_queue))
        .route(routes::DUEL_SEASON, get(get_duel_season).post(post_duel_season))
        .route(&format!("{}/{{puuid}}", routes::DUEL_PLAYERS), get(get_duel_player))
        .route(&format!("{}/{{id}}/report", routes::DUELS), post(post_duel_report))
        .route(&format!("{}/{{id}}/{{answer}}", routes::DUELS), post(post_duel_answer))
        .with_state(app)
}

async fn get_stats(State(app): State<Arc<App>>, Query(q): Query<StatsQuery>) -> Response {
    Json(app.store.snapshot(&q.patch, q.rank)).into_response()
}

async fn get_days(State(app): State<Arc<App>>, Query(q): Query<StatsQuery>) -> Response {
    Json(app.store.days(&q.patch, q.rank)).into_response()
}

async fn get_ability_changes(State(app): State<Arc<App>>, Query(pair): Query<PatchPair>) -> Response {
    match app.kits.changes(&pair).await {
        Ok(changes) => Json(changes).into_response(),
        Err(err) => {
            tracing::warn!(%err, "could not compare ability damage");
            (StatusCode::BAD_GATEWAY, "could not read the game's files").into_response()
        }
    }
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

/// Who asks for the boards, to show where they stand, and the champion to narrow them to.
#[derive(Deserialize)]
struct BoardsQuery {
    puuid: Option<String>,
    champion: Option<u32>,
}

/// The boards of a role, of every champion or `champion`'s, with where the signed-in player
/// stands, or the player `puuid` names.
async fn get_boards(
    State(app): State<Arc<App>>,
    Path(role): Path<Role>,
    Query(q): Query<BoardsQuery>,
    headers: HeaderMap,
) -> Json<Vec<crit_types::Board>> {
    let puuid = signed_in(&app, &headers).map(|a| a.puuid).or(q.puuid);
    let champion = q.champion.map(ChampionId);
    Json(boards::of(role).map(|spec| app.store.board(spec, champion, puuid.as_deref())).collect())
}

/// Who earned each badge most often in games put on the boards, on every champion or one.
async fn get_badges(
    State(app): State<Arc<App>>,
    Query(q): Query<BoardsQuery>,
    headers: HeaderMap,
) -> Json<Vec<crit_types::BadgeBoard>> {
    let puuid = signed_in(&app, &headers).map(|a| a.puuid).or(q.puuid);
    let champion = q.champion.map(ChampionId);
    Json(badges::RULES.iter().map(|rule| app.store.badge_board(rule, champion, puuid.as_deref())).collect())
}

async fn get_badge_rarity(
    State(app): State<Arc<App>>,
    Query(q): Query<StatsQuery>,
) -> Json<Vec<crit_types::BadgeRarity>> {
    Json(app.store.badge_rarity(&q.patch, q.rank))
}

/// The account whose session token the request carries.
fn signed_in(app: &App, headers: &HeaderMap) -> Option<crit_types::Account> {
    let token = headers.get(header::AUTHORIZATION)?.to_str().ok()?.strip_prefix("Bearer ")?;
    app.store.session(&auth::hash(token))
}

const NO_SIGN_IN: &str = "Sign in with Riot is not set up on this server yet";

/// Starts a sign-in: Riot's page for the player's browser, and the handle the app finishes it with.
async fn post_sign_in(State(app): State<Arc<App>>) -> Response {
    let Some(rso) = &app.rso else { return (StatusCode::SERVICE_UNAVAILABLE, NO_SIGN_IN).into_response() };
    let (state, handle) = app.logins.start();
    Json(crit_types::SignInStart { url: rso.authorize_url(&state), handle }).into_response()
}

#[derive(Deserialize)]
struct Callback {
    state: String,
    code: Option<String>,
}

/// Where Riot sends the player's browser back. Trades the code for the account, and answers the
/// browser with a page that sends the player back to Crit.
async fn get_sign_in_callback(State(app): State<Arc<App>>, Query(q): Query<Callback>) -> Response {
    let page = |status, message: &str| (status, Html(auth::page(message))).into_response();
    let Some(rso) = &app.rso else { return page(StatusCode::SERVICE_UNAVAILABLE, NO_SIGN_IN) };
    if !app.logins.knows(&q.state) {
        return page(StatusCode::BAD_REQUEST, "This sign-in has expired. Start again from Crit.");
    }
    let Some(code) = q.code else {
        return page(StatusCode::BAD_REQUEST, "You did not sign in. Start again from Crit when you want to.");
    };
    match rso.account(&code).await {
        Ok(account) => {
            let token = auth::token();
            let at = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_secs().cast_signed());
            app.store.add_session(&auth::hash(&token), &account, at);
            let message = format!(
                "Signed in as {}#{}. You can close this tab and go back to Crit.",
                account.riot_id.game_name, account.riot_id.tag_line
            );
            app.logins.complete(&q.state, crit_types::Session { token, account });
            page(StatusCode::OK, &message)
        }
        Err(err) => {
            tracing::error!(%err, "sign-in failed");
            page(StatusCode::BAD_GATEWAY, "Riot could not sign you in. Try again from Crit.")
        }
    }
}

/// The session, once the player has signed in in their browser.
async fn post_sign_in_finish(State(app): State<Arc<App>>, Json(finish): Json<crit_types::SignInFinish>) -> Response {
    match app.logins.finish(&finish.handle) {
        auth::Finished::Done(session) => Json(session).into_response(),
        auth::Finished::Waiting => StatusCode::ACCEPTED.into_response(),
        auth::Finished::Unknown => (StatusCode::NOT_FOUND, "no such sign-in, or it expired").into_response(),
    }
}

async fn get_session(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    match signed_in(&app, &headers) {
        Some(account) => Json(account).into_response(),
        None => StatusCode::UNAUTHORIZED.into_response(),
    }
}

/// Signs out. The player's name leaves the boards with their last session.
async fn delete_session(State(app): State<Arc<App>>, headers: HeaderMap) -> StatusCode {
    let token = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()?.strip_prefix("Bearer "));
    if let Some(token) = token {
        app.store.end_session(&auth::hash(token));
    }
    StatusCode::NO_CONTENT
}

/// Unix time in seconds.
fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
}

/// Where the asking player plays: a duel season is one region's.
#[derive(Deserialize)]
struct DuelQuery {
    region: Region,
}

/// A duel answer: what was asked for, why it was refused, or 500 when the database failed.
fn duel_answer<T: serde::Serialize>(done: Option<Result<T, duels::Refused>>) -> Response {
    use duels::Refused;
    match done {
        Some(Ok(value)) => Json(value).into_response(),
        Some(Err(refused)) => {
            let status = match refused {
                Refused::NotOnCrit | Refused::NoSuchDuel => StatusCode::NOT_FOUND,
                Refused::NotJoined | Refused::NotStarted => StatusCode::FORBIDDEN,
                Refused::BadTerms | Refused::Yourself => StatusCode::UNPROCESSABLE_ENTITY,
                Refused::AlreadyChallenged | Refused::TooMany | Refused::Busy | Refused::WrongState => {
                    StatusCode::CONFLICT
                }
            };
            (status, refused.to_string()).into_response()
        }
        None => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// The names of the groups the signed-in player is a member of.
async fn get_group_names(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    match app.store.with(|conn| groups::names(conn, &account.puuid).map(Some)) {
        Some(names) => Json(names).into_response(),
        None => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// Names a group for all its members, when the signed-in player is one of them.
async fn put_group_name(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(group): Json<crit_types::GroupName>,
) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    match app.store.with(|conn| groups::name(conn, &account.puuid, &group, now()).map(Some)) {
        Some(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        Some(Err(refused @ groups::Refused::NotAMember)) => {
            (StatusCode::FORBIDDEN, refused.to_string()).into_response()
        }
        Some(Err(refused @ groups::Refused::NotAGroup)) => {
            (StatusCode::UNPROCESSABLE_ENTITY, refused.to_string()).into_response()
        }
        None => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// The signed-in player's duels. Asking is how the server knows they are there, so the app asks
/// every few seconds while it is open.
async fn get_duels(State(app): State<Arc<App>>, headers: HeaderMap, Query(q): Query<DuelQuery>) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    match app.store.with(|conn| duels::home(conn, &account, q.region.as_str(), now())) {
        Some(home) => Json(home).into_response(),
        None => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn post_duel(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Query(q): Query<DuelQuery>,
    Json(challenge): Json<crit_types::DuelChallenge>,
) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    duel_answer(app.store.with(|conn| {
        duels::seen(conn, &account, q.region.as_str(), now())?;
        duels::challenge(conn, &account.puuid, &challenge, now()).map(Some)
    }))
}

async fn post_duel_answer(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Path((id, answer)): Path<(String, String)>,
) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    let answer = match answer.as_str() {
        "accept" => duels::Answer::Accept,
        "decline" => duels::Answer::Decline,
        "cancel" => duels::Answer::Cancel,
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    duel_answer(app.store.with(|conn| duels::answer(conn, &account.puuid, &id, answer, now()).map(Some)))
}

async fn post_duel_report(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(report): Json<crit_types::DuelReport>,
) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    duel_answer(app.store.with(|conn| duels::report(conn, &account.puuid, &id, &report, now()).map(Some)))
}

async fn post_duel_queue(State(app): State<Arc<App>>, headers: HeaderMap, Query(q): Query<DuelQuery>) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    duel_answer(app.store.with(|conn| {
        duels::seen(conn, &account, q.region.as_str(), now())?;
        duels::queue(conn, &account.puuid, true, now()).map(Some)
    }))
}

async fn delete_duel_queue(State(app): State<Arc<App>>, headers: HeaderMap) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    duel_answer(app.store.with(|conn| duels::queue(conn, &account.puuid, false, now()).map(Some)))
}

/// The duel season of a region and its standings; with a session, the player's place too.
async fn get_duel_season(State(app): State<Arc<App>>, headers: HeaderMap, Query(q): Query<DuelQuery>) -> Response {
    let me = signed_in(&app, &headers).map(|a| a.puuid);
    match app.store.with(|conn| duels::standings(conn, q.region.as_str(), me.as_deref(), now()).map(Some)) {
        Some(standings) => Json(standings).into_response(),
        None => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// Joins the signed-in player to the season of the region they play in.
async fn post_duel_season(State(app): State<Arc<App>>, headers: HeaderMap, Query(q): Query<DuelQuery>) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    duel_answer(app.store.with(|conn| {
        duels::seen(conn, &account, q.region.as_str(), now())?;
        duels::join(conn, &account.puuid, now()).map(Some)
    }))
}

async fn get_duel_player(State(app): State<Arc<App>>, headers: HeaderMap, Path(puuid): Path<String>) -> Response {
    let Some(account) = signed_in(&app, &headers) else { return StatusCode::UNAUTHORIZED.into_response() };
    match app.store.with(|conn| duels::presence(conn, &account.puuid, &puuid, now()).map(Some)) {
        Some(presence) => Json(presence).into_response(),
        None => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// Reads the player's numbers in a game from Riot's record of it, keeps them, and answers with
/// the boards of the role they played. Answers 404 while Riot has not published the game or for
/// a player who was not in it, and 422 for a game that does not go on the boards.
async fn post_board_game(State(app): State<Arc<App>>, Json(claim): Json<GameClaim>) -> Response {
    match boards::read(&app.riot, &claim).await {
        Ok(Some(Ok(entry))) => {
            app.store.add_board_game(&claim.puuid, &entry);
            Json(boards::of(entry.role).map(|spec| app.store.board(spec, None, Some(&claim.puuid))).collect::<Vec<_>>())
                .into_response()
        }
        Ok(Some(Err(rejected))) => (StatusCode::UNPROCESSABLE_ENTITY, rejected.to_string()).into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, "Riot has not published this game for this player yet").into_response(),
        Err(err) => riot_failure(&err, "match lookup failed"),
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

async fn get_match(State(app): State<Arc<App>>, Path((region, match_id)): Path<(Region, String)>) -> Response {
    match profile::match_detail(&app.riot, &app.cache, region, &match_id).await {
        Ok(Some(detail)) => Json(detail).into_response(),
        Ok(None) => (StatusCode::NOT_FOUND, "no such game").into_response(),
        Err(err) => riot_failure(&err, "match lookup failed"),
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let key = std::env::var("RIOT_API_KEY").map_err(|_| "set RIOT_API_KEY to a key from developer.riotgames.com")?;
    let bind: SocketAddr = std::env::var("CRIT_BIND").unwrap_or_else(|_| "127.0.0.1:8787".into()).parse()?;
    let limits = match std::env::var("RIOT_RATE_LIMITS") {
        Ok(spec) => {
            limit::Limiter::parse(&spec).ok_or("RIOT_RATE_LIMITS takes counts per seconds, like 20:1,100:120")?
        }
        Err(_) => limit::Limiter::development(),
    };
    let riot = riot::Riot::new(key, None, Arc::new(limits))?;
    let db = std::env::var("CRIT_DB").unwrap_or_else(|_| "crit.db".into());
    let store = Arc::new(store::Store::open(std::path::Path::new(&db))?);

    // The crawler only runs when told which platform to sample, such as EUW1.
    if let Ok(region) = std::env::var("CRIT_CRAWL_REGION") {
        let region: Region =
            serde_json::from_value(region.into()).map_err(|_| "CRIT_CRAWL_REGION takes a platform, like EUW1")?;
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

    let rso = auth::Rso::from_env()?;
    if rso.is_none() {
        tracing::info!("sign in with Riot is off; set RSO_CLIENT_ID, RSO_CLIENT_SECRET and RSO_REDIRECT_URI");
    }
    let app = Arc::new(App {
        riot,
        rso,
        logins: auth::Logins::default(),
        cache: profile::Cache::default(),
        store,
        timelines: timeline::Cache::default(),
        kits: kits::Kits::new(reqwest::Client::new(), ddragon::BASE_URL.to_owned(), kits::CDRAGON_URL.to_owned()),
    });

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

    use std::collections::HashMap;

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
        send_to(app(server, store, true), request).await
    }

    /// An app on `server` for Riot, and for Riot Sign On when `rso`.
    fn app(server: &MockServer, store: Arc<store::Store>, rso_on: bool) -> Arc<App> {
        let callback = "https://crit.test/v1/auth/callback".to_owned();
        let rso = auth::Rso::new("crit".into(), "secret".into(), callback, server.uri(), server.uri()).unwrap();
        Arc::new(App {
            riot: profile::tests::riot(server),
            rso: rso_on.then_some(rso),
            logins: auth::Logins::default(),
            cache: profile::Cache::default(),
            store,
            timelines: timeline::Cache::default(),
            kits: kits::Kits::new(reqwest::Client::new(), server.uri(), server.uri()),
        })
    }

    async fn send_to(app: Arc<App>, request: Request<Body>) -> (StatusCode, Option<String>, String) {
        let response = router(app).oneshot(request).await.unwrap();
        let status = response.status();
        let retry = response.headers().get(header::RETRY_AFTER).map(|v| v.to_str().unwrap().to_owned());
        let body = axum::body::to_bytes(response.into_body(), 1 << 20).await.unwrap();
        (status, retry, String::from_utf8(body.to_vec()).unwrap())
    }

    #[tokio::test]
    async fn signs_in_with_riot_names_the_player_on_the_boards_and_signs_out() {
        use wiremock::matchers::{body_string_contains, header as has_header, method, path};
        let riot = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/token"))
            .and(has_header("authorization", "Basic Y3JpdDpzZWNyZXQ="))
            .and(body_string_contains("code=good"))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(serde_json::json!({ "access_token": "riot-access" })),
            )
            .mount(&riot)
            .await;
        Mock::given(path("/token")).respond_with(ResponseTemplate::new(400)).mount(&riot).await;
        Mock::given(path("/riot/account/v1/accounts/me"))
            .and(has_header("authorization", "Bearer riot-access"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(serde_json::json!({ "puuid": "jungler", "gameName": "Caps", "tagLine": "EUW" })),
            )
            .mount(&riot)
            .await;
        let store = Arc::new(store::Store::in_memory());
        let spec = boards::BOARDS.iter().find(|b| b.id == "jungle-cs-10").unwrap();
        let entry = boards::Entry {
            match_id: "1".into(),
            champion: ChampionId(64),
            role: Role::Jungle,
            values: vec![(spec, 71.0)],
            badges: vec![],
        };
        store.add_board_game("jungler", &entry);
        let app = app(&riot, Arc::clone(&store), true);
        let get = |uri: &str| Request::get(uri).body(Body::empty()).unwrap();
        let post = |uri: &str, body: serde_json::Value| {
            Request::post(uri)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_string()))
                .unwrap()
        };

        let (status, _, body) = send_to(Arc::clone(&app), post(routes::SIGN_IN, serde_json::json!({}))).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let start: crit_types::SignInStart = serde_json::from_str(&body).unwrap();
        let url = reqwest::Url::parse(&start.url).unwrap();
        let query: HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(url.path(), "/authorize");
        assert_eq!(query["client_id"], "crit");
        assert_eq!(query["redirect_uri"], "https://crit.test/v1/auth/callback");
        assert_eq!(query["scope"], "openid");
        let state = &query["state"];
        let finish = || post(routes::SIGN_IN_FINISH, serde_json::json!({ "handle": start.handle }));
        assert_eq!(send_to(Arc::clone(&app), finish()).await.0, StatusCode::ACCEPTED);

        let callback = |q: &str| get(&format!("{}?{q}", routes::SIGN_IN_CALLBACK));
        let (status, _, page) = send_to(Arc::clone(&app), callback("state=forged&code=good")).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert!(page.contains("expired"));
        let (status, _, page) =
            send_to(Arc::clone(&app), callback(&format!("state={state}&error=access_denied"))).await;
        assert!(status == StatusCode::BAD_REQUEST && page.contains("did not sign in"));
        let (status, _, page) = send_to(Arc::clone(&app), callback(&format!("state={state}&code=bad"))).await;
        assert!(status == StatusCode::BAD_GATEWAY && page.contains("could not sign you in"));
        let (status, _, page) = send_to(Arc::clone(&app), callback(&format!("state={state}&code=good"))).await;
        assert_eq!(status, StatusCode::OK);
        assert!(page.contains("Signed in as Caps#EUW"));

        let (status, _, body) = send_to(Arc::clone(&app), finish()).await;
        assert_eq!(status, StatusCode::OK);
        let session: crit_types::Session = serde_json::from_str(&body).unwrap();
        assert_eq!(session.account.puuid, "jungler");
        assert_eq!(send_to(Arc::clone(&app), finish()).await.0, StatusCode::NOT_FOUND, "handed over once");

        let bearer = |request: Request<Body>| {
            let (mut parts, body) = request.into_parts();
            parts.headers.insert(header::AUTHORIZATION, format!("Bearer {}", session.token).parse().unwrap());
            Request::from_parts(parts, body)
        };
        let (status, _, body) = send_to(Arc::clone(&app), bearer(get(routes::SESSION))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(serde_json::from_str::<crit_types::Account>(&body).unwrap(), session.account);
        let (_, _, body) = send_to(Arc::clone(&app), bearer(get("/v1/boards/JUNGLE"))).await;
        let boards: Vec<crit_types::Board> = serde_json::from_str(&body).unwrap();
        let cs = boards.iter().find(|b| b.id == "jungle-cs-10").unwrap();
        assert_eq!(cs.yours.as_ref().and_then(|r| r.name.clone()), Some(session.account.riot_id.clone()));

        let delete = Request::delete(routes::SESSION).body(Body::empty()).unwrap();
        assert_eq!(send_to(Arc::clone(&app), bearer(delete)).await.0, StatusCode::NO_CONTENT);
        assert_eq!(send_to(Arc::clone(&app), bearer(get(routes::SESSION))).await.0, StatusCode::UNAUTHORIZED);
        let unsigned = Request::delete(routes::SESSION).body(Body::empty()).unwrap();
        assert_eq!(send_to(Arc::clone(&app), unsigned).await.0, StatusCode::NO_CONTENT);
        let (_, _, body) = send_to(app, get("/v1/boards/JUNGLE")).await;
        let boards: Vec<crit_types::Board> = serde_json::from_str(&body).unwrap();
        assert_eq!(boards.iter().find(|b| b.id == "jungle-cs-10").unwrap().top[0].name, None, "signed out");
    }

    #[tokio::test]
    async fn a_groups_name_is_its_members_alone_over_http() {
        let server = MockServer::start().await;
        let store = Arc::new(store::Store::in_memory());
        for name in ["Ana", "Ben", "Dee"] {
            let account = crit_types::Account {
                puuid: name.to_lowercase(),
                riot_id: RiotId { game_name: name.into(), tag_line: "EUW".into() },
            };
            store.add_session(&auth::hash(name), &account, 0);
        }
        let ask = |method: &str, who: Option<&str>, body: Option<serde_json::Value>| {
            let mut request = Request::builder().method(method).uri(routes::GROUP_NAMES);
            if let Some(who) = who {
                request = request.header(header::AUTHORIZATION, format!("Bearer {who}"));
            }
            let request = match body {
                Some(json) => {
                    request.header(header::CONTENT_TYPE, "application/json").body(Body::from(json.to_string()))
                }
                None => request.body(Body::empty()),
            };
            send(&server, Arc::clone(&store), request.unwrap())
        };
        let thursdays = serde_json::json!({ "members": ["ben", "ana"], "name": "Thursdays" });

        assert_eq!(ask("GET", None, None).await.0, StatusCode::UNAUTHORIZED);
        assert_eq!(ask("PUT", None, Some(thursdays.clone())).await.0, StatusCode::UNAUTHORIZED);
        assert_eq!(ask("PUT", Some("Dee"), Some(thursdays.clone())).await.0, StatusCode::FORBIDDEN);
        assert_eq!(ask("PUT", Some("Ana"), Some(thursdays)).await.0, StatusCode::NO_CONTENT);

        let (status, _, body) = ask("GET", Some("Ben"), None).await;
        assert_eq!(status, StatusCode::OK);
        let names: Vec<crit_types::GroupName> = serde_json::from_str(&body).unwrap();
        assert_eq!(
            names,
            [crit_types::GroupName { members: vec!["ana".into(), "ben".into()], name: "Thursdays".into() }]
        );
        assert_eq!(ask("GET", Some("Dee"), None).await.2, "[]");

        let alone = serde_json::json!({ "members": ["ana"], "name": "Solo" });
        assert_eq!(ask("PUT", Some("Ana"), Some(alone)).await.0, StatusCode::UNPROCESSABLE_ENTITY);
    }

    #[tokio::test]
    async fn two_signed_in_players_duel_over_http() {
        let server = MockServer::start().await;
        let store = Arc::new(store::Store::in_memory());
        for name in ["Ana", "Ben"] {
            let account = crit_types::Account {
                puuid: name.to_lowercase(),
                riot_id: RiotId { game_name: name.into(), tag_line: "EUW".into() },
            };
            store.add_session(&auth::hash(name), &account, 0);
        }
        let ask = |method: &str, uri: &str, who: &str, body: Option<serde_json::Value>| {
            let request =
                Request::builder().method(method).uri(uri).header(header::AUTHORIZATION, format!("Bearer {who}"));
            let request = match body {
                Some(json) => {
                    request.header(header::CONTENT_TYPE, "application/json").body(Body::from(json.to_string()))
                }
                None => request.body(Body::empty()),
            };
            send(&server, Arc::clone(&store), request.unwrap())
        };
        let json = |text: &str| serde_json::from_str::<serde_json::Value>(text).unwrap();

        let (status, ..) =
            send(&server, Arc::clone(&store), Request::get("/v1/duels?region=EUW1").body(Body::empty()).unwrap()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let challenge = serde_json::json!({ "opponent": "ben", "terms": { "rule": "FIRST_BLOOD", "champions": { "kind": "free" } } });
        let (status, _, body) = ask("POST", "/v1/duels?region=EUW1", "Ana", Some(challenge.clone())).await;
        assert_eq!((status, body.as_str()), (StatusCode::NOT_FOUND, "this player is not on Crit"));

        let (status, _, body) = ask("GET", "/v1/duels?region=EUW1", "Ben", None).await;
        assert_eq!((status, &json(&body)["standing"]), (StatusCode::OK, &serde_json::Value::Null));
        assert_eq!(json(&body)["season"]["joined"], false);
        let (_, _, body) = ask("GET", "/v1/duels/players/ben", "Ana", None).await;
        assert_eq!(
            json(&body),
            serde_json::json!({ "on_crit": true, "online": true, "record": { "wins": 0, "losses": 0 } })
        );

        let (status, _, body) = ask("POST", "/v1/duels?region=EUW1", "Ana", Some(challenge.clone())).await;
        assert_eq!(status, StatusCode::OK);
        let id = json(&body)["id"].as_str().unwrap().to_owned();
        let (status, _, body) = ask("POST", "/v1/duels?region=EUW1", "Ana", Some(challenge)).await;
        assert_eq!((status, body.as_str()), (StatusCode::CONFLICT, "there is already a duel between you two"));
        let (_, _, body) = ask("GET", "/v1/duels?region=EUW1", "Ben", None).await;
        assert_eq!(json(&body)["incoming"][0]["challenger"]["name"], "Ana");

        let (status, ..) = ask("POST", &format!("/v1/duels/{id}/shrug"), "Ben", None).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        let (status, _, body) = ask("POST", &format!("/v1/duels/{id}/accept"), "Ben", None).await;
        assert_eq!((status, &json(&body)["state"]), (StatusCode::OK, &serde_json::json!("accepted")));
        for who in ["Ana", "Ben"] {
            let report = serde_json::json!({ "game_id": 9, "winner": "ben" });
            let (status, ..) = ask("POST", &format!("/v1/duels/{id}/report"), who, Some(report)).await;
            assert_eq!(status, StatusCode::OK);
        }
        let (_, _, body) = ask("GET", "/v1/duels?region=EUW1", "Ben", None).await;
        assert_eq!(json(&body)["record"], serde_json::json!({ "wins": 1, "losses": 0 }));

        // The queue is the season's: it takes joining, and enough players for the season to be on.
        let (status, _, body) = ask("POST", "/v1/duels/queue?region=EUW1", "Ana", None).await;
        assert_eq!((status, body.as_str()), (StatusCode::FORBIDDEN, "join the season first"));
        let (status, ..) = send(
            &server,
            Arc::clone(&store),
            Request::post("/v1/duels/season?region=EUW1").body(Body::empty()).unwrap(),
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let (status, _, body) = ask("POST", "/v1/duels/season?region=EUW1", "Ana", None).await;
        assert_eq!(
            (status, &json(&body)["joined"], &json(&body)["players"]),
            (StatusCode::OK, &true.into(), &1.into())
        );
        let (status, _, body) = ask("POST", "/v1/duels/queue?region=EUW1", "Ana", None).await;
        assert_eq!((status, body.as_str()), (StatusCode::FORBIDDEN, "the season has not started"));
        let (status, ..) = ask("DELETE", "/v1/duels/queue", "Ana", None).await;
        assert_eq!(status, StatusCode::OK);
        let (status, _, body) = call_with(&server, Arc::clone(&store), "/v1/duels/season?region=EUW1").await;
        assert_eq!(
            (status, &json(&body)["top"], &json(&body)["me"]),
            (StatusCode::OK, &serde_json::json!([]), &serde_json::Value::Null)
        );
        assert_eq!(json(&body)["season"]["needed"], 20);
    }

    #[tokio::test]
    async fn says_when_sign_in_is_not_set_up() {
        let riot = MockServer::start().await;
        let app = app(&riot, Arc::new(store::Store::in_memory()), false);
        let start = Request::post(routes::SIGN_IN).body(Body::empty()).unwrap();
        assert_eq!(send_to(Arc::clone(&app), start).await.0, StatusCode::SERVICE_UNAVAILABLE);
        let callback =
            Request::get(format!("{}?state=s&code=c", routes::SIGN_IN_CALLBACK)).body(Body::empty()).unwrap();
        assert_eq!(send_to(app, callback).await.0, StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn serves_profiles_by_region_and_riot_id() {
        let riot = profile::tests::fake_riot().await;

        let (status, _, body) = call(&riot, "/v1/profiles/EUW1/Caps/EUW").await;

        assert_eq!(status, StatusCode::OK);
        let profile: crit_types::Profile = serde_json::from_str(&body).unwrap();
        assert_eq!(profile.riot_id.game_name, "Caps");
        assert_eq!(profile.matches.len(), 2);
    }

    #[tokio::test]
    async fn serves_both_teams_of_a_game_but_not_custom_ones() {
        let riot = profile::tests::fake_riot().await;

        let (status, _, body) = call(&riot, "/v1/matches/EUW1/EUW1_7300000003").await;

        assert_eq!(status, StatusCode::OK);
        let detail: crit_types::MatchDetail = serde_json::from_str(&body).unwrap();
        assert_eq!(detail.teams.map(|t| t.players.len()), [1, 1]);
        assert_eq!(call(&riot, "/v1/matches/EUW1/EUW1_7300000001").await.0, StatusCode::NOT_FOUND);
        assert_eq!(call(&riot, "/v1/matches/MOON/EUW1_7300000003").await.0, StatusCode::BAD_REQUEST);

        let busy = MockServer::start().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "60"))
            .mount(&busy)
            .await;
        assert_eq!(call(&busy, "/v1/matches/EUW1/EUW1_7300000003").await.0, StatusCode::SERVICE_UNAVAILABLE);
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
        let timeline: crit_types::PlayerTimeline = serde_json::from_str(&body).unwrap();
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
    async fn puts_a_ranked_game_on_its_roles_boards_from_riots_record() {
        let riot = MockServer::start().await;
        let player = |puuid: &str, position: &str, challenges: serde_json::Value| {
            let id = if puuid == "jungler" { 2 } else { 5 };
            serde_json::json!({ "participantId": id, "puuid": puuid, "championId": 64, "teamPosition": position,
                                "challenges": challenges, "win": true, "pentaKills": 1 })
        };
        let game = |queue: u32| {
            serde_json::json!({ "info": { "queueId": queue, "participants": [
                player("jungler", "JUNGLE", serde_json::json!({ "jungleCsBefore10Minutes": 71.0, "killParticipation": 0.62 })),
                player("support", "UTILITY", serde_json::json!({ "visionScorePerMinute": 2.4 })),
            ] } })
        };
        let level_4 = serde_json::json!({ "info": { "frames": [
            { "timestamp": 180_000, "events": [{ "type": "LEVEL_UP", "timestamp": 187_190, "participantId": 2, "level": 4 }] },
            { "timestamp": 240_000, "participantFrames": { "2": { "minionsKilled": 0 } } },
        ] } });
        Mock::given(wiremock::matchers::path("/europe/lol/match/v5/matches/EUW1_1/timeline"))
            .respond_with(ResponseTemplate::new(200).set_body_json(level_4))
            .mount(&riot)
            .await;
        for (id, queue) in [("EUW1_1", 420), ("EUW1_2", 450)] {
            Mock::given(wiremock::matchers::path(format!("/europe/lol/match/v5/matches/{id}")))
                .respond_with(ResponseTemplate::new(200).set_body_json(game(queue)))
                .mount(&riot)
                .await;
        }
        Mock::given(any()).respond_with(ResponseTemplate::new(404)).mount(&riot).await;
        let store = Arc::new(store::Store::in_memory());
        let claim = |game_id: u64, puuid: &str| {
            let body = serde_json::json!({ "region": "EUW1", "game_id": game_id, "puuid": puuid });
            Request::post(routes::BOARDS)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_string()))
                .unwrap()
        };

        let (status, _, body) = send(&riot, store.clone(), claim(1, "jungler")).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let boards: Vec<crit_types::Board> = serde_json::from_str(&body).unwrap();
        assert!(boards.iter().all(|b| b.role == Role::Jungle));
        let cs = boards.iter().find(|b| b.id == "jungle-cs-10").unwrap();
        assert_eq!(cs.yours.as_ref().map(|r| (r.rank, r.value)), Some((1, 71.0)));
        let level_4 = boards.iter().find(|b| b.id == "jungle-level-4").unwrap();
        assert_eq!(level_4.yours.as_ref().map(|r| r.value), Some(187.19), "read from the timeline");
        let steals = boards.iter().find(|b| b.id == "jungle-steals").unwrap();
        assert_eq!((steals.players, steals.yours.is_none()), (0, true), "a number Riot did not record");

        let (status, _, body) = send(&riot, store.clone(), claim(2, "jungler")).await;
        assert_eq!((status, body.as_str()), (StatusCode::UNPROCESSABLE_ENTITY, "only ranked games go on the boards"));
        assert_eq!(send(&riot, store.clone(), claim(1, "stranger")).await.0, StatusCode::NOT_FOUND);
        assert_eq!(send(&riot, store.clone(), claim(3, "jungler")).await.0, StatusCode::NOT_FOUND);

        let (status, _, body) = call_with(&riot, Arc::clone(&store), "/v1/boards/JUNGLE?puuid=jungler").await;
        assert_eq!(status, StatusCode::OK);
        let boards: Vec<crit_types::Board> = serde_json::from_str(&body).unwrap();
        assert_eq!(boards.iter().find(|b| b.id == "jungle-kp").unwrap().top[0].value, 0.62);
        let (_, _, body) = call_with(&riot, Arc::clone(&store), "/v1/badges?puuid=jungler").await;
        let badges: Vec<crit_types::BadgeBoard> = serde_json::from_str(&body).unwrap();
        let penta = badges.iter().find(|b| b.badge.id == "penta").unwrap();
        assert_eq!(penta.yours.as_ref().map(|r| (r.rank, r.games)), Some((1, 1)));
        assert_eq!(badges.len(), badges::RULES.len());
        let (_, _, body) = call_with(&riot, Arc::clone(&store), "/v1/boards/JUNGLE?champion=103").await;
        let boards: Vec<crit_types::Board> = serde_json::from_str(&body).unwrap();
        assert!(boards.iter().all(|b| b.players == 0), "nobody played Ahri");
        let (_, _, body) = call_with(&riot, Arc::clone(&store), "/v1/boards/UTILITY").await;
        let boards: Vec<crit_types::Board> = serde_json::from_str(&body).unwrap();
        assert!(boards.iter().all(|b| b.players == 0), "the support's game was never sent");
        assert_eq!(call_with(&riot, store, "/v1/boards/MID").await.0, StatusCode::BAD_REQUEST);

        let busy = MockServer::start().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "30"))
            .mount(&busy)
            .await;
        let (status, retry, _) = send(&busy, Arc::new(store::Store::in_memory()), claim(1, "jungler")).await;
        assert_eq!((status, retry.as_deref()), (StatusCode::SERVICE_UNAVAILABLE, Some("30")));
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
        let snapshot: crit_types::StatsSnapshot = serde_json::from_str(&body).unwrap();
        assert_eq!((snapshot.total_matches, snapshot.rank), (2, RankFilter::Gold));

        let (_, _, body) = call_with(&riot, Arc::clone(&store), "/v1/stats?patch=16.23").await;
        let snapshot: crit_types::StatsSnapshot = serde_json::from_str(&body).unwrap();
        assert_eq!(snapshot.total_matches, 3, "no rank means every rank");

        let (_, _, body) = call_with(&riot, Arc::clone(&store), "/v1/badges/rarity?patch=16.23").await;
        let rarity: Vec<crit_types::BadgeRarity> = serde_json::from_str(&body).unwrap();
        assert_eq!((rarity[0].badge.id.as_str(), rarity[0].games, rarity[0].of), ("penta", 1, 30));

        let (status, _, body) =
            call_with(&riot, Arc::clone(&store), "/v1/builds/103/MIDDLE?patch=16.23&rank=ALL").await;
        assert_eq!(status, StatusCode::OK);
        let build: crit_types::ChampionBuild = serde_json::from_str(&body).unwrap();
        assert_eq!((build.champion, build.main.games), (ChampionId(103), 2));

        let (status, _, body) =
            call_with(&riot, Arc::clone(&store), "/v1/matchups/103/MIDDLE?patch=16.23&rank=ALL").await;
        assert_eq!(status, StatusCode::OK);
        let matchups: crit_types::Matchups = serde_json::from_str(&body).unwrap();
        assert_eq!(matchups.opponents.len(), 1);

        let (status, _, body) =
            call_with(&riot, Arc::clone(&store), "/v1/benchmarks/103/MIDDLE?patch=16.23&rank=ALL").await;
        assert_eq!(status, StatusCode::OK);
        let benchmark: crit_types::Benchmark = serde_json::from_str(&body).unwrap();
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

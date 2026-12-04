//! The Rift server: holds the Riot API key and serves what the desktop app needs from the Riot
//! Web API. Stats and builds come later, from the crawler.

mod profile;
mod riot;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{Path, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use rift_types::{Region, RiotId, routes};

#[derive(Debug)]
struct App {
    riot: riot::Riot,
    cache: profile::Cache,
}

fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route(&format!("{}/{{region}}/{{name}}/{{tag}}", routes::PROFILES), get(get_profile))
        .with_state(app)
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
        Err(riot::Error::RateLimited(seconds)) => {
            let mut response = (StatusCode::SERVICE_UNAVAILABLE, "busy; try again shortly").into_response();
            response.headers_mut().insert(header::RETRY_AFTER, HeaderValue::from(seconds));
            response
        }
        Err(err) => {
            tracing::error!(%err, "profile lookup failed");
            (StatusCode::BAD_GATEWAY, "Riot's API failed").into_response()
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let key = std::env::var("RIOT_API_KEY").map_err(|_| "set RIOT_API_KEY to a key from developer.riotgames.com")?;
    let bind: SocketAddr = std::env::var("RIFT_BIND").unwrap_or_else(|_| "127.0.0.1:8787".into()).parse()?;
    let app = Arc::new(App { riot: riot::Riot::new(key, None)?, cache: profile::Cache::default() });

    let listener = tokio::net::TcpListener::bind(bind).await?;
    tracing::info!(%bind, "listening");
    axum::serve(listener, router(app))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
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
        let app = Arc::new(App { riot: profile::tests::riot(server), cache: profile::Cache::default() });
        let response = router(app).oneshot(Request::get(uri).body(Body::empty()).unwrap()).await.unwrap();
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
}

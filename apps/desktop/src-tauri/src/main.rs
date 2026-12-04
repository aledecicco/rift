// No console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod builds;
mod client;
mod ddragon;
mod stats;
mod updater;

use std::collections::HashMap;
use std::time::Duration;

use builds::BuildView;
use ddragon::{Catalog, ChampionDetail, GameData};
use lcu::champ_select::ChampSelect;
use rift_types::{ChampionId, RankFilter, Role, StatsSnapshot};
use serde::Serialize;
use stats::StatsSource;
use tauri::{Emitter, Manager};
use tokio::sync::{Mutex, OnceCell};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("network: {0}")]
    Http(#[from] reqwest::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("unexpected data: {0}")]
    Malformed(&'static str),
    #[error("update: {0}")]
    Updater(#[from] tauri_plugin_updater::Error),
    #[error("no update to install; check for one first")]
    NoPendingUpdate,
}

impl Serialize for Error {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

#[derive(Debug)]
struct AppState {
    http: reqwest::Client,
    ddragon_url: String,
    catalog: OnceCell<Catalog>,
    game_data: OnceCell<GameData>,
    champions: Mutex<HashMap<String, ChampionDetail>>,
    stats: StatsSource,
}

#[derive(Debug, Serialize)]
struct StatsResponse {
    mocked: bool,
    snapshot: StatsSnapshot,
}

impl AppState {
    fn new(http: reqwest::Client, ddragon_url: String, stats: StatsSource) -> Self {
        Self {
            http,
            ddragon_url,
            catalog: OnceCell::new(),
            game_data: OnceCell::new(),
            champions: Mutex::default(),
            stats,
        }
    }

    async fn catalog(&self) -> Result<&Catalog, Error> {
        self.catalog.get_or_try_init(|| ddragon::fetch_catalog(&self.http, &self.ddragon_url)).await
    }

    async fn game_data(&self) -> Result<&GameData, Error> {
        let version = &self.catalog().await?.version;
        self.game_data.get_or_try_init(|| ddragon::fetch_game_data(&self.http, &self.ddragon_url, version)).await
    }

    async fn build(&self, slug: &str, role: Role, rank: RankFilter) -> Result<BuildView, Error> {
        let champion = self.champion(slug).await?;
        let patch = &self.catalog().await?.patch;
        let data = self.game_data().await?;
        let build = self.stats.build(&self.http, &champion, role, patch, rank, data).await?;
        builds::resolve(&build, data)
    }

    async fn champion(&self, slug: &str) -> Result<ChampionDetail, Error> {
        if let Some(detail) = self.champions.lock().await.get(slug) {
            return Ok(detail.clone());
        }
        let catalog = self.catalog().await?;
        if !catalog.champions.iter().any(|c| c.slug == slug) {
            return Err(Error::Malformed("no such champion"));
        }
        let detail = ddragon::fetch_champion(&self.http, &self.ddragon_url, &catalog.version, slug).await?;
        self.champions.lock().await.insert(slug.to_owned(), detail.clone());
        Ok(detail)
    }

    async fn stats(&self, rank: RankFilter) -> Result<StatsResponse, Error> {
        let catalog = self.catalog().await?;
        let ids: Vec<ChampionId> = catalog.champions.iter().map(|c| c.id).collect();
        let snapshot = self.stats.snapshot(&self.http, &catalog.patch, rank, &ids).await?;
        Ok(StatsResponse { mocked: self.stats.is_mock(), snapshot })
    }
}

#[tauri::command]
async fn catalog(state: tauri::State<'_, AppState>) -> Result<Catalog, Error> {
    state.catalog().await.cloned()
}

#[tauri::command]
async fn champion(state: tauri::State<'_, AppState>, slug: String) -> Result<ChampionDetail, Error> {
    state.champion(&slug).await
}

#[tauri::command]
async fn stats(state: tauri::State<'_, AppState>, rank: RankFilter) -> Result<StatsResponse, Error> {
    state.stats(rank).await
}

#[tauri::command]
async fn build(
    state: tauri::State<'_, AppState>,
    slug: String,
    role: Role,
    rank: RankFilter,
) -> Result<BuildView, Error> {
    state.build(&slug, role, rank).await
}

/// The champion select the client is in, if any. The watcher keeps it current and emits
/// `champ-select` on each change; the UI reads it once on start.
#[derive(Debug, Default)]
struct LiveClient(std::sync::Mutex<Option<ChampSelect>>);

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn champ_select(live: tauri::State<'_, LiveClient>) -> Option<ChampSelect> {
    live.0.lock().ok().and_then(|current| current.clone())
}

#[tauri::command]
async fn check_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, updater::PendingUpdate>,
) -> Result<Option<String>, Error> {
    updater::check(&app, &pending).await
}

#[tauri::command]
async fn install_update(pending: tauri::State<'_, updater::PendingUpdate>) -> Result<(), Error> {
    updater::install(&pending).await
}

/// The arguments wry passes to `WebView2` when a window sets none.
const WRY_DEFAULT_BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// `WebView2` lets `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` add browser arguments, but the arguments
/// wry always passes replace it. msedgedriver opens its `DevTools` port through that variable, so
/// without this `WebDriver` cannot attach. Keeps wry's defaults and appends the variable's value.
fn browser_args(from_env: Option<&str>) -> Option<String> {
    from_env.map(str::trim).filter(|args| !args.is_empty()).map(|args| format!("{WRY_DEFAULT_BROWSER_ARGS} {args}"))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let http = reqwest::Client::builder().user_agent(concat!("Rift/", env!("CARGO_PKG_VERSION"))).build()?;
    let state = AppState::new(http, ddragon::BASE_URL.to_owned(), StatsSource::from_env());

    let mut context = tauri::generate_context!();
    if let Some(args) = browser_args(std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok().as_deref()) {
        for window in &mut context.config_mut().app.windows {
            window.additional_browser_args = Some(args.clone());
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .manage(updater::PendingUpdate::default())
        .manage(LiveClient::default())
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(client::watch(
                lcu::client::lockfile_path(),
                Duration::from_secs(2),
                move |select| {
                    if let Ok(mut current) = handle.state::<LiveClient>().0.lock() {
                        current.clone_from(&select);
                    }
                    // Only fails once the app is closing.
                    let _ = handle.emit("champ-select", select);
                },
            ));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            catalog,
            champion,
            stats,
            build,
            champ_select,
            check_update,
            install_update
        ])
        .run(context)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn catalog_is_fetched_once() {
        let server = ddragon::tests::fake_ddragon().await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        state.catalog().await.unwrap();
        state.stats(RankFilter::All).await.unwrap();

        let catalog_hits = server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .filter(|r| r.url.path().ends_with("champion.json"))
            .count();
        assert_eq!(catalog_hits, 1);
    }

    #[tokio::test]
    async fn mock_stats_cover_every_catalog_champion() {
        let server = ddragon::tests::fake_ddragon().await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        let response = state.stats(RankFilter::Gold).await.unwrap();

        assert!(response.mocked);
        assert_eq!(response.snapshot.patch.as_str(), "16.23");
        let mut champions: Vec<_> = response.snapshot.rows.iter().map(|r| r.champion).collect();
        champions.sort();
        champions.dedup();
        assert_eq!(champions, vec![ChampionId(62), ChampionId(103)]);
    }

    #[tokio::test]
    async fn champion_details_are_fetched_once_and_only_for_known_champions() {
        let server = ddragon::tests::fake_ddragon().await;
        wiremock::Mock::given(wiremock::matchers::path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .expect(1)
            .mount(&server)
            .await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        assert_eq!(state.champion("Ahri").await.unwrap().name, "Ahri");
        assert_eq!(state.champion("Ahri").await.unwrap().name, "Ahri");
        assert!(matches!(state.champion("../../etc").await, Err(Error::Malformed("no such champion"))));
    }

    #[tokio::test]
    async fn builds_resolve_and_static_data_is_fetched_once() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        wiremock::Mock::given(wiremock::matchers::path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .mount(&server)
            .await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        let mid = state.build("Ahri", Role::Middle, RankFilter::All).await.unwrap();
        let top = state.build("Ahri", Role::Top, RankFilter::All).await.unwrap();

        assert_eq!((mid.role, top.role), (Role::Middle, Role::Top));
        assert_eq!(mid.starting_items[0].name, "Doran's Ring", "Ahri's first tag is Mage");
        let item_hits =
            server.received_requests().await.unwrap().iter().filter(|r| r.url.path().ends_with("item.json")).count();
        assert_eq!(item_hits, 1);
        assert!(state.build("Nobody", Role::Top, RankFilter::All).await.is_err());
    }

    #[test]
    fn webview2_arguments_from_the_environment_keep_wry_defaults() {
        assert_eq!(browser_args(None), None);
        assert_eq!(browser_args(Some("  ")), None);
        assert_eq!(
            browser_args(Some("--remote-debugging-port=0")).as_deref(),
            Some("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=0")
        );
    }

    #[test]
    fn errors_reach_the_ui_as_messages() {
        let json = serde_json::to_string(&Error::Malformed("versions.json is empty")).unwrap();
        assert_eq!(json, "\"unexpected data: versions.json is empty\"");
    }
}

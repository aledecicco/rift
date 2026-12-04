// No console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ddragon;
mod stats;
mod updater;

use ddragon::Catalog;
use rift_types::{ChampionId, RankFilter, StatsSnapshot};
use serde::Serialize;
use stats::StatsSource;
use tokio::sync::OnceCell;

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
    stats: StatsSource,
}

#[derive(Debug, Serialize)]
struct StatsResponse {
    mocked: bool,
    snapshot: StatsSnapshot,
}

impl AppState {
    fn new(http: reqwest::Client, ddragon_url: String, stats: StatsSource) -> Self {
        Self { http, ddragon_url, catalog: OnceCell::new(), stats }
    }

    async fn catalog(&self) -> Result<&Catalog, Error> {
        self.catalog.get_or_try_init(|| ddragon::fetch_catalog(&self.http, &self.ddragon_url)).await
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
async fn stats(state: tauri::State<'_, AppState>, rank: RankFilter) -> Result<StatsResponse, Error> {
    state.stats(rank).await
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

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let http = reqwest::Client::builder().user_agent(concat!("Rift/", env!("CARGO_PKG_VERSION"))).build()?;
    let state = AppState::new(http, ddragon::BASE_URL.to_owned(), StatsSource::from_env());

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .manage(updater::PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![catalog, stats, check_update, install_update])
        .run(tauri::generate_context!())?;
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

    #[test]
    fn errors_reach_the_ui_as_messages() {
        let json = serde_json::to_string(&Error::Malformed("versions.json is empty")).unwrap();
        assert_eq!(json, "\"unexpected data: versions.json is empty\"");
    }
}

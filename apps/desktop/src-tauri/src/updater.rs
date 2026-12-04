//! In-app updates from GitHub Releases, verified against the updater public key in `tauri.conf.json`.

use tauri::{AppHandle, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

use crate::Error;

/// The update found by the last check, kept so installing does not fetch the manifest again.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

/// Returns the newer version, if the release manifest has one.
pub async fn check<R: Runtime>(app: &AppHandle<R>, pending: &PendingUpdate) -> Result<Option<String>, Error> {
    let update = app.updater()?.check().await?;
    let version = update.as_ref().map(|u| u.version.clone());
    *pending.0.lock().await = update;
    Ok(version)
}

/// Downloads and installs the update from the last check. On Windows the installer exits the app.
pub async fn install(pending: &PendingUpdate) -> Result<(), Error> {
    let update = pending.0.lock().await.take().ok_or(Error::NoPendingUpdate)?;
    update.download_and_install(|_, _| {}, || {}).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tauri::test::{mock_builder, mock_context, noop_assets};
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    /// A public key generated only for these tests. No release is signed with it.
    const TEST_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDhFMUNFMDkzOENBMkVCRjkKUldUNTY2S01rK0FjanFxN2UvaldIWitFVnJtNkJRYi9TWFUzT3RuSFJCdzMxZEhPeVZCekZ0QUkK";

    async fn app_with_manifest(manifest: serde_json::Value) -> (tauri::App<tauri::test::MockRuntime>, MockServer) {
        let server = MockServer::start().await;
        Mock::given(path("/latest.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(manifest))
            .mount(&server)
            .await;

        let mut context = mock_context(noop_assets());
        context.config_mut().plugins.0.insert(
            "updater".into(),
            json!({ "pubkey": TEST_PUBKEY, "endpoints": [format!("{}/latest.json", server.uri())] }),
        );
        let app = mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(context).unwrap();
        (app, server)
    }

    fn manifest(version: &str) -> serde_json::Value {
        let platform = json!({ "signature": "unused", "url": "https://example.invalid/rift-setup.exe" });
        json!({
            "version": version,
            "platforms": { "windows-x86_64": platform, "linux-x86_64": platform }
        })
    }

    #[tokio::test]
    async fn reports_a_newer_release_and_keeps_it_for_install() {
        let (app, _server) = app_with_manifest(manifest("99.0.0")).await;
        let pending = PendingUpdate::default();

        assert_eq!(check(app.handle(), &pending).await.unwrap(), Some("99.0.0".into()));
        assert!(pending.0.lock().await.is_some());
    }

    #[tokio::test]
    async fn reports_nothing_when_already_current() {
        let (app, _server) = app_with_manifest(manifest("0.0.0")).await;
        let pending = PendingUpdate::default();

        assert_eq!(check(app.handle(), &pending).await.unwrap(), None);
        assert!(pending.0.lock().await.is_none());
    }

    #[tokio::test]
    async fn install_without_a_check_is_an_error() {
        let err = install(&PendingUpdate::default()).await.unwrap_err();
        assert!(matches!(err, Error::NoPendingUpdate));
    }

    #[tokio::test]
    async fn install_rejects_an_update_with_a_bad_signature() {
        let (app, server) = app_with_manifest(manifest("99.0.0")).await;
        Mock::given(path("/rift-setup.exe"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(b"not an installer".to_vec()))
            .mount(&server)
            .await;
        let signed_elsewhere = json!({ "signature": "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZQpSVVF4eHh4", "url": format!("{}/rift-setup.exe", server.uri()) });
        Mock::given(path("/latest.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "version": "99.0.0",
                "platforms": { "windows-x86_64": signed_elsewhere, "linux-x86_64": signed_elsewhere }
            })))
            .with_priority(1)
            .mount(&server)
            .await;
        let pending = PendingUpdate::default();
        check(app.handle(), &pending).await.unwrap();

        assert!(install(&pending).await.is_err());
    }
}

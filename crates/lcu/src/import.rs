//! Writes a build into the League client: a rune page and the summoner spells. Riot allows this
//! only on the player's request, so callers run it from a click.

use rift_types::RunePage;
use serde::Deserialize;
use serde_json::json;

use crate::lockfile::Lockfile;

/// Pages Rift creates start with this, so Rift replaces its own page and never the player's.
pub const PAGE_PREFIX: &str = "Rift: ";

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("the League client did not answer: {0}")]
    Http(#[from] reqwest::Error),
    #[error("no free rune page. Delete one in the client and import again")]
    NoFreePage,
    #[error("summoner spells can only be set during champion select")]
    NotInChampSelect,
}

/// The client's REST API on 127.0.0.1.
#[derive(Debug, Clone)]
pub struct Rest {
    http: reqwest::Client,
    base_url: String,
    auth: String,
}

impl Rest {
    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn for_lockfile(lockfile: &Lockfile) -> Result<Self, Error> {
        Self::new(format!("https://127.0.0.1:{}", lockfile.port), lockfile.basic_auth())
    }

    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn new(base_url: String, auth: String) -> Result<Self, Error> {
        // The client presents Riot's self-signed certificate.
        let http = reqwest::Client::builder().danger_accept_invalid_certs(true).build()?;
        Ok(Self { http, base_url, auth })
    }

    fn request(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        self.http.request(method, format!("{}{path}", self.base_url)).header("Authorization", &self.auth)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    id: u64,
    name: String,
    is_deletable: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Inventory {
    can_add_custom_page: bool,
}

/// Replaces Rift's previous page with `page`, named `Rift: <title>`, and makes it current.
///
/// # Errors
/// When the client cannot be reached, or every rune page is taken by the player's own pages.
pub async fn import_runes(rest: &Rest, title: &str, page: &RunePage) -> Result<(), Error> {
    use reqwest::Method;

    let pages: Vec<Page> =
        rest.request(Method::GET, "/lol-perks/v1/pages").send().await?.error_for_status()?.json().await?;
    for own in pages.iter().filter(|p| p.is_deletable && p.name.starts_with(PAGE_PREFIX)) {
        rest.request(Method::DELETE, &format!("/lol-perks/v1/pages/{}", own.id)).send().await?.error_for_status()?;
    }

    let inventory: Inventory =
        rest.request(Method::GET, "/lol-perks/v1/inventory").send().await?.error_for_status()?.json().await?;
    if !inventory.can_add_custom_page {
        return Err(Error::NoFreePage);
    }

    rest.request(Method::POST, "/lol-perks/v1/pages")
        .json(&json!({
            "name": format!("{PAGE_PREFIX}{title}"),
            "primaryStyleId": page.primary_style,
            "subStyleId": page.sub_style,
            "selectedPerkIds": page.perks,
            "current": true,
        }))
        .send()
        .await?
        .error_for_status()?;
    Ok(())
}

/// Sets the player's summoner spells in champion select.
///
/// # Errors
/// When the client cannot be reached, or the player is not in champion select.
pub async fn import_spells(rest: &Rest, spells: [u32; 2]) -> Result<(), Error> {
    let response = rest
        .request(reqwest::Method::PATCH, "/lol-champ-select/v1/session/my-selection")
        .json(&json!({ "spell1Id": spells[0], "spell2Id": spells[1] }))
        .send()
        .await?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(Error::NotInChampSelect);
    }
    response.error_for_status()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use wiremock::matchers::{body_json, header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    const AUTH: &str = "Basic cmlvdDpwdw==";

    fn page() -> RunePage {
        RunePage { primary_style: 8200, sub_style: 8300, perks: [8214, 8226, 8210, 8237, 8345, 8347, 5008, 5008, 5011] }
    }

    /// Two of the player's pages from a recorded client, plus an earlier Rift page when `with_rift`.
    async fn client(with_rift: bool, can_add: bool) -> MockServer {
        let server = MockServer::start().await;
        let mut pages = vec![
            json!({ "id": 2_019_082_975_u64, "name": "Moba: Most Popular Xin Zhao Build", "isDeletable": true }),
            json!({ "id": 50, "name": "Domination", "isDeletable": false }),
        ];
        if with_rift {
            pages.push(json!({ "id": 77, "name": "Rift: Ahri Mid", "isDeletable": true }));
        }
        Mock::given(method("GET"))
            .and(path("/lol-perks/v1/pages"))
            .and(header("Authorization", AUTH))
            .respond_with(ResponseTemplate::new(200).set_body_json(pages))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-perks/v1/inventory"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "canAddCustomPage": can_add })))
            .mount(&server)
            .await;
        server
    }

    fn rest(server: &MockServer) -> Rest {
        Rest::new(server.uri(), AUTH.into()).unwrap()
    }

    async fn requests(server: &MockServer) -> Vec<(String, String)> {
        let requests = server.received_requests().await.unwrap();
        requests.iter().map(|r| (r.method.to_string(), r.url.path().to_owned())).collect()
    }

    #[tokio::test]
    async fn replaces_only_rifts_own_page_and_makes_the_new_one_current() {
        let server = client(true, true).await;
        Mock::given(method("DELETE"))
            .and(path("/lol-perks/v1/pages/77"))
            .respond_with(ResponseTemplate::new(204))
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-perks/v1/pages"))
            .and(body_json(json!({
                "name": "Rift: Ahri Mid",
                "primaryStyleId": 8200,
                "subStyleId": 8300,
                "selectedPerkIds": [8214, 8226, 8210, 8237, 8345, 8347, 5008, 5008, 5011],
                "current": true,
            })))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "id": 78 })))
            .expect(1)
            .mount(&server)
            .await;

        import_runes(&rest(&server), "Ahri Mid", &page()).await.unwrap();

        let deletes: Vec<_> = requests(&server).await.into_iter().filter(|(m, _)| m == "DELETE").collect();
        assert_eq!(deletes, [("DELETE".to_owned(), "/lol-perks/v1/pages/77".to_owned())]);
    }

    #[tokio::test]
    async fn refuses_rather_than_overwrite_the_players_pages() {
        let server = client(false, false).await;

        let err = import_runes(&rest(&server), "Ahri Mid", &page()).await.unwrap_err();

        assert!(matches!(err, Error::NoFreePage));
        assert!(requests(&server).await.iter().all(|(m, _)| m == "GET"), "nothing was changed");
    }

    #[tokio::test]
    async fn sets_summoner_spells_in_champion_select() {
        let server = MockServer::start().await;
        Mock::given(method("PATCH"))
            .and(path("/lol-champ-select/v1/session/my-selection"))
            .and(body_json(json!({ "spell1Id": 4, "spell2Id": 14 })))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&server)
            .await;
        import_spells(&rest(&server), [4, 14]).await.unwrap();
    }

    #[tokio::test]
    async fn spells_outside_champion_select_say_so() {
        let server = MockServer::start().await;
        Mock::given(method("PATCH")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        assert!(matches!(import_spells(&rest(&server), [4, 14]).await, Err(Error::NotInChampSelect)));
    }

    #[tokio::test]
    async fn other_client_failures_are_http_errors() {
        let server = MockServer::start().await;
        Mock::given(wiremock::matchers::any()).respond_with(ResponseTemplate::new(500)).mount(&server).await;
        assert!(matches!(import_spells(&rest(&server), [4, 14]).await, Err(Error::Http(_))));
        assert!(matches!(import_runes(&rest(&server), "Ahri Mid", &page()).await, Err(Error::Http(_))));
    }

    #[test]
    fn rest_for_a_lockfile_targets_the_clients_port() {
        let lock = Lockfile::parse("LeagueClient:1234:54321:pw:https").unwrap();
        assert_eq!(Rest::for_lockfile(&lock).unwrap().base_url, "https://127.0.0.1:54321");
    }
}

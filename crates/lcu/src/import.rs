//! Writes a build into the League client: a rune page and the summoner spells. Riot allows this
//! only on the player's request, so callers run it from a click.

use rift_types::RunePage;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::lockfile::Lockfile;

/// Pages Rift writes start with this, so the next import replaces Rift's page first.
pub const PAGE_PREFIX: &str = "Rift: ";

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("the League client did not answer: {0}")]
    Http(#[from] reqwest::Error),
    #[error("every rune page is locked. Make an editable page in the client and import again")]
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

    pub(crate) fn request(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        self.http.request(method, format!("{}{path}", self.base_url)).header("Authorization", &self.auth)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    id: u64,
    name: String,
    is_deletable: bool,
    #[serde(default)]
    current: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Inventory {
    can_add_custom_page: bool,
}

/// Replaces Rift's previous page with `page`, named `Rift: <title>`, and makes it current. When
/// every slot is taken by the player's own pages, the page they have selected is overwritten (or
/// their first editable one), as the client's own recommended pages do; its name comes back so the
/// player knows which.
///
/// # Errors
/// When the client cannot be reached, or the player has no editable page at all.
pub async fn import_runes(rest: &Rest, title: &str, page: &RunePage) -> Result<Option<String>, Error> {
    use reqwest::Method;

    let pages: Vec<Page> =
        rest.request(Method::GET, "/lol-perks/v1/pages").send().await?.error_for_status()?.json().await?;
    for own in pages.iter().filter(|p| p.is_deletable && p.name.starts_with(PAGE_PREFIX)) {
        rest.request(Method::DELETE, &format!("/lol-perks/v1/pages/{}", own.id)).send().await?.error_for_status()?;
    }

    let body = json!({
        "name": format!("{PAGE_PREFIX}{title}"),
        "primaryStyleId": page.primary_style,
        "subStyleId": page.sub_style,
        "selectedPerkIds": page.perks,
        "current": true,
    });
    let inventory: Inventory =
        rest.request(Method::GET, "/lol-perks/v1/inventory").send().await?.error_for_status()?.json().await?;
    if inventory.can_add_custom_page {
        rest.request(Method::POST, "/lol-perks/v1/pages").json(&body).send().await?.error_for_status()?;
        return Ok(None);
    }

    let players = || pages.iter().filter(|p| p.is_deletable && !p.name.starts_with(PAGE_PREFIX));
    let target = players().find(|p| p.current).or_else(|| players().next()).ok_or(Error::NoFreePage)?;
    let mut body = body;
    body["id"] = json!(target.id);
    rest.request(Method::PUT, &format!("/lol-perks/v1/pages/{}", target.id))
        .json(&body)
        .send()
        .await?
        .error_for_status()?;
    Ok(Some(target.name.clone()))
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

/// A block of an item set, as the shop shows it: a heading over a row of items.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ItemBlock {
    pub title: String,
    pub items: Vec<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Summoner {
    summoner_id: u64,
}

const SUMMONERS_RIFT: u32 = 11;

/// Adds an item set named `Rift: <title>` to the shop for `champion` on Summoner's Rift,
/// replacing Rift's earlier set of that name. The player's own sets are kept as they are.
///
/// # Errors
/// When the client cannot be reached or refuses the sets.
pub async fn import_item_set(rest: &Rest, title: &str, champion: u32, blocks: &[ItemBlock]) -> Result<(), Error> {
    use reqwest::Method;

    let me: Summoner =
        rest.request(Method::GET, "/lol-summoner/v1/current-summoner").send().await?.error_for_status()?.json().await?;
    let path = format!("/lol-item-sets/v1/item-sets/{}/sets", me.summoner_id);
    // The client sends back the whole collection and takes it whole, so fields Rift does not know
    // pass through untouched.
    let mut sets: Value = rest.request(Method::GET, &path).send().await?.error_for_status()?.json().await?;

    let name = format!("{PAGE_PREFIX}{title}");
    let set = json!({
        "title": name,
        "type": "custom",
        "map": "any",
        "mode": "any",
        "sortrank": 0,
        "startedFrom": "blank",
        "uid": format!("rift-{}", title.to_lowercase().replace(' ', "-")),
        "associatedChampions": [champion],
        "associatedMaps": [SUMMONERS_RIFT],
        "preferredItemSlots": [],
        "blocks": blocks.iter().map(|b| json!({
            "type": b.title,
            "items": b.items.iter().map(|id| json!({ "id": id.to_string(), "count": 1 })).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
    });
    match sets.get_mut("itemSets").and_then(Value::as_array_mut) {
        Some(list) => {
            list.retain(|s| s.get("title").and_then(Value::as_str) != Some(name.as_str()));
            list.push(set);
        }
        None => sets["itemSets"] = json!([set]),
    }
    rest.request(Method::PUT, &path).json(&sets).send().await?.error_for_status()?;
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
            json!({ "id": 31, "name": "My Ahri", "isDeletable": true, "current": true }),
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

        assert_eq!(import_runes(&rest(&server), "Ahri Mid", &page()).await.unwrap(), None);

        let deletes: Vec<_> = requests(&server).await.into_iter().filter(|(m, _)| m == "DELETE").collect();
        assert_eq!(deletes, [("DELETE".to_owned(), "/lol-perks/v1/pages/77".to_owned())]);
    }

    #[tokio::test]
    async fn without_a_free_slot_overwrites_the_selected_page_and_names_it() {
        let server = client(false, false).await;
        Mock::given(method("PUT"))
            .and(path("/lol-perks/v1/pages/31"))
            .and(body_json(json!({
                "id": 31,
                "name": "Rift: Ahri Mid",
                "primaryStyleId": 8200,
                "subStyleId": 8300,
                "selectedPerkIds": [8214, 8226, 8210, 8237, 8345, 8347, 5008, 5008, 5011],
                "current": true,
            })))
            .respond_with(ResponseTemplate::new(201))
            .expect(1)
            .mount(&server)
            .await;

        let replaced = import_runes(&rest(&server), "Ahri Mid", &page()).await.unwrap();

        assert_eq!(replaced.as_deref(), Some("My Ahri"));
    }

    #[tokio::test]
    async fn with_only_locked_pages_says_so() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/lol-perks/v1/pages"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(json!([{ "id": 50, "name": "Domination", "isDeletable": false }])),
            )
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-perks/v1/inventory"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "canAddCustomPage": false })))
            .mount(&server)
            .await;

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

    fn blocks() -> Vec<ItemBlock> {
        vec![
            ItemBlock { title: "Starting items".into(), items: vec![1056, 2003] },
            ItemBlock { title: "Core build".into(), items: vec![6655, 3020] },
        ]
    }

    /// A client whose player has one set of their own and an older Rift set for Ahri mid.
    async fn client_with_sets() -> MockServer {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/lol-summoner/v1/current-summoner"))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(json!({ "summonerId": 40, "accountId": 41, "gameName": "x" })),
            )
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-item-sets/v1/item-sets/40/sets"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "accountId": 41,
                "timestamp": 1_796_400_000_000_u64,
                "itemSets": [
                    { "title": "My Ahri", "uid": "mine", "blocks": [], "associatedChampions": [103] },
                    { "title": "Rift: Ahri Mid", "uid": "old", "blocks": [] },
                ],
            })))
            .mount(&server)
            .await;
        Mock::given(method("PUT"))
            .and(path("/lol-item-sets/v1/item-sets/40/sets"))
            .respond_with(ResponseTemplate::new(201))
            .expect(1)
            .mount(&server)
            .await;
        server
    }

    #[tokio::test]
    async fn adds_an_item_set_and_replaces_only_rifts_earlier_one() {
        let server = client_with_sets().await;

        import_item_set(&rest(&server), "Ahri Mid", 103, &blocks()).await.unwrap();

        let requests = server.received_requests().await.unwrap();
        let put: Value = requests.iter().find(|r| r.method.as_str() == "PUT").unwrap().body_json().unwrap();
        assert_eq!(put["accountId"], 41, "the rest of the collection goes back untouched");
        assert_eq!(put["timestamp"], 1_796_400_000_000_u64);
        let sets = put["itemSets"].as_array().unwrap();
        let titles: Vec<_> = sets.iter().map(|s| s["title"].as_str().unwrap()).collect();
        assert_eq!(titles, ["My Ahri", "Rift: Ahri Mid"]);
        assert_eq!(sets[0]["uid"], "mine");
        let new = &sets[1];
        assert_eq!(new["associatedChampions"], json!([103]));
        assert_eq!(new["associatedMaps"], json!([11]));
        assert_eq!(new["uid"], "rift-ahri-mid");
        assert_eq!(
            new["blocks"],
            json!([
                { "type": "Starting items", "items": [{ "id": "1056", "count": 1 }, { "id": "2003", "count": 1 }] },
                { "type": "Core build", "items": [{ "id": "6655", "count": 1 }, { "id": "3020", "count": 1 }] },
            ])
        );
    }

    #[tokio::test]
    async fn starts_a_collection_when_the_player_has_none() {
        let server = MockServer::start().await;
        Mock::given(path("/lol-summoner/v1/current-summoner"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "summonerId": 7 })))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-item-sets/v1/item-sets/7/sets"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "accountId": 8 })))
            .mount(&server)
            .await;
        Mock::given(method("PUT")).respond_with(ResponseTemplate::new(201)).mount(&server).await;

        import_item_set(&rest(&server), "Ahri Mid", 103, &blocks()).await.unwrap();

        let requests = server.received_requests().await.unwrap();
        let put: Value = requests.iter().find(|r| r.method.as_str() == "PUT").unwrap().body_json().unwrap();
        assert_eq!(put["itemSets"].as_array().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn item_set_failures_are_http_errors() {
        let server = MockServer::start().await;
        Mock::given(wiremock::matchers::any()).respond_with(ResponseTemplate::new(500)).mount(&server).await;
        assert!(matches!(import_item_set(&rest(&server), "Ahri Mid", 103, &blocks()).await, Err(Error::Http(_))));
    }

    #[test]
    fn rest_for_a_lockfile_targets_the_clients_port() {
        let lock = Lockfile::parse("LeagueClient:1234:54321:pw:https").unwrap();
        assert_eq!(Rest::for_lockfile(&lock).unwrap().base_url, "https://127.0.0.1:54321");
    }
}

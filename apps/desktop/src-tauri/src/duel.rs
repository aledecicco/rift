//! The app's side of a duel: asks the Rift server where the player's duels stand, and plays the
//! one that is on. The challenger's app makes the lobby and invites, the other's joins, and once
//! the game runs each app checks the duel's locks and referees it from the game's live data,
//! then tells the server what it saw.

use std::collections::HashMap;
use std::sync::Mutex;

use lcu::import::Rest;
use rift_types::{
    ChampionId, ChampionLock, Duel, DuelChallenge, DuelHome, DuelPresence, DuelReport, DuelSeason, DuelStandings,
    DuelTerms, Region, routes,
};
use serde::Serialize;
use serde_json::Value;

use crate::Error;

/// Where the player stands in the duel that is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    /// The lobby is made and the invitation sent; the other player has not joined yet.
    Inviting,
    /// Waiting for the challenger's invitation.
    Invited,
    /// Both are in the lobby: champion select, then the game loading.
    Picking,
    /// In the game, the referee watching.
    Playing,
    /// This app told the server what it saw.
    Reported,
}

/// What the duels screen shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct View {
    /// The signed-in player's PUUID.
    pub me: String,
    pub home: DuelHome,
    /// Where the duel that is on stands; `None` before the client can be asked.
    pub stage: Option<Stage>,
}

/// The Rift server, asked as the signed-in player.
#[derive(Debug, Clone, Copy)]
pub struct Server<'a> {
    pub http: &'a reqwest::Client,
    pub base_url: &'a str,
    pub token: &'a str,
    pub region: Region,
}

impl Server<'_> {
    async fn ask<T: serde::de::DeserializeOwned>(&self, request: reqwest::RequestBuilder) -> Result<T, Error> {
        let response = request.bearer_auth(self.token).query(&[("region", self.region.as_str())]).send().await?;
        let status = response.status();
        if status.is_client_error() && status != reqwest::StatusCode::UNAUTHORIZED {
            // The server says why in plain words.
            return Err(Error::Refused(response.text().await.unwrap_or_default()));
        }
        Ok(response.error_for_status()?.json().await?)
    }

    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base_url)
    }

    pub async fn home(&self) -> Result<DuelHome, Error> {
        self.ask(self.http.get(self.url(routes::DUELS))).await
    }

    pub async fn challenge(&self, challenge: &DuelChallenge) -> Result<Duel, Error> {
        self.ask(self.http.post(self.url(routes::DUELS)).json(challenge)).await
    }

    /// `answer` is `accept`, `decline` or `cancel`.
    pub async fn answer(&self, id: &str, answer: &str) -> Result<Duel, Error> {
        self.ask(self.http.post(self.url(&format!("{}/{id}/{answer}", routes::DUELS)))).await
    }

    pub async fn report(&self, id: &str, report: &DuelReport) -> Result<Duel, Error> {
        self.ask(self.http.post(self.url(&format!("{}/{id}/report", routes::DUELS))).json(report)).await
    }

    pub async fn queue(&self, wait: bool) -> Result<(), Error> {
        let url = self.url(routes::DUEL_QUEUE);
        self.ask(if wait { self.http.post(url) } else { self.http.delete(url) }).await
    }

    /// The season of the player's region and its standings.
    pub async fn season(&self) -> Result<DuelStandings, Error> {
        self.ask(self.http.get(self.url(routes::DUEL_SEASON))).await
    }

    /// Joins the season of the player's region.
    pub async fn join(&self) -> Result<DuelSeason, Error> {
        self.ask(self.http.post(self.url(routes::DUEL_SEASON))).await
    }

    pub async fn presence(&self, puuid: &str) -> Result<DuelPresence, Error> {
        self.ask(self.http.get(self.url(&format!("{}/{puuid}", routes::DUEL_PLAYERS)))).await
    }
}

/// The duels the app is playing, between two looks at the server.
#[derive(Debug, Default)]
pub struct Arena {
    stages: Mutex<HashMap<String, Stage>>,
    latest: Mutex<Option<View>>,
    /// Where the player plays, as the client last said, kept for when it is closed.
    region: Mutex<Option<Region>>,
}

/// Why a duel played on `sides` breaks its `terms`, in words both players read; `None` when it
/// keeps them. `host` says whether the local player is the challenger; `id` names a champion's
/// Data Dragon id as a number.
fn broken(
    terms: &DuelTerms,
    host: bool,
    names: [&str; 2],
    sides: &lcu::duel::Sides,
    id: impl Fn(&str) -> Option<ChampionId>,
) -> Option<String> {
    let [mine, theirs] = [id(&sides.champions[0]), id(&sides.champions[1])];
    let wanted = match terms.champions {
        ChampionLock::Free => None,
        ChampionLock::Mirror { champion } => Some([champion, champion]),
        ChampionLock::Each { challenger, opponent } if host => Some([challenger, opponent]),
        ChampionLock::Each { challenger, opponent } => Some([opponent, challenger]),
    };
    if let Some([my_pick, their_pick]) = wanted {
        if mine != Some(my_pick) {
            return Some(format!("{} did not play the champion the duel was set to", names[0]));
        }
        if theirs != Some(their_pick) {
            return Some(format!("{} did not play the champion the duel was set to", names[1]));
        }
    }
    match &terms.runes {
        Some(locked) if !lcu::duel::wears(&sides.runes, locked) => {
            Some(format!("{} did not wear the runes the duel was set to", names[0]))
        }
        _ => None,
    }
}

impl Arena {
    fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
        mutex.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// What the last look at the server showed.
    pub fn latest(&self) -> Option<View> {
        Self::lock(&self.latest).clone()
    }

    /// Forgets the last look, as when the player signs out.
    pub fn clear(&self) {
        *Self::lock(&self.latest) = None;
    }

    /// The player's region as the client last said it.
    pub fn region(&self) -> Option<Region> {
        *Self::lock(&self.region)
    }

    pub fn set_region(&self, region: Region) {
        *Self::lock(&self.region) = Some(region);
    }

    fn stage(&self, id: &str) -> Option<Stage> {
        Self::lock(&self.stages).get(id).copied()
    }

    fn set(&self, id: &str, stage: Stage) {
        Self::lock(&self.stages).insert(id.to_owned(), stage);
    }

    /// One look: asks the server, moves the duel that is on one step, and keeps what it saw.
    /// `game` is the game's live data when a game runs; `champion` names a Data Dragon id as a
    /// number.
    pub async fn step(
        &self,
        server: &Server<'_>,
        me: &str,
        rest: Option<&Rest>,
        game: Option<&Value>,
        champion: impl Fn(&str) -> Option<ChampionId>,
    ) -> Result<View, Error> {
        let home = server.home().await?;
        let mut stage = None;
        if let Some(active) = &home.active {
            if let Some(rest) = rest
                && let Err(e) = self.play(server, me, active, rest, game, champion).await
            {
                tracing::warn!("duel: {e}");
            }
            stage = self.stage(&active.id);
        }
        Self::lock(&self.stages).retain(|id, _| home.active.as_ref().is_some_and(|d| &d.id == id));
        let view = View { me: me.to_owned(), home, stage };
        *Self::lock(&self.latest) = Some(view.clone());
        Ok(view)
    }

    async fn play(
        &self,
        server: &Server<'_>,
        me: &str,
        duel: &Duel,
        rest: &Rest,
        game: Option<&Value>,
        champion: impl Fn(&str) -> Option<ChampionId>,
    ) -> Result<(), Error> {
        let host = duel.challenger.puuid == me;
        let (mine, other) = if host { (&duel.challenger, &duel.opponent) } else { (&duel.opponent, &duel.challenger) };
        let stage = self.stage(&duel.id);
        if stage == Some(Stage::Reported) {
            return Ok(());
        }
        // The game the two of them are in, and no other, is the duel.
        if let Some(sides) = game.and_then(lcu::duel::sides).filter(|s| s.opponent == other.name) {
            self.set(&duel.id, Stage::Playing);
            let void_reason = broken(&duel.terms, host, [&mine.name, &other.name], &sides, champion);
            let verdict = game.and_then(|data| lcu::duel::verdict(data, duel.terms.rule));
            if void_reason.is_none() && verdict.is_none() {
                return Ok(());
            }
            let winner = match (&void_reason, verdict) {
                (None, Some(v)) => Some(if v.won { mine.puuid.clone() } else { other.puuid.clone() }),
                _ => None,
            };
            let game_id = lcu::replay::current_game_id(rest).await?.unwrap_or(0);
            server.report(&duel.id, &DuelReport { game_id, winner, void_reason }).await?;
            self.set(&duel.id, Stage::Reported);
            return Ok(());
        }
        match stage {
            None if host => {
                let Some(summoner) = lcu::duel::summoner_id(rest, &other.puuid).await? else {
                    return Err(Error::Malformed("the client does not know the player challenged"));
                };
                // The duel's id is long and random, and only the two of them have it.
                let password: String = duel.id.chars().take(16).collect();
                lcu::duel::host(rest, &format!("Rift duel: {} vs {}", mine.name, other.name), &password).await?;
                lcu::duel::invite(rest, summoner).await?;
                self.set(&duel.id, Stage::Inviting);
            }
            Some(Stage::Inviting) if lcu::duel::members(rest).await? >= 2 => {
                lcu::duel::start(rest).await?;
                self.set(&duel.id, Stage::Picking);
            }
            None | Some(Stage::Invited) if !host => {
                self.set(&duel.id, Stage::Invited);
                let Some(summoner) = lcu::duel::summoner_id(rest, &other.puuid).await? else { return Ok(()) };
                if lcu::duel::join(rest, summoner).await? {
                    self.set(&duel.id, Stage::Picking);
                }
            }
            _ => {}
        }
        Ok(())
    }
}

#[cfg(test)]
#[expect(clippy::needless_pass_by_value, reason = "test fixtures built in place")]
mod tests {
    use serde_json::json;
    use wiremock::matchers::{body_json, header, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn duel(terms: Value) -> Value {
        json!({
            "id": "0123456789abcdefXYZ", "challenger": { "puuid": "me", "name": "Me" },
            "opponent": { "puuid": "them", "name": "Them" }, "terms": terms, "state": "accepted", "ranked": false,
            "created_at": 1, "winner": null, "void_reason": null, "points_change": null
        })
    }

    fn home(active: Option<Value>) -> Value {
        json!({
            "incoming": [], "outgoing": [], "active": active, "last": null, "queued": false,
            "season": { "id": "2026-12", "starts_at": 0, "ends_at": 9, "state": "waiting", "players": 1, "needed": 20, "joined": false },
            "standing": null, "placements": [],
            "record": { "wins": 0, "losses": 0 }, "versus": []
        })
    }

    async fn rift(active: Option<Value>) -> MockServer {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v1/duels"))
            .and(header("authorization", "Bearer tok"))
            .and(query_param("region", "EUW1"))
            .respond_with(ResponseTemplate::new(200).set_body_json(home(active)))
            .mount(&server)
            .await;
        server
    }

    async fn client() -> (MockServer, Rest) {
        let server = MockServer::start().await;
        Mock::given(path("/lol-summoner/v2/summoners/puuid/them"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "summonerId": 77 })))
            .mount(&server)
            .await;
        Mock::given(path("/lol-gameflow/v1/session"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameData": { "gameId": 42 } })))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        (server, rest)
    }

    fn live(mine: &str, theirs: &str, events: Value) -> Value {
        let player = |name: &str, team: &str, champion: &str| {
            json!({ "riotIdGameName": name, "riotId": format!("{name}#EUW"), "team": team,
                "rawChampionName": format!("game_character_displayname_{champion}"), "scores": { "creepScore": 10 } })
        };
        json!({
            "activePlayer": { "riotIdGameName": "Me", "riotId": "Me#EUW", "fullRunes": { "generalRunes": [{ "id": 8112 }], "statRunes": [] } },
            "allPlayers": [player("Me", "ORDER", mine), player("Them", "CHAOS", theirs)],
            "events": { "Events": events }
        })
    }

    fn champion(slug: &str) -> Option<ChampionId> {
        match slug {
            "Ahri" => Some(ChampionId(103)),
            "Zed" => Some(ChampionId(238)),
            _ => None,
        }
    }

    const FREE: &str = r#"{ "rule": "CLASSIC", "champions": { "kind": "free" } }"#;

    #[tokio::test]
    async fn the_challenger_makes_the_lobby_invites_and_starts_once_the_other_is_in() {
        let terms: Value = serde_json::from_str(FREE).unwrap();
        let rift = rift(Some(duel(terms))).await;
        let (lcu, rest) = client().await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v2/lobby"))
            .respond_with(ResponseTemplate::new(200))
            .expect(1)
            .mount(&lcu)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v2/lobby/invitations"))
            .and(body_json(json!([{ "toSummonerId": 77 }])))
            .respond_with(ResponseTemplate::new(200))
            .expect(1)
            .mount(&lcu)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-lobby/v2/lobby"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "members": [{}] })))
            .up_to_n_times(1)
            .mount(&lcu)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-lobby/v2/lobby"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "members": [{}, {}] })))
            .mount(&lcu)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v1/lobby/custom/start-champ-select"))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&lcu)
            .await;
        let http = reqwest::Client::new();
        let base = rift.uri();
        let server = Server { http: &http, base_url: &base, token: "tok", region: Region::Euw1 };
        let arena = Arena::default();
        let look = || arena.step(&server, "me", Some(&rest), None, champion);

        assert_eq!(look().await.unwrap().stage, Some(Stage::Inviting));
        assert_eq!(look().await.unwrap().stage, Some(Stage::Inviting), "alone in the lobby still");
        assert_eq!(look().await.unwrap().stage, Some(Stage::Picking));
        assert_eq!(look().await.unwrap().stage, Some(Stage::Picking), "nothing more to do until the game runs");
        assert_eq!(arena.latest().unwrap().me, "me");
    }

    #[tokio::test]
    async fn the_one_challenged_joins_the_lobby_they_are_invited_to() {
        let mut theirs = duel(serde_json::from_str(FREE).unwrap());
        theirs["challenger"] = json!({ "puuid": "them", "name": "Them" });
        theirs["opponent"] = json!({ "puuid": "me", "name": "Me" });
        let rift = rift(Some(theirs)).await;
        let (lcu, rest) = client().await;
        Mock::given(path("/lol-lobby/v2/received-invitations"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([])))
            .up_to_n_times(1)
            .mount(&lcu)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-lobby/v2/received-invitations"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(json!([{ "invitationId": "i", "fromSummonerId": 77, "state": "Pending" }])),
            )
            .mount(&lcu)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-lobby/v2/received-invitations/i/accept"))
            .respond_with(ResponseTemplate::new(204))
            .expect(1)
            .mount(&lcu)
            .await;
        let http = reqwest::Client::new();
        let base = rift.uri();
        let server = Server { http: &http, base_url: &base, token: "tok", region: Region::Euw1 };
        let arena = Arena::default();
        assert_eq!(arena.step(&server, "me", Some(&rest), None, champion).await.unwrap().stage, Some(Stage::Invited));
        assert_eq!(arena.step(&server, "me", Some(&rest), None, champion).await.unwrap().stage, Some(Stage::Picking));
        assert_eq!(arena.step(&server, "me", Some(&rest), None, champion).await.unwrap().stage, Some(Stage::Picking));
    }

    #[tokio::test]
    async fn the_referee_reports_the_winner_once_and_a_broken_lock_as_void() {
        let report = |body: Value| {
            Mock::given(method("POST"))
                .and(path("/v1/duels/0123456789abcdefXYZ/report"))
                .and(body_json(body))
                .respond_with(ResponseTemplate::new(200).set_body_json(duel(serde_json::from_str(FREE).unwrap())))
                .expect(1)
        };
        let kill = json!([{ "EventName": "ChampionKill", "KillerName": "Me", "VictimName": "Them" }]);
        let http = reqwest::Client::new();
        let (_lcu, rest) = client().await;

        let rift_server = rift(Some(duel(serde_json::from_str(FREE).unwrap()))).await;
        report(json!({ "game_id": 42, "winner": "me", "void_reason": null })).mount(&rift_server).await;
        let base = rift_server.uri();
        let server = Server { http: &http, base_url: &base, token: "tok", region: Region::Euw1 };
        let arena = Arena::default();
        let open = live("Ahri", "Zed", json!([]));
        assert_eq!(
            arena.step(&server, "me", Some(&rest), Some(&open), champion).await.unwrap().stage,
            Some(Stage::Playing)
        );
        let won = live("Ahri", "Zed", kill.clone());
        assert_eq!(
            arena.step(&server, "me", Some(&rest), Some(&won), champion).await.unwrap().stage,
            Some(Stage::Reported)
        );
        assert_eq!(
            arena.step(&server, "me", Some(&rest), Some(&won), champion).await.unwrap().stage,
            Some(Stage::Reported)
        );

        // Set to a mirror on Ahri, and the other player is on Zed.
        let mirror = json!({ "rule": "CLASSIC", "champions": { "kind": "mirror", "champion": 103 }, "runes": [8112] });
        let rift_server = rift(Some(duel(mirror))).await;
        report(json!({ "game_id": 42, "winner": null, "void_reason": "Them did not play the champion the duel was set to" }))
            .mount(&rift_server)
            .await;
        let base = rift_server.uri();
        let server = Server { http: &http, base_url: &base, token: "tok", region: Region::Euw1 };
        let arena = Arena::default();
        assert_eq!(
            arena.step(&server, "me", Some(&rest), Some(&won), champion).await.unwrap().stage,
            Some(Stage::Reported)
        );

        // Another 1v1, against someone else, is not the duel.
        let rift_server = rift(Some(duel(serde_json::from_str(FREE).unwrap()))).await;
        let base = rift_server.uri();
        let server = Server { http: &http, base_url: &base, token: "tok", region: Region::Euw1 };
        let mut stranger = won.clone();
        stranger["allPlayers"][1]["riotIdGameName"] = "Stranger".into();
        let (lcu, rest) = client().await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(200)).mount(&lcu).await;
        let arena = Arena::default();
        assert_eq!(
            arena.step(&server, "me", Some(&rest), Some(&stranger), champion).await.unwrap().stage,
            Some(Stage::Inviting)
        );
    }

    #[test]
    fn a_duel_keeps_its_terms_when_both_champions_and_the_runes_match() {
        let sides = lcu::duel::Sides {
            champions: ["Ahri".into(), "Zed".into()],
            opponent: "Them".into(),
            runes: vec![8112, 5008],
        };
        let terms = |champions: ChampionLock, runes: Option<Vec<u32>>| DuelTerms {
            rule: rift_types::DuelRule::Classic,
            champions,
            runes,
        };
        let names = ["Me", "Them"];
        let each = ChampionLock::Each { challenger: ChampionId(103), opponent: ChampionId(238) };
        assert_eq!(broken(&terms(each, Some(vec![5008])), true, names, &sides, champion), None);
        assert_eq!(
            broken(&terms(each, None), false, names, &sides, champion).as_deref(),
            Some("Me did not play the champion the duel was set to"),
            "the one challenged was set to Zed"
        );
        assert_eq!(
            broken(&terms(ChampionLock::Free, Some(vec![8128])), true, names, &sides, champion).as_deref(),
            Some("Me did not wear the runes the duel was set to")
        );
        assert_eq!(broken(&terms(ChampionLock::Free, None), true, names, &sides, champion), None);
    }

    #[tokio::test]
    async fn the_server_refusing_is_told_in_its_own_words() {
        let rift = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/v1/duels"))
            .respond_with(ResponseTemplate::new(409).set_body_string("there is already a duel between you two"))
            .mount(&rift)
            .await;
        Mock::given(method("POST"))
            .and(path("/v1/duels/queue"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!(null)))
            .mount(&rift)
            .await;
        let http = reqwest::Client::new();
        let base = rift.uri();
        let server = Server { http: &http, base_url: &base, token: "tok", region: Region::Euw1 };
        let challenge = DuelChallenge { opponent: "them".into(), terms: DuelTerms::queue() };
        let refused = server.challenge(&challenge).await.unwrap_err();
        assert_eq!(refused.to_string(), "there is already a duel between you two");
        server.queue(true).await.unwrap();
    }
}

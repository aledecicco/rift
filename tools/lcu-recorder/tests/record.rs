#![allow(clippy::unwrap_used, reason = "test helpers fail loudly on purpose")]

use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use lcu_recorder::{Endpoints, record};
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use wiremock::matchers::path;
use wiremock::{Mock, MockServer, ResponseTemplate};

fn event(uri: &str, data: &Value) -> Message {
    Message::text(json!([8, "OnJsonApiEvent", { "uri": uri, "eventType": "Update", "data": data }]).to_string())
}

/// A fake LCU: checks auth and the subscription, plays a champion select into a game, then closes.
async fn fake_client(listener: TcpListener) -> (Option<String>, String) {
    let (stream, _) = listener.accept().await.unwrap();
    let mut auth = None;
    let mut socket = tokio_tungstenite::accept_hdr_async(stream, |req: &Request, res: Response| {
        auth = req.headers().get("Authorization").map(|v| v.to_str().unwrap().to_owned());
        Ok(res)
    })
    .await
    .unwrap();
    let subscription = socket.next().await.unwrap().unwrap().into_text().unwrap().to_string();

    socket.send(Message::text(r#"[0,"session",1,"Riot"]"#)).await.unwrap();
    socket.send(event("/lol-gameflow/v1/session", &json!({ "gameData": { "gameId": 42 } }))).await.unwrap();
    socket.send(event("/lol-gameflow/v1/gameflow-phase", &json!("ChampSelect"))).await.unwrap();
    socket
        .send(event(
            "/lol-champ-select/v1/session",
            &json!({ "myTeam": [{ "puuid": "real-puuid", "gameName": "RealName", "championId": 103 }] }),
        ))
        .await
        .unwrap();
    socket.send(event("/lol-chat/v1/conversations", &json!({ "body": "private" }))).await.unwrap();
    socket.send(event("/lol-gameflow/v1/gameflow-phase", &json!("InProgress"))).await.unwrap();
    tokio::time::sleep(Duration::from_millis(400)).await;
    socket
        .send(event(
            "/lol-end-of-game/v1/eog-stats-block",
            &json!({
                "gameId": 42,
                "multiUserChatPassword": "chat-secret",
                "mucJwtDto": { "jwt": "chat-token" },
                "teams": [{ "players": [{ "puuid": "real-puuid", "riotIdGameName": "RealName", "championId": 103 }] }]
            }),
        ))
        .await
        .unwrap();
    socket.send(event("/lol-gameflow/v1/gameflow-phase", &json!("EndOfGame"))).await.unwrap();
    // Long enough for the match history to answer its second ask.
    tokio::time::sleep(Duration::from_millis(300)).await;
    socket.close(None).await.unwrap();
    (auth, subscription)
}

/// The client's match history, which files game 42 on the second ask, and lists it among the
/// player's latest games.
async fn match_history(server: &MockServer) {
    let game = json!({
        "gameId": 42,
        "participants": [{ "participantId": 1, "championId": 103, "stats": { "kills": 5 } }],
        "participantIdentities": [{ "participantId": 1, "player": {
            "puuid": "real-puuid", "gameName": "RealName", "tagLine": "EUW", "summonerName": "RealName",
            "accountId": 123_456, "currentAccountId": 123_456, "summonerId": 654_321,
            "matchHistoryUri": "/v1/stats/player_history/EUW1/123456", "profileIcon": 4321, "platformId": "EUW1"
        } }]
    });
    Mock::given(path("/lol-match-history/v1/games/42"))
        .respond_with(ResponseTemplate::new(404))
        .up_to_n_times(1)
        .mount(server)
        .await;
    Mock::given(path("/lol-match-history/v1/products/lol/current-summoner/matches"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "platformId": "EUW1", "accountId": 123_456, "games": { "gameCount": 1, "games": [game.clone()] }
        })))
        .mount(server)
        .await;
    Mock::given(path("/lol-match-history/v1/games/42"))
        .respond_with(ResponseTemplate::new(200).set_body_json(game))
        .mount(server)
        .await;
}

#[tokio::test]
async fn records_redacted_client_events_and_live_game_data() {
    let live = MockServer::start().await;
    Mock::given(path("/liveclientdata/allgamedata"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "allPlayers": [{ "riotIdGameName": "RealName", "championName": "Ahri", "scores": { "creepScore": 12 } }]
        })))
        .mount(&live)
        .await;
    match_history(&live).await;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoints = Endpoints {
        lcu_ws: format!("ws://{}", listener.local_addr().unwrap()),
        lcu_auth: "Basic cmlvdDpwdw==".into(),
        lcu_rest: live.uri(),
        history_interval: Duration::from_millis(20),
        live_url: format!("{}/liveclientdata/allgamedata", live.uri()),
        live_interval: Duration::from_millis(50),
    };

    let server = tokio::spawn(fake_client(listener));
    let mut out = Vec::new();
    record(&endpoints, &mut out).await.unwrap();
    let (auth, subscription) = server.await.unwrap();

    assert_eq!(auth.as_deref(), Some("Basic cmlvdDpwdw=="));
    assert_eq!(subscription, r#"[5,"OnJsonApiEvent"]"#);

    let text = String::from_utf8(out).unwrap();
    assert!(!text.contains("RealName") && !text.contains("real-puuid"), "identities leaked: {text}");
    assert!(!text.contains("private"), "unrecorded URI was written: {text}");
    assert!(!text.contains("chat-secret") && !text.contains("chat-token"), "the post-game chat's keys leaked: {text}");
    assert!(
        !text.contains("123456") && !text.contains("654321") && !text.contains("4321"),
        "account ids leaked: {text}"
    );

    let lines: Vec<Value> = text.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
    let lcu: Vec<&Value> = lines.iter().filter(|l| l["source"] == "lcu").collect();
    assert_eq!(lcu.len(), 8);
    assert_eq!(
        lcu[2]["event"]["data"]["myTeam"][0],
        json!({ "puuid": "player-2", "gameName": "player-1", "championId": 103 })
    );
    let stats = &lcu[4]["event"]["data"];
    assert_eq!(
        stats["teams"][0]["players"][0],
        json!({ "puuid": "player-2", "riotIdGameName": "player-1", "championId": 103 })
    );

    let history = lcu[6]["event"].clone();
    assert_eq!(
        (history["uri"].as_str(), history["eventType"].as_str()),
        (Some("/lol-match-history/v1/games/42"), Some("Get"))
    );
    let player = &history["data"]["participantIdentities"][0]["player"];
    assert_eq!(
        (&player["puuid"], &player["gameName"], &player["platformId"]),
        (&json!("player-2"), &json!("player-1"), &json!("EUW1"))
    );
    let latest = lcu[7]["event"].clone();
    assert_eq!(
        (latest["uri"].as_str(), latest["eventType"].as_str()),
        (Some("/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=20"), Some("Get"))
    );
    assert_eq!(latest["data"]["games"]["games"][0]["participantIdentities"], history["data"]["participantIdentities"]);

    let first_live = lines.iter().find(|l| l["source"] == "live").expect("no live game data recorded");
    assert_eq!(first_live["data"]["allPlayers"][0]["riotIdGameName"], "player-1");
    assert!(lines.windows(2).all(|w| w[0]["t"].as_u64() <= w[1]["t"].as_u64()));
}

#[tokio::test]
async fn does_not_poll_the_game_outside_a_game() {
    let live = MockServer::start().await;
    Mock::given(path("/live"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .expect(0)
        .mount(&live)
        .await;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoints = Endpoints {
        lcu_ws: format!("ws://{}", listener.local_addr().unwrap()),
        lcu_auth: "Basic x".into(),
        lcu_rest: live.uri(),
        history_interval: Duration::from_millis(10),
        live_url: format!("{}/live", live.uri()),
        live_interval: Duration::from_millis(10),
    };
    let server = tokio::spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
        socket.next().await;
        socket.send(event("/lol-gameflow/v1/gameflow-phase", &json!("Lobby"))).await.unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        socket.close(None).await.unwrap();
    });

    let mut out = Vec::new();
    record(&endpoints, &mut out).await.unwrap();
    server.await.unwrap();
    assert_eq!(String::from_utf8(out).unwrap().lines().count(), 1);
}

#[tokio::test]
async fn fails_when_the_client_is_not_there() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    drop(listener);
    let endpoints = Endpoints {
        lcu_ws: format!("ws://{addr}"),
        lcu_auth: "Basic x".into(),
        lcu_rest: "http://127.0.0.1:9".into(),
        history_interval: Duration::from_millis(10),
        live_url: "http://127.0.0.1:9/".into(),
        live_interval: Duration::from_millis(10),
    };
    assert!(record(&endpoints, &mut Vec::new()).await.is_err());
}

#[tokio::test]
async fn waits_for_the_client_to_write_its_lockfile() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("lockfile");
    let writer_path = path.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(50)).await;
        tokio::fs::write(writer_path, "LeagueClient:1:54011:pw:https").await.unwrap();
    });

    let lockfile = lcu::client::wait_for_lockfile(&path, Duration::from_millis(10)).await.unwrap();
    let endpoints = Endpoints::for_client(&lockfile);

    assert_eq!(endpoints.lcu_ws, "wss://127.0.0.1:54011");
    assert_eq!(endpoints.lcu_auth, "Basic cmlvdDpwdw==");
    assert_eq!(endpoints.live_url, "https://127.0.0.1:2999/liveclientdata/allgamedata");
}

#[tokio::test]
async fn rejects_a_malformed_lockfile() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("lockfile");
    tokio::fs::write(&path, "garbage").await.unwrap();
    assert!(lcu::client::wait_for_lockfile(&path, Duration::from_millis(10)).await.is_err());
}

#[tokio::test]
async fn ends_normally_when_the_client_drops_the_connection() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoints = Endpoints {
        lcu_ws: format!("ws://{}", listener.local_addr().unwrap()),
        lcu_auth: "Basic x".into(),
        lcu_rest: "http://127.0.0.1:9".into(),
        history_interval: Duration::from_millis(10),
        live_url: "http://127.0.0.1:9/".into(),
        live_interval: Duration::from_millis(10),
    };
    let server = tokio::spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
        socket.next().await;
        socket.send(event("/lol-gameflow/v1/gameflow-phase", &json!("Lobby"))).await.unwrap();
        // The client process exits: the socket goes away without a close handshake.
        drop(socket);
    });

    let mut out = Vec::new();
    record(&endpoints, &mut out).await.unwrap();
    server.await.unwrap();
    assert_eq!(String::from_utf8(out).unwrap().lines().count(), 1);
}

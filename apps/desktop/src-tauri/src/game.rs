//! Follows the game itself through its Live Client Data API, which only answers while a game runs.

use std::time::Duration;

use lcu::live::{self, LiveGame};

/// Asks the game for its state every `interval`, or faster while a jungle clear can run, for the
/// life of the app. Reports each snapshot while a game runs, as the player's own through Viego's
/// possessions, and `None` once when it ends.
pub async fn watch(url: String, interval: Duration, mut on_change: impl FnMut(Option<LiveGame>)) {
    // The game presents Riot's self-signed certificate, on 127.0.0.1 only.
    let Ok(http) = reqwest::Client::builder().danger_accept_invalid_certs(true).timeout(interval).build() else {
        return;
    };
    // `Some` while a game runs.
    let mut own: Option<live::Own> = None;
    loop {
        let game = poll(&http, &url).await;
        let wait =
            if game.as_ref().is_some_and(crate::clear::needs_precision) { crate::clear::FAST_POLL } else { interval };
        match game {
            Some(game) => on_change(Some(own.get_or_insert_default().follow(game))),
            None if own.take().is_some() => on_change(None),
            None => {}
        }
        tokio::time::sleep(wait).await;
    }
}

async fn poll(http: &reqwest::Client, url: &str) -> Option<LiveGame> {
    let data = http.get(url).send().await.ok()?.error_for_status().ok()?.json().await.ok()?;
    live::parse(&data)
}

#[cfg(test)]
mod tests {
    use serde_json::Value;
    use wiremock::matchers::method;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn fixture(name: &str) -> Value {
        let path = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    /// Plays `responses` in order, one per poll, then answers 404 like a game that has ended.
    async fn game(responses: Vec<ResponseTemplate>) -> MockServer {
        let server = MockServer::start().await;
        for response in responses {
            Mock::given(method("GET")).respond_with(response).up_to_n_times(1).mount(&server).await;
        }
        Mock::given(method("GET")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        server
    }

    /// What `read` finds in each snapshot reported until the game has been polled `polls` times.
    async fn reported<T: Send + 'static>(server: &MockServer, polls: usize, read: fn(LiveGame) -> T) -> Vec<Option<T>> {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let task = tokio::spawn(watch(server.uri(), Duration::from_millis(5), move |g| {
            let _ = tx.send(g.map(read));
        }));
        while server.received_requests().await.unwrap().len() < polls {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        task.abort();
        let mut seen = Vec::new();
        while let Ok(snapshot) = rx.try_recv() {
            seen.push(snapshot);
        }
        seen
    }

    #[tokio::test]
    async fn reports_the_game_while_it_runs_and_its_end_once() {
        let server = game(vec![
            ResponseTemplate::new(404), // loading screen
            ResponseTemplate::new(200).set_body_json(fixture("early")),
            ResponseTemplate::new(200).set_body_json(fixture("mid")),
        ])
        .await;

        let seen = reported(&server, 8, |g| g.level).await;

        assert_eq!(seen, [Some(1), Some(7), None]);
    }

    #[tokio::test]
    async fn a_slow_or_failed_poll_mid_game_does_not_end_it() {
        let server = game(vec![
            ResponseTemplate::new(200).set_body_json(fixture("early")),
            ResponseTemplate::new(200).set_body_json(fixture("early")).set_delay(Duration::from_millis(50)),
            ResponseTemplate::new(404),
            ResponseTemplate::new(200).set_body_json(fixture("mid")),
        ])
        .await;

        let seen = reported(&server, 6, |g| g.level).await;

        assert_eq!(seen, [Some(1), Some(7)], "the game goes on through a poll that times out and one that fails");
    }

    #[tokio::test]
    async fn says_nothing_when_no_game_runs() {
        assert_eq!(reported(&game(vec![]).await, 4, |g| g.level).await, []);
    }

    #[tokio::test]
    async fn reports_the_players_own_champion_through_a_possession_and_afresh_each_game() {
        let possessed = fixture("possessed");
        let mut before = possessed.clone();
        let me =
            before["allPlayers"].as_array_mut().unwrap().iter_mut().find(|p| p["riotId"] == "Myself#RIFT").unwrap();
        me["rawChampionName"] = "game_character_displayname_Viego".into();
        let answer = |body: &Value| ResponseTemplate::new(200).set_body_json(body);
        let server =
            game(vec![answer(&before), answer(&possessed), ResponseTemplate::new(404), answer(&possessed)]).await;

        let seen = reported(&server, 7, |g| g.champion).await;

        let named = |champion: &str| Some(champion.to_owned());
        assert_eq!(seen, [named("Viego"), named("Viego"), None, named("Brand"), None]);
    }
}

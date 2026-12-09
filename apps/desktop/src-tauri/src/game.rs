//! Follows the game itself through its Live Client Data API, which only answers while a game runs.

use std::time::Duration;

use lcu::live::{self, LiveGame};

/// Asks the game for its state every `interval`, or faster while a jungle clear can run, for the
/// life of the app. Reports each snapshot
/// while a game runs, and `None` once when it ends.
pub async fn watch(url: String, interval: Duration, mut on_change: impl FnMut(Option<LiveGame>)) {
    // The game presents Riot's self-signed certificate, on 127.0.0.1 only.
    let Ok(http) = reqwest::Client::builder().danger_accept_invalid_certs(true).timeout(interval).build() else {
        return;
    };
    let mut in_game = false;
    loop {
        let game = poll(&http, &url).await;
        let wait =
            if game.as_ref().is_some_and(crate::clear::needs_precision) { crate::clear::FAST_POLL } else { interval };
        if game.is_some() || in_game {
            in_game = game.is_some();
            on_change(game);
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

    async fn levels(server: &MockServer, polls: usize) -> Vec<Option<u8>> {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let task = tokio::spawn(watch(server.uri(), Duration::from_millis(5), move |g| {
            let _ = tx.send(g.map(|g| g.level));
        }));
        while server.received_requests().await.unwrap().len() < polls {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        task.abort();
        let mut seen = Vec::new();
        while let Ok(level) = rx.try_recv() {
            seen.push(level);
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

        let seen = levels(&server, 8).await;

        assert_eq!(seen, [Some(1), Some(7), None]);
    }

    #[tokio::test]
    async fn says_nothing_when_no_game_runs() {
        assert_eq!(levels(&game(vec![]).await, 4).await, []);
    }
}

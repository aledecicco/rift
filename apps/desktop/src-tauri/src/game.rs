//! Follows the game itself through its Live Client Data API, which only answers while a game runs,
//! and the client's gameflow, which says whether a game that stopped answering still runs.

use std::time::Duration;

use lcu::import::Rest;
use lcu::live::{self, LiveGame, ParseError, Snapshot};
use lcu::lobby::{self, Phase};
use tokio::time::Instant;

use crate::diag::{self, Throttle};

/// How long a game may go without answering before it counts as over, when the client cannot be
/// asked: longer than a lag spike or an alt-tab.
pub const SILENCE: Duration = Duration::from_secs(30);

/// The game Crit follows.
struct Followed {
    own: live::Own,
    /// When the game last answered.
    answered: Instant,
    /// The game has said it is over, so it will not answer again once it stops.
    over: bool,
}

impl Followed {
    fn new() -> Self {
        Self { own: live::Own::default(), answered: Instant::now(), over: false }
    }

    /// The game's latest snapshot, as the player's own through Viego's possessions.
    fn answer(&mut self, game: LiveGame) -> LiveGame {
        self.answered = Instant::now();
        self.over = game.won.is_some();
        self.own.follow(game)
    }
}

/// Asks the game for its state every `interval`, or faster while a jungle clear can run, for the
/// life of the app. Reports each snapshot while a game runs, as the player's own through Viego's
/// possessions, and `None` once when it ends.
///
/// A game that stops answering for a moment still runs, and its last snapshot stays current. It
/// has ended once it stops answering after saying it is over, or once the client's gameflow says it
/// no longer runs. While the client cannot be asked, it has ended after `silence` without an answer.
/// A game the client is reconnecting to goes on, however long the reconnect takes.
pub async fn watch<C: Future<Output = Option<Rest>>>(
    url: String,
    interval: Duration,
    silence: Duration,
    client: impl Fn() -> C,
    mut on_change: impl FnMut(Option<LiveGame>),
) {
    // The game presents Riot's self-signed certificate, on 127.0.0.1 only.
    let http = match reqwest::Client::builder().danger_accept_invalid_certs(true).timeout(interval).build() {
        Ok(http) => http,
        Err(e) => {
            tracing::error!("live client: cannot ask the game: {e}");
            return;
        }
    };
    let mut throttle = Throttle::new(diag::EVERY);
    let mut followed: Option<Followed> = None;
    loop {
        let game = match poll(&http, &url).await {
            Ok(Snapshot { game, skipped }) => {
                for part in skipped {
                    throttle.warn(&format!("live client: left out {part}"));
                }
                Some(game)
            }
            Err(failure) => {
                throttle.warn(&failure.to_string());
                None
            }
        };
        let wait =
            if game.as_ref().is_some_and(crate::clear::needs_precision) { crate::clear::FAST_POLL } else { interval };
        match (game, &mut followed) {
            (Some(game), Some(followed)) => on_change(Some(followed.answer(game))),
            // A game already over starts nothing: Crit has reported its end, or opened on its end screen.
            (Some(game), None) if game.won.is_none() => {
                tracing::info!("game: following a game {:.0}s in", game.game_time);
                on_change(Some(followed.insert(Followed::new()).answer(game)));
            }
            (Some(_), None) => throttle.warn("game: a game already over answers; not following it"),
            (None, Some(gone)) => {
                if let Some(end) = has_ended(gone, &client, interval, silence).await {
                    tracing::info!("game: ended, as {end}");
                    followed = None;
                    on_change(None);
                }
            }
            (None, None) => {}
        }
        tokio::time::sleep(wait).await;
    }
}

/// What says a followed game has ended.
#[derive(Debug, thiserror::Error)]
enum End {
    #[error("the game said it was over")]
    Said,
    #[error("the client's gameflow is {0:?}")]
    Client(Phase),
    #[error("it has not answered for a while and the client cannot be asked")]
    Silent,
}

/// Whether `game`, which has just failed to answer, has ended, and what says so: it had said it was
/// over, the client says it no longer runs, or the client cannot be asked within `wait` and the
/// game has not answered for `silence`.
async fn has_ended<C: Future<Output = Option<Rest>>>(
    game: &Followed,
    client: impl Fn() -> C,
    wait: Duration,
    silence: Duration,
) -> Option<End> {
    if game.over {
        return Some(End::Said);
    }
    let phase = tokio::time::timeout(wait, async { lobby::phase(&client().await?).await.ok() }).await.ok().flatten();
    match phase {
        Some(Phase::InGame) => None,
        Some(phase) => Some(End::Client(phase)),
        None => (game.answered.elapsed() >= silence).then_some(End::Silent),
    }
}

/// Why the game gave no snapshot. Never holds the payload or a player's name.
#[derive(Debug, PartialEq, thiserror::Error)]
enum Failure {
    #[error("live client: connection refused")]
    Refused,
    #[error("live client: timed out")]
    TimedOut,
    #[error("live client: could not connect: {0}")]
    Connect(String),
    #[error("live client: HTTP {0}")]
    Status(u16),
    #[error("live client: unreadable answer: {0}")]
    Body(String),
    #[error("live client: unreadable snapshot: {0}")]
    Snapshot(ParseError),
}

impl From<reqwest::Error> for Failure {
    fn from(error: reqwest::Error) -> Self {
        if error.is_timeout() {
            return Self::TimedOut;
        }
        let mut cause: &dyn std::error::Error = &error;
        while let Some(source) = cause.source() {
            if source
                .downcast_ref::<std::io::Error>()
                .is_some_and(|e| e.kind() == std::io::ErrorKind::ConnectionRefused)
            {
                return Self::Refused;
            }
            cause = source;
        }
        if error.is_decode() || error.is_body() {
            Self::Body(cause.to_string())
        } else {
            Self::Connect(cause.to_string())
        }
    }
}

async fn poll(http: &reqwest::Client, url: &str) -> Result<Snapshot, Failure> {
    let response = http.get(url).send().await?;
    let status = response.status();
    if !status.is_success() {
        return Err(Failure::Status(status.as_u16()));
    }
    live::read(&response.json().await?).map_err(Failure::Snapshot)
}

#[cfg(test)]
mod tests {
    use serde_json::Value;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    /// How often the tests ask the game, and so how long it may take to answer.
    const EVERY: Duration = Duration::from_millis(50);
    /// Slower than the game or the client may be to answer.
    const SLOW: Duration = Duration::from_millis(200);
    /// Shorter than one poll's wait, so any silence lasts longer.
    const BRIEF: Duration = Duration::from_millis(20);
    /// No game in these tests stays silent this long.
    const NEVER: Duration = Duration::from_hours(1);

    fn fixture(name: &str) -> Value {
        let path = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    fn answer(body: &Value) -> ResponseTemplate {
        ResponseTemplate::new(200).set_body_json(body)
    }

    fn silent() -> ResponseTemplate {
        ResponseTemplate::new(404)
    }

    /// Plays `responses` in order, one per poll, then answers 404 like a game that has gone.
    async fn game(responses: Vec<ResponseTemplate>) -> MockServer {
        let server = MockServer::start().await;
        for response in responses {
            Mock::given(method("GET")).respond_with(response).up_to_n_times(1).mount(&server).await;
        }
        Mock::given(method("GET")).respond_with(silent()).mount(&server).await;
        server
    }

    /// A League client whose gameflow answers with `phase`.
    async fn client(phase: ResponseTemplate) -> MockServer {
        let server = MockServer::start().await;
        Mock::given(path("/lol-gameflow/v1/gameflow-phase")).respond_with(phase).mount(&server).await;
        server
    }

    fn in_phase(phase: &str) -> ResponseTemplate {
        ResponseTemplate::new(200).set_body_json(phase)
    }

    /// What `read` finds in each snapshot reported until `game` has been polled `polls` times, with
    /// `client` to ask, if any, and `silence` before a game the client cannot speak for is over.
    async fn reported<T: Send + 'static>(
        game: &MockServer,
        polls: usize,
        client: Option<&MockServer>,
        silence: Duration,
        read: fn(LiveGame) -> T,
    ) -> Vec<Option<T>> {
        let rest = client.map(|c| Rest::new(c.uri(), "Basic x".into()).unwrap());
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let task = tokio::spawn(watch(
            game.uri(),
            EVERY,
            silence,
            move || std::future::ready(rest.clone()),
            move |g| {
                let _ = tx.send(g.map(read));
            },
        ));
        while game.received_requests().await.unwrap().len() < polls {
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
    async fn reports_the_game_while_it_runs_and_its_end_once_the_game_says_so() {
        let ended = fixture("ended");
        let server = game(vec![
            silent(), // loading screen
            answer(&fixture("early")),
            answer(&fixture("mid")),
            answer(&ended), // the end screen
            silent(),
            answer(&ended), // the end screen a moment longer
        ])
        .await;

        let seen = reported(&server, 8, None, NEVER, |g| g.level).await;

        assert_eq!(seen, [Some(1), Some(7), Some(16), None], "at its first silence, and once");
    }

    #[tokio::test]
    async fn a_slow_or_failed_poll_mid_game_does_not_end_it() {
        let server = game(vec![
            answer(&fixture("early")),
            answer(&fixture("early")).set_delay(SLOW),
            silent(),
            answer(&fixture("mid")),
        ])
        .await;

        let seen = reported(&server, 6, None, NEVER, |g| g.level).await;

        assert_eq!(seen, [Some(1), Some(7)], "the game goes on through a poll that times out and one that fails");
    }

    #[tokio::test]
    async fn a_game_silent_too_long_ends_once_when_the_client_cannot_be_asked() {
        let slow = client(in_phase("InProgress").set_delay(SLOW)).await;

        for (client, why) in [(None, "no client"), (Some(&slow), "a client too slow to answer")] {
            let server = game(vec![answer(&fixture("early"))]).await;

            let seen = reported(&server, 5, client, BRIEF, |g| g.level).await;

            assert_eq!(seen, [Some(1), None], "{why}");
        }
    }

    #[tokio::test]
    async fn a_silent_game_ends_when_the_client_says_and_goes_on_while_it_runs_or_reconnects() {
        for (phase, ended) in
            [("InProgress", false), ("Reconnect", false), ("WaitingForStats", true), ("EndOfGame", true)]
        {
            let server = game(vec![answer(&fixture("early"))]).await;
            let client = client(in_phase(phase)).await;

            let seen = reported(&server, 5, Some(&client), BRIEF, |g| g.level).await;

            let expected: &[_] = if ended { &[Some(1), None] } else { &[Some(1)] };
            assert_eq!(seen, expected, "{phase}");
        }
    }

    #[tokio::test]
    async fn says_nothing_when_no_game_runs() {
        assert_eq!(reported(&game(vec![]).await, 4, None, BRIEF, |g| g.level).await, []);
    }

    #[tokio::test]
    async fn says_why_the_game_gave_no_snapshot() {
        let http = reqwest::Client::builder().timeout(EVERY).build().unwrap();
        let failure = async |responses| poll(&http, &game(responses).await.uri()).await.unwrap_err();
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let mut broken = fixture("early");
        broken["allPlayers"][3]["team"] = 100.into();
        let plain = game(vec![]).await;

        // Windows retries a connection to a closed port for about two seconds before it reports
        // the refusal, so that case gets a client that waits longer than a poll does.
        let patient = reqwest::Client::builder().timeout(Duration::from_secs(10)).build().unwrap();
        assert_eq!(poll(&patient, &format!("http://{closed}")).await.unwrap_err(), Failure::Refused);
        assert_eq!(failure(vec![answer(&fixture("early")).set_delay(SLOW)]).await, Failure::TimedOut);
        assert_eq!(failure(vec![silent()]).await, Failure::Status(404));
        let unreadable = failure(vec![ResponseTemplate::new(200).set_body_string("{")]).await;
        assert!(matches!(unreadable, Failure::Body(_)), "{unreadable}");
        assert_eq!(
            failure(vec![answer(&broken)]).await.to_string(),
            "live client: unreadable snapshot: allPlayers[3].team: invalid type: integer `100`, expected a string"
        );
        let tls = poll(&http, &plain.uri().replace("http:", "https:")).await.unwrap_err();
        assert!(matches!(tls, Failure::Connect(_)), "{tls}");
    }

    #[tokio::test]
    async fn reports_the_players_own_champion_through_a_possession_and_a_reconnect_and_afresh_each_game() {
        let possessed = fixture("possessed");
        let mut before = possessed.clone();
        let me =
            before["allPlayers"].as_array_mut().unwrap().iter_mut().find(|p| p["riotId"] == "Myself#CRIT").unwrap();
        me["rawChampionName"] = "game_character_displayname_Viego".into();
        let named = |champion: &str| Some(champion.to_owned());

        for (phase, expected) in [
            ("Reconnect", vec![named("Viego"), named("Viego"), named("Viego")]),
            ("EndOfGame", vec![named("Viego"), named("Viego"), None, named("Brand"), None]),
        ] {
            let server =
                game(vec![answer(&before), answer(&possessed), silent(), silent(), silent(), answer(&possessed)]).await;
            let client = client(in_phase(phase)).await;

            let seen = reported(&server, 9, Some(&client), BRIEF, |g| g.champion).await;

            assert_eq!(seen, expected, "{phase}");
        }
    }
}

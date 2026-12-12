//! One click on Watch from or Make highlight clips, through to its end: the game's Replay API
//! turned on, the replay downloaded when the client lacks it, opened, then played from the moment
//! or filmed. Each step goes to the window as it comes.

use std::path::{Path, PathBuf};
use std::time::Duration;

use lcu::director::Shot;
use lcu::import::Rest;
use lcu::replay::{Opened, Wait};
use serde::Serialize;

use crate::Error;

/// How long a download may take, and how often the client is asked about it.
const DOWNLOAD: Wait = Wait { every: Duration::from_secs(1), up_to: Duration::from_mins(3) };
/// How long the replay may take to load, and how often it is asked.
const LOAD: Wait = Wait { every: Duration::from_secs(2), up_to: Duration::from_mins(3) };

/// Where one click stands, sent to the window as it moves on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "step", rename_all = "snake_case")]
pub enum Step {
    /// The client is downloading the replay.
    Downloading,
    /// The replay is starting.
    Opening,
    /// The video files filmed so far, of `total`.
    Filming { made: Vec<String>, total: usize },
}

/// The game's replays, as Crit reaches them.
#[derive(Debug)]
pub struct Replays {
    http: reqwest::Client,
    /// The Replay API.
    api: String,
    /// League's `Config` folder.
    config: PathBuf,
    download: Wait,
    load: Wait,
}

impl Replays {
    /// The replays of the League install that holds the client's lockfile.
    pub fn of_the_game() -> Result<Self, Error> {
        // The game presents Riot's self-signed certificate, on 127.0.0.1 only.
        let http = reqwest::Client::builder().danger_accept_invalid_certs(true).build()?;
        let config = crate::hud::config_dir(&lcu::client::lockfile_path());
        Ok(Self { http, api: lcu::replay::REPLAY_API_URL.to_owned(), config, download: DOWNLOAD, load: LOAD })
    }

    /// Turns the Replay API on, which the game reads as the replay starts, then opens the replay
    /// of `game_id`, downloading it first when the client lacks it. Never while a game runs.
    async fn open(&self, rest: &Rest, game_id: u64, send: &impl Fn(Step)) -> Result<Opened, Error> {
        if lcu::lobby::phase(rest).await? == lcu::lobby::Phase::InGame {
            return Err(Error::InGame);
        }
        // Through the client's settings, which it writes over the file with, and in the file itself.
        let through_client = lcu::replay::enable_api(rest).await;
        let in_file = crate::game_cfg::enable_replay_api(&self.config).await;
        tracing::info!(
            "replay of a game: replay API turned on through the client: {through_client}, in game.cfg: {}",
            in_file.as_ref().map_or_else(ToString::to_string, |()| "yes".to_owned())
        );
        if !through_client {
            in_file.map_err(Error::ReplayApi)?;
        }
        let opened = lcu::replay::open(rest, game_id, self.download, || send(Step::Downloading)).await?;
        if opened == Opened::Watching {
            send(Step::Opening);
        } else {
            let state = lcu::replay::state(rest, game_id).await.ok().flatten();
            tracing::warn!("replay unavailable: the client's state for it is {state:?}");
        }
        Ok(opened)
    }

    /// Opens the replay of `game_id` and plays it from `seconds`.
    pub async fn watch(&self, rest: &Rest, game_id: u64, seconds: u32, send: impl Fn(Step)) -> Result<Opened, Error> {
        let opened = self.open(rest, game_id, &send).await?;
        if opened == Opened::Watching {
            let moved = lcu::replay::seek(&self.http, &self.api, seconds, self.load).await;
            tracing::info!("replay asked to play from {seconds} s: {moved:?}");
            moved?;
        }
        Ok(opened)
    }

    /// Opens the replay of `game_id` and films each shot to a video file of its own in `folder`.
    pub async fn film(
        &self,
        rest: &Rest,
        game_id: u64,
        shots: &[Shot],
        folder: &Path,
        send: impl Fn(Step),
    ) -> Result<Opened, Error> {
        let opened = self.open(rest, game_id, &send).await?;
        let Some(first) = shots.first().filter(|_| opened == Opened::Watching) else { return Ok(opened) };
        #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a shot starts within the game")]
        let start = first.window().0 as u32;
        let moved = lcu::replay::seek(&self.http, &self.api, start, self.load).await;
        tracing::info!("replay asked to play from {start} s before filming: {moved:?}");
        moved?;
        let mut made = Vec::new();
        send(Step::Filming { made: made.clone(), total: shots.len() });
        for (i, shot) in shots.iter().enumerate() {
            let path = folder.join(format!("{game_id}-{}.webm", i + 1)).to_string_lossy().into_owned();
            let filmed = lcu::director::film(&self.http, &self.api, shot, &path).await;
            tracing::info!("clip {} of {}: {filmed:?}", i + 1, shots.len());
            filmed?;
            made.push(path);
            send(Step::Filming { made: made.clone(), total: shots.len() });
        }
        Ok(opened)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use serde_json::json;
    use wiremock::matchers::{method, path, path_regex};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    const QUICK: Wait = Wait { every: Duration::from_millis(5), up_to: Duration::from_millis(300) };
    const CFG: &str = "[General]\r\nWindowMode=2\r\n[HUD]\r\nGlobalScale=0.5\r\n";

    /// The client in `phase`, whose replay of game 42 needs downloading first.
    async fn client(phase: &str) -> (MockServer, Rest) {
        let server = MockServer::start().await;
        Mock::given(path("/lol-gameflow/v1/gameflow-phase"))
            .respond_with(ResponseTemplate::new(200).set_body_json(phase))
            .mount(&server)
            .await;
        for state in ["download", "downloading"] {
            Mock::given(path("/lol-replays/v1/metadata/42"))
                .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameId": 42, "state": state })))
                .up_to_n_times(1)
                .mount(&server)
                .await;
        }
        Mock::given(path("/lol-replays/v1/metadata/42"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "gameId": 42, "state": "watch" })))
            .mount(&server)
            .await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(204)).mount(&server).await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        (server, rest)
    }

    /// The Replay API of a replay that loads, stands at the start until moved, then at `time`, and
    /// records at once.
    async fn game(time: f64) -> MockServer {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/replay/playback"))
            .respond_with(ResponseTemplate::new(404))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/replay/playback"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "time": 0.0, "seeking": false })))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/replay/playback"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "time": time, "seeking": false })))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/replay/recording"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "recording": false })))
            .mount(&server)
            .await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(200)).mount(&server).await;
        server
    }

    fn replays(api: &MockServer, name: &str) -> Replays {
        let config = std::env::temp_dir().join(format!("crit-replays-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&config);
        std::fs::create_dir_all(&config).unwrap();
        std::fs::write(config.join("game.cfg"), CFG).unwrap();
        Replays {
            http: reqwest::Client::new(),
            api: format!("{}/replay", api.uri()),
            config,
            download: QUICK,
            load: QUICK,
        }
    }

    async fn posted(server: &MockServer) -> Vec<String> {
        let requests = server.received_requests().await.unwrap();
        requests.iter().filter(|r| r.method.as_str() == "POST").map(|r| r.url.path().to_owned()).collect()
    }

    #[tokio::test]
    async fn one_click_turns_the_api_on_downloads_opens_and_plays_from_the_moment() {
        let (lcu, rest) = client("EndOfGame").await;
        let api = game(390.5).await;
        let replays = replays(&api, "watch");
        let steps = Mutex::new(Vec::new());

        let opened = replays.watch(&rest, 42, 390, |s| steps.lock().unwrap().push(s)).await.unwrap();

        assert_eq!(opened, Opened::Watching);
        assert_eq!(steps.into_inner().unwrap(), [Step::Downloading, Step::Opening]);
        assert_eq!(posted(&lcu).await, ["/lol-replays/v1/rofls/42/download", "/lol-replays/v1/rofls/42/watch"]);
        let cfg = std::fs::read_to_string(replays.config.join("game.cfg")).unwrap();
        assert_eq!(cfg, "[General]\r\nEnableReplayApi=1\r\nWindowMode=2\r\n[HUD]\r\nGlobalScale=0.5\r\n");
        assert_eq!(posted(&api).await, ["/replay/playback"], "moved to the moment once loaded");
        std::fs::remove_dir_all(&replays.config).unwrap();
    }

    #[tokio::test]
    async fn nothing_is_touched_while_a_game_runs() {
        let (lcu, rest) = client("InProgress").await;
        let api = game(0.0).await;
        let replays = replays(&api, "in-game");

        let refused = replays.watch(&rest, 42, 390, |_| {}).await;

        assert!(matches!(refused, Err(Error::InGame)), "{refused:?}");
        assert_eq!(std::fs::read_to_string(replays.config.join("game.cfg")).unwrap(), CFG);
        assert_eq!(posted(&lcu).await, Vec::<String>::new());
        std::fs::remove_dir_all(&replays.config).unwrap();
    }

    #[tokio::test]
    async fn the_replay_api_failing_is_said_plainly() {
        let (_lcu, rest) = client("None").await;
        let off = MockServer::start().await;
        let replays = replays(&off, "off");
        let failed = replays.watch(&rest, 42, 390, |_| {}).await.unwrap_err();
        assert_eq!(failed.to_string(), "the game started with its replay API off; close the replay and try again");

        let unwritable = Replays { config: replays.config.join("missing"), ..replays };
        let failed = unwritable.watch(&rest, 42, 390, |_| {}).await.unwrap_err();
        assert!(failed.to_string().starts_with("could not turn on the game's replay API: "), "{failed}");
        std::fs::remove_dir_all(unwritable.config.parent().unwrap()).unwrap();
    }

    #[tokio::test]
    async fn films_each_shot_once_the_replay_has_loaded() {
        let (_lcu, rest) = client("EndOfGame").await;
        let api = game(592.0).await;
        let replays = replays(&api, "film");
        let shot = |from: f64| Shot { from, to: from + 2.0, focus: lcu::director::Focus::Player("Myself".into()) };
        let steps = Mutex::new(Vec::new());

        let (folder, shots) = (Path::new("C:/Videos/Crit"), [shot(600.0), shot(900.0)]);
        let opened = replays.film(&rest, 42, &shots, folder, |s| steps.lock().unwrap().push(s)).await.unwrap();

        assert_eq!(opened, Opened::Watching);
        let clip = |n: u8| folder.join(format!("42-{n}.webm")).to_string_lossy().into_owned();
        assert_eq!(
            steps.into_inner().unwrap(),
            [
                Step::Downloading,
                Step::Opening,
                Step::Filming { made: vec![], total: 2 },
                Step::Filming { made: vec![clip(1)], total: 2 },
                Step::Filming { made: vec![clip(1), clip(2)], total: 2 },
            ]
        );
        let recordings = api.received_requests().await.unwrap();
        let recorded = recordings.iter().filter(|r| r.method.as_str() == "POST" && r.url.path() == "/replay/recording");
        assert_eq!(recorded.count(), 2);
        std::fs::remove_dir_all(&replays.config).unwrap();
    }

    #[tokio::test]
    async fn an_unavailable_replay_is_neither_watched_nor_filmed() {
        let server = MockServer::start().await;
        Mock::given(path("/lol-gameflow/v1/gameflow-phase"))
            .respond_with(ResponseTemplate::new(200).set_body_json("None"))
            .mount(&server)
            .await;
        Mock::given(path_regex("^/lol-replays/v1/metadata/"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "state": "missingOrExpired" })))
            .mount(&server)
            .await;
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        let api = game(0.0).await;
        let replays = replays(&api, "gone");
        let shots = [Shot { from: 600.0, to: 600.0, focus: lcu::director::Focus::Spot { x: 0, y: 0 } }];

        assert_eq!(replays.watch(&rest, 42, 390, |_| {}).await.unwrap(), Opened::Unavailable);
        assert_eq!(replays.film(&rest, 42, &shots, Path::new("x"), |_| {}).await.unwrap(), Opened::Unavailable);
        assert_eq!(api.received_requests().await.unwrap().len(), 0);
        std::fs::remove_dir_all(&replays.config).unwrap();
    }
}

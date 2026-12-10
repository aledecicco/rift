//! Films a replay's moments with the game's own recorder, through the Replay API: a sequence
//! that slows time around the moment, with the camera closing in on where it happened or riding
//! along with the player, recorded to a video file.
//!
//! The Replay API's sequence, render and recording endpoints are documented by Riot
//! (<https://developer.riotgames.com/docs/lol#game-client-api_replay-api>), which leaves the
//! render fields to the spec the game serves; `cameraAttached` is as Riot's League Director sets
//! it, and `selectionName` as other Replay API clients read it. None of it has yet been run
//! against a game.

use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};

/// Seconds filmed before a moment starts, and after it ends.
pub const LEAD_IN: f64 = 8.0;
pub const FOLLOW_THROUGH: f64 = 4.0;
/// How slow the slow motion is, and for how long around the moment's start.
const SLOW: f64 = 0.35;
const SLOW_SPAN: f64 = 1.5;
/// How high the camera starts over the spot, and how close it ends, in game units.
const HIGH: f64 = 2200.0;
const CLOSE: f64 = 900.0;
/// How long a clip may take to record before Rift gives up on it.
const RECORD_TIMEOUT: Duration = Duration::from_secs(180);

/// A stretch of the game worth a clip, and what the camera films.
#[derive(Debug, Clone, PartialEq)]
pub struct Shot {
    /// Seconds into the game.
    pub from: f64,
    pub to: f64,
    pub focus: Focus,
}

/// What the camera films.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Focus {
    /// A spot on the map, as match-v5 gives it: the camera sinks over it.
    Spot { x: i32, y: i32 },
    /// A player, by the name the game gives them: the camera is attached to them and follows.
    Player(String),
}

impl Shot {
    /// Where the recording starts and ends.
    #[must_use]
    pub fn window(&self) -> (f64, f64) {
        ((self.from - LEAD_IN).max(0.0), self.to + FOLLOW_THROUGH)
    }

    /// The time and camera keyframes the director films this shot with: normal speed until just
    /// before the moment, slow motion through its start, then normal again. Over a spot, the
    /// camera starts high over it and sinks and closes in while time is slow; on a player, the
    /// attached camera follows them and takes no keyframes.
    #[must_use]
    pub fn sequence(&self) -> Value {
        let (start, end) = self.window();
        let (slow_from, slow_to) = (self.from - SLOW_SPAN, self.from + SLOW_SPAN);
        let key = |time: f64, value: Value| json!({ "time": time, "value": value, "blend": "smoothStep" });
        let mut sequence = json!({
            "playbackSpeed": [key(start, json!(1.0)), key(slow_from, json!(1.0)), key(self.from, json!(SLOW)), key(slow_to, json!(1.0)), key(end, json!(1.0))],
        });
        if let Focus::Spot { x, y } = self.focus {
            let (x, z) = (f64::from(x), f64::from(y));
            let camera = |height: f64, back: f64| json!({ "x": x, "y": height, "z": z - back });
            sequence["cameraPosition"] = json!([
                key(start, camera(HIGH, HIGH)),
                key(slow_from, camera(HIGH, HIGH)),
                key(slow_to, camera(CLOSE, CLOSE)),
                key(end, camera(CLOSE * 1.3, CLOSE * 1.3))
            ]);
            sequence["cameraRotation"] = json!([
                key(start, json!({ "x": 45.0, "y": 0.0, "z": 0.0 })),
                key(end, json!({ "x": 45.0, "y": 0.0, "z": 0.0 }))
            ]);
        }
        sequence
    }

    /// How the game draws the shot: without its interface, the camera free over a spot or
    /// attached to the player.
    fn render(&self) -> Value {
        match &self.focus {
            Focus::Spot { .. } => json!({ "interfaceAll": false, "selectionName": "", "cameraAttached": false }),
            Focus::Player(name) => json!({ "interfaceAll": false, "selectionName": name, "cameraAttached": true }),
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("replay API: {0}")]
    Api(#[from] reqwest::Error),
    #[error("the game took too long to record the clip")]
    TimedOut,
}

#[derive(Deserialize)]
struct Recording {
    recording: bool,
}

/// Films `shot` to the video file at `path`, and waits until the game has written it.
///
/// # Errors
/// While no replay runs, when the Replay API is off, or when recording takes too long.
pub async fn film(http: &reqwest::Client, base_url: &str, shot: &Shot, path: &str) -> Result<(), Error> {
    let (start, end) = shot.window();
    post(http, &format!("{base_url}/render"), &shot.render()).await?;
    post(http, &format!("{base_url}/sequence"), &shot.sequence()).await?;
    post(
        http,
        &format!("{base_url}/recording"),
        &json!({
            "recording": true,
            "path": path,
            "codec": "webm",
            "startTime": start,
            "endTime": end,
            "framesPerSecond": 60,
            "enforceFrameRate": true,
            "lossless": false,
            "replaySpeed": 1.0,
        }),
    )
    .await?;
    post(http, &format!("{base_url}/playback"), &json!({ "time": start, "paused": false })).await?;
    let waited = tokio::time::timeout(RECORD_TIMEOUT, async {
        loop {
            tokio::time::sleep(Duration::from_millis(500)).await;
            let state: Recording =
                http.get(format!("{base_url}/recording")).send().await?.error_for_status()?.json().await?;
            if !state.recording {
                return Ok::<(), reqwest::Error>(());
            }
        }
    })
    .await;
    // The camera and interface go back to normal whatever happened.
    post(http, &format!("{base_url}/sequence"), &json!({})).await?;
    post(http, &format!("{base_url}/render"), &json!({ "interfaceAll": true, "cameraAttached": false })).await?;
    waited.map_err(|_| Error::TimedOut)?.map_err(Error::from)
}

async fn post(http: &reqwest::Client, url: &str, body: &Value) -> Result<(), reqwest::Error> {
    http.post(url).json(body).send().await?.error_for_status()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use wiremock::matchers::{body_partial_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    const SHOT: Shot = Shot { from: 600.0, to: 604.0, focus: Focus::Spot { x: 7000, y: 7400 } };

    fn on_player() -> Shot {
        Shot { focus: Focus::Player("Myself".into()), ..SHOT }
    }

    #[test]
    fn films_from_before_the_moment_to_just_after_it() {
        assert_eq!(SHOT.window(), (592.0, 608.0));
        assert_eq!(Shot { from: 3.0, ..SHOT }.window().0, 0.0, "not before the game");
    }

    #[test]
    fn slows_time_and_closes_in_around_the_moment() {
        let sequence = SHOT.sequence();
        let speeds: Vec<(f64, f64)> = sequence["playbackSpeed"]
            .as_array()
            .unwrap()
            .iter()
            .map(|k| (k["time"].as_f64().unwrap(), k["value"].as_f64().unwrap()))
            .collect();
        assert_eq!(speeds, [(592.0, 1.0), (598.5, 1.0), (600.0, SLOW), (601.5, 1.0), (608.0, 1.0)]);
        let heights: Vec<f64> =
            sequence["cameraPosition"].as_array().unwrap().iter().map(|k| k["value"]["y"].as_f64().unwrap()).collect();
        assert!(heights[0] > heights[2], "lower once the moment comes: {heights:?}");
        assert_eq!(sequence["cameraPosition"][2]["value"]["x"], 7000.0);
    }

    #[test]
    fn on_a_player_slows_time_the_same_and_leaves_the_camera_to_follow_them() {
        let (spot, player) = (SHOT.sequence(), on_player().sequence());
        assert_eq!(player["playbackSpeed"], spot["playbackSpeed"]);
        assert_eq!(player.as_object().unwrap().len(), 1, "no camera keyframes: {player}");
    }

    #[tokio::test]
    async fn records_the_window_then_puts_the_camera_back() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/replay/recording"))
            .and(body_partial_json(
                json!({ "recording": true, "startTime": 592.0, "endTime": 608.0, "path": "C:/clip.webm" }),
            ))
            .respond_with(ResponseTemplate::new(200))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/replay/recording"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "recording": true })))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/replay/recording"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "recording": false })))
            .mount(&server)
            .await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(200)).mount(&server).await;

        film(&reqwest::Client::new(), &format!("{}/replay", server.uri()), &SHOT, "C:/clip.webm").await.unwrap();

        let posted: Vec<String> = server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .filter(|r| r.method.as_str() == "POST")
            .map(|r| r.url.path().trim_start_matches("/replay/").to_owned())
            .collect();
        assert_eq!(posted, ["render", "sequence", "recording", "playback", "sequence", "render"]);
    }

    #[tokio::test]
    async fn attaches_the_camera_to_the_player_for_the_shot_then_lets_go() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/replay/recording"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "recording": false })))
            .mount(&server)
            .await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(200)).mount(&server).await;

        film(&reqwest::Client::new(), &format!("{}/replay", server.uri()), &on_player(), "C:/clip.webm").await.unwrap();

        let renders: Vec<Value> = server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .filter(|r| r.method.as_str() == "POST" && r.url.path() == "/replay/render")
            .map(|r| serde_json::from_slice(&r.body).unwrap())
            .collect();
        assert_eq!(
            renders,
            [
                json!({ "interfaceAll": false, "selectionName": "Myself", "cameraAttached": true }),
                json!({ "interfaceAll": true, "cameraAttached": false }),
            ]
        );
    }

    #[tokio::test]
    async fn fails_without_a_replay() {
        let server = MockServer::start().await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        assert!(film(&reqwest::Client::new(), &server.uri(), &SHOT, "x.webm").await.is_err());
    }
}

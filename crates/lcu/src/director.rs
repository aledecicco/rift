//! Films a replay's moments with the game's own recorder, through the Replay API: a camera
//! sequence that slows time around the moment and closes in on it, recorded to a video file.
//!
//! The Replay API's sequence, render and recording endpoints are documented by Riot, but this
//! has not yet been run against a game.

use std::time::Duration;

use serde::{Deserialize, Serialize};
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

/// A stretch of the game worth a clip, where it happened on the map.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Shot {
    /// Seconds into the game.
    pub from: f64,
    pub to: f64,
    /// Map position, as match-v5 gives it.
    pub x: i32,
    pub y: i32,
}

impl Shot {
    /// Where the recording starts and ends.
    #[must_use]
    pub fn window(&self) -> (f64, f64) {
        ((self.from - LEAD_IN).max(0.0), self.to + FOLLOW_THROUGH)
    }

    /// The camera and time keyframes the director films this shot with: normal speed until just
    /// before the moment, slow motion through its start, then normal again; the camera high over
    /// the spot, sinking and closing in while time is slow.
    #[must_use]
    pub fn sequence(&self) -> Value {
        let (start, end) = self.window();
        let (x, z) = (f64::from(self.x), f64::from(self.y));
        let (slow_from, slow_to) = (self.from - SLOW_SPAN, self.from + SLOW_SPAN);
        let key = |time: f64, value: Value| json!({ "time": time, "value": value, "blend": "smoothStep" });
        let camera = |height: f64, back: f64| json!({ "x": x, "y": height, "z": z - back });
        json!({
            "playbackSpeed": [key(start, json!(1.0)), key(slow_from, json!(1.0)), key(self.from, json!(SLOW)), key(slow_to, json!(1.0)), key(end, json!(1.0))],
            "cameraPosition": [key(start, camera(HIGH, HIGH)), key(slow_from, camera(HIGH, HIGH)), key(slow_to, camera(CLOSE, CLOSE)), key(end, camera(CLOSE * 1.3, CLOSE * 1.3))],
            "cameraRotation": [key(start, json!({ "x": 45.0, "y": 0.0, "z": 0.0 })), key(end, json!({ "x": 45.0, "y": 0.0, "z": 0.0 }))],
        })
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
    post(http, &format!("{base_url}/render"), &json!({ "interfaceAll": false, "selectionName": "" })).await?;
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
    post(http, &format!("{base_url}/render"), &json!({ "interfaceAll": true })).await?;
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

    const SHOT: Shot = Shot { from: 600.0, to: 604.0, x: 7000, y: 7400 };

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
    async fn fails_without_a_replay() {
        let server = MockServer::start().await;
        Mock::given(method("POST")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        assert!(film(&reqwest::Client::new(), &server.uri(), &SHOT, "x.webm").await.is_err());
    }
}

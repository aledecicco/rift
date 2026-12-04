//! The LCU pushes every state change over a WAMP 1 WebSocket.
//! Subscribing to `OnJsonApiEvent` delivers all of them as `[8, "OnJsonApiEvent", {data, eventType, uri}]`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const EVENT: u8 = 8;
const TOPIC: &str = "OnJsonApiEvent";

/// The message that subscribes to every LCU event.
#[must_use]
pub fn subscribe_all() -> String {
    format!("[5,\"{TOPIC}\"]")
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LcuEvent {
    pub uri: String,
    /// `Create`, `Update` or `Delete`.
    pub event_type: String,
    pub data: Value,
}

/// Returns the event in a WebSocket text frame, or `None` for anything else the client sends.
#[must_use]
pub fn parse_event(frame: &str) -> Option<LcuEvent> {
    let (opcode, topic, event): (u8, String, LcuEvent) = serde_json::from_str(frame).ok()?;
    (opcode == EVENT && topic == TOPIC).then_some(event)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn subscribes_to_all_events() {
        assert_eq!(subscribe_all(), r#"[5,"OnJsonApiEvent"]"#);
    }

    #[test]
    fn parses_an_event_frame() {
        let frame = r#"[8,"OnJsonApiEvent",{"data":"ChampSelect","eventType":"Update","uri":"/lol-gameflow/v1/gameflow-phase"}]"#;
        assert_eq!(
            parse_event(frame),
            Some(LcuEvent {
                uri: "/lol-gameflow/v1/gameflow-phase".into(),
                event_type: "Update".into(),
                data: json!("ChampSelect"),
            })
        );
    }

    #[test]
    fn ignores_other_frames() {
        assert_eq!(parse_event(""), None);
        assert_eq!(parse_event(r#"[0,"session-id",1,"Riot"]"#), None);
        assert_eq!(parse_event(r#"[8,"OtherTopic",{"data":1,"eventType":"Update","uri":"/x"}]"#), None);
    }
}

//! Replaces player identities with stable placeholders, so recordings can be committed to a public repo.

use std::collections::HashMap;

use serde_json::Value;

/// Keys whose values identify a real player, or open their post-game chat, in LCU and Live Client
/// payloads.
const IDENTIFYING_KEYS: &[&str] = &[
    "accountId",
    "Acer",
    "Assisters",
    "currentAccountId",
    "gameName",
    "internalName",
    "jwt",
    "KillerName",
    "matchHistoryUri",
    "multiUserChatPassword",
    "obfuscatedPuuid",
    "obfuscatedSummonerId",
    "playerId",
    "profileIcon",
    "profileIconId",
    "puuid",
    "Recipient",
    "riotId",
    "riotIdGameName",
    "riotIdTagLine",
    "summonerId",
    "summonerInternalName",
    "summonerName",
    "tagLine",
    "VictimName",
];

/// Maps each real value to the same placeholder everywhere, so references between payloads still line up.
#[derive(Debug, Default)]
pub struct Redactor {
    seen: HashMap<String, usize>,
}

impl Redactor {
    pub fn redact(&mut self, value: &mut Value) {
        match value {
            Value::Object(map) => {
                for (key, child) in map.iter_mut() {
                    if IDENTIFYING_KEYS.contains(&key.as_str()) {
                        match child {
                            Value::Array(names) => names.iter_mut().for_each(|name| self.replace(name)),
                            _ => self.replace(child),
                        }
                    } else {
                        self.redact(child);
                    }
                }
            }
            Value::Array(items) => items.iter_mut().for_each(|item| self.redact(item)),
            _ => {}
        }
    }

    fn replace(&mut self, value: &mut Value) {
        let original = match value {
            Value::String(s) if s.is_empty() => return,
            Value::String(s) => s.clone(),
            Value::Number(n) if n.as_u64() == Some(0) => return,
            Value::Number(n) => n.to_string(),
            _ => return,
        };
        let next = self.seen.len() + 1;
        let id = *self.seen.entry(original).or_insert(next);
        *value = match value {
            Value::Number(_) => Value::from(id),
            _ => Value::from(format!("player-{id}")),
        };
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn replaces_identities_consistently_across_payloads() {
        let mut redactor = Redactor::default();
        let mut session = json!({
            "myTeam": [
                { "puuid": "real-puuid-a", "summonerId": 123_456, "championId": 103, "gameName": "Faker" },
                { "puuid": "", "summonerId": 0, "championId": 62, "nameVisibilityType": "HIDDEN" }
            ]
        });
        let mut later = json!({ "allPlayers": [{ "riotIdGameName": "Faker", "level": 3 }] });

        redactor.redact(&mut session);
        redactor.redact(&mut later);

        assert_eq!(
            session,
            json!({
                "myTeam": [
                    { "puuid": "player-2", "summonerId": 3, "championId": 103, "gameName": "player-1" },
                    { "puuid": "", "summonerId": 0, "championId": 62, "nameVisibilityType": "HIDDEN" }
                ]
            })
        );
        assert_eq!(later, json!({ "allPlayers": [{ "riotIdGameName": "player-1", "level": 3 }] }));
    }

    #[test]
    fn kill_events_name_the_same_placeholders_as_the_scoreboard() {
        let mut redactor = Redactor::default();
        let mut game = json!({
            "allPlayers": [{ "riotIdGameName": "Faker" }, { "riotIdGameName": "Keria" }],
            "events": { "Events": [
                { "EventName": "ChampionKill", "KillerName": "Faker", "VictimName": "Keria", "Assisters": ["Keria", "Zeus"] },
                { "EventName": "FirstBlood", "Recipient": "Faker" },
                { "EventName": "Ace", "Acer": "Oner", "AcingTeam": "CHAOS" }
            ] }
        });
        redactor.redact(&mut game);
        assert_eq!(
            game["events"]["Events"],
            json!([
                { "EventName": "ChampionKill", "KillerName": "player-1", "VictimName": "player-2", "Assisters": ["player-2", "player-3"] },
                { "EventName": "FirstBlood", "Recipient": "player-1" },
                { "EventName": "Ace", "Acer": "player-4", "AcingTeam": "CHAOS" }
            ])
        );
    }

    #[test]
    fn leaves_non_scalar_identity_fields_alone() {
        let mut value = json!({ "riotId": { "nested": true }, "puuid": null });
        Redactor::default().redact(&mut value);
        assert_eq!(value, json!({ "riotId": { "nested": true }, "puuid": null }));
    }
}

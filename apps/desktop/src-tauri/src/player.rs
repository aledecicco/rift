//! The player the League client last showed, kept on disk so Crit knows whose games it holds while
//! the client is closed.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crit_types::Region;
use lcu::card::Card;
use serde::{Deserialize, Serialize};

/// The player's card as the client last showed it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Player {
    #[serde(flatten)]
    pub card: Card,
    /// The platform the client was signed in to; `None` when it never said.
    pub region: Option<Region>,
    /// When the client last showed them, in milliseconds since the epoch.
    pub seen_at: i64,
}

/// The player for the window: `seen_at` is `None` while the client shows them now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Shown {
    #[serde(flatten)]
    pub card: Card,
    pub region: Option<Region>,
    pub seen_at: Option<i64>,
}

#[derive(Debug)]
pub struct Players {
    path: PathBuf,
    last: Mutex<Option<Player>>,
}

impl Players {
    /// The player kept at `path`, if any. An unreadable file reads as no player yet.
    pub fn open(path: PathBuf) -> Self {
        let last = std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
        Self { path, last: Mutex::new(last) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Player>> {
        self.last.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Whose games Crit shows: the last player's PUUID. `None` before the client ever showed one.
    pub fn puuid(&self) -> Option<String> {
        self.lock().as_ref().map(|p| p.card.puuid.clone()).filter(|puuid| !puuid.is_empty())
    }

    /// The last player as the client showed them, for the window while the client is closed.
    pub fn last(&self) -> Option<Shown> {
        self.lock().as_ref().map(|p| Shown { card: p.card.clone(), region: p.region, seen_at: Some(p.seen_at) })
    }

    /// Keeps the player the client shows at `now`, on disk too, and answers them for the window
    /// with whether they are another player than the last one. A client that does not name its
    /// platform keeps the one the same player had.
    ///
    /// # Errors
    /// When the file cannot be written; the player is kept for the session all the same.
    pub fn see(&self, card: Card, region: Option<Region>, now: i64) -> (Shown, bool, std::io::Result<()>) {
        let mut last = self.lock();
        let same = last.as_ref().is_some_and(|p| p.card.puuid == card.puuid);
        let region = region.or_else(|| last.as_ref().filter(|_| same).and_then(|p| p.region));
        let player = Player { card: card.clone(), region, seen_at: now };
        let written = self.write(&player);
        *last = Some(player);
        (Shown { card, region, seen_at: None }, !same, written)
    }

    fn write(&self, player: &Player) -> std::io::Result<()> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(&self.path, serde_json::to_vec(player)?)
    }
}

pub fn player_path(data_dir: &Path) -> PathBuf {
    data_dir.join("player.json")
}

#[cfg(test)]
mod tests {
    use crit_types::RiotId;

    use super::*;

    fn card(puuid: &str) -> Card {
        Card {
            puuid: puuid.into(),
            riot_id: RiotId { game_name: "Caps".into(), tag_line: "EUW".into() },
            level: 30,
            profile_icon: 7,
            solo: None,
        }
    }

    #[test]
    fn remembers_the_last_player_and_when_the_client_showed_them() {
        let dir = std::env::temp_dir().join(format!("crit-player-{}", std::process::id()));
        let path = player_path(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        let players = Players::open(path.clone());
        assert_eq!((players.puuid(), players.last()), (None, None));

        let (shown, another, written) = players.see(card("a"), Some(Region::Euw1), 100);
        written.unwrap();
        assert!(another, "the first player is a new one");
        assert_eq!(shown.seen_at, None, "the client shows them now");

        let reopened = Players::open(path.clone());
        assert_eq!(reopened.puuid().as_deref(), Some("a"));
        let last = reopened.last().unwrap();
        assert_eq!((last.seen_at, last.region), (Some(100), Some(Region::Euw1)));

        let (shown, another, _) = reopened.see(card("a"), None, 200);
        assert!(!another);
        assert_eq!(shown.region, Some(Region::Euw1), "the platform they had");
        assert_eq!(reopened.last().unwrap().seen_at, Some(200));

        let (shown, another, _) = reopened.see(card("b"), None, 300);
        assert!(another);
        assert_eq!(shown.region, None, "another player's platform says nothing");
        assert_eq!(Players::open(path.clone()).puuid().as_deref(), Some("b"));

        std::fs::write(&path, "not json").unwrap();
        assert_eq!(Players::open(path).last(), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

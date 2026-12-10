//! The player's own games from match-v5, kept on disk once fetched: they never change.

use std::path::{Path, PathBuf};

use rift_types::PlayerTimeline;
use serde::Serialize;

use lcu::identity::Identity;

use crate::history::GameRecord;

/// Games fetched from the Rift server in one call, so opening a page stays quick. The rest come
/// on the next visit.
pub const FETCH_AT_ONCE: usize = 20;

/// A recorded game with its timeline.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OwnGame {
    pub ended_at: i64,
    pub timeline: PlayerTimeline,
}

/// What the app holds of the player's timelines.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Timelines {
    /// `false` without a Rift server to ask.
    pub available: bool,
    /// Oldest first.
    pub games: Vec<OwnGame>,
    /// Recorded games that have no timeline yet: too recent, or left for the next visit.
    pub missing: usize,
}

#[derive(Debug)]
pub struct Store {
    dir: PathBuf,
}

impl Store {
    #[must_use]
    pub fn new(data_dir: &Path) -> Self {
        Self { dir: data_dir.join("timelines") }
    }

    fn path(&self, game_id: u64) -> PathBuf {
        self.dir.join(format!("{game_id}.json"))
    }

    #[must_use]
    pub fn get(&self, game_id: u64) -> Option<PlayerTimeline> {
        serde_json::from_str(&std::fs::read_to_string(self.path(game_id)).ok()?).ok()
    }

    /// # Errors
    /// When the file cannot be written.
    pub fn put(&self, game_id: u64, timeline: &PlayerTimeline) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.dir)?;
        std::fs::write(self.path(game_id), serde_json::to_vec(timeline)?)
    }
}

/// The timelines of `games`, oldest first, from disk or, for up to [`FETCH_AT_ONCE`] games, from
/// `fetch`, which answers `None` while Riot has not published a game.
///
/// # Errors
/// When `fetch` fails.
pub async fn gather<E, Fut>(
    games: &[GameRecord],
    store: &Store,
    mut fetch: impl FnMut(Identity, u64) -> Fut,
) -> Result<Timelines, E>
where
    Fut: Future<Output = Result<Option<PlayerTimeline>, E>>,
{
    let mut found = Timelines { available: true, games: Vec::new(), missing: 0 };
    let mut fetched = 0;
    for game in games {
        let (Some(id), Some(player)) = (game.game_id, &game.player) else { continue };
        // A timeline kept before badges existed is fetched again for its badges, and kept as it
        // is until then.
        let timeline = match store.get(id) {
            Some(timeline) if timeline.badges.is_some() => Some(timeline),
            kept if fetched < FETCH_AT_ONCE => {
                fetched += 1;
                let timeline = fetch(player.clone(), id).await?;
                if let Some(t) = &timeline
                    && let Err(e) = store.put(id, t)
                {
                    eprintln!("could not keep the timeline of game {id}: {e}");
                }
                timeline.or(kept)
            }
            kept => kept,
        };
        match timeline {
            Some(timeline) => found.games.push(OwnGame { ended_at: game.ended_at, timeline }),
            None => found.missing += 1,
        }
    }
    found.games.sort_by_key(|g| g.ended_at);
    Ok(found)
}

#[cfg(test)]
mod tests {
    use rift_types::{ChampionId, Region};

    use super::*;

    fn temp(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("rift-timelines-{name}-{}", std::process::id()))
    }

    pub fn timeline(match_id: &str) -> PlayerTimeline {
        PlayerTimeline {
            match_id: match_id.into(),
            champion: ChampionId(103),
            role: None,
            win: true,
            duration: 1800,
            runes: vec![8112],
            me: vec![],
            opponent: vec![],
            gold_lead: vec![120, -40],
            events: vec![],
            badges: Some(vec![]),
        }
    }

    #[test]
    fn keeps_timelines_on_disk_by_game() {
        let dir = temp("disk");
        let store = Store::new(&dir);
        assert_eq!(store.get(7), None);
        store.put(7, &timeline("EUW1_7")).unwrap();
        assert_eq!(store.get(7), Some(timeline("EUW1_7")));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn fetches_each_missing_game_once_and_counts_the_unpublished() {
        let dir = temp("gather");
        let store = Store::new(&dir);
        let me = Identity { puuid: "puuid-me".into(), region: Region::Euw1 };
        let game = |ended_at, game_id: Option<u64>, player: Option<Identity>| GameRecord {
            ended_at,
            game_id,
            player,
            ..crate::history::tests::played(20, 7)
        };
        let games = [
            game(3, Some(30), Some(me.clone())),
            game(1, Some(10), Some(me.clone())),
            game(2, Some(20), Some(me.clone())),
            game(4, None, Some(me.clone())),
            game(5, Some(50), None),
        ];
        store.put(10, &timeline("EUW1_10")).unwrap();
        let mut asked = Vec::new();
        let found = gather::<(), _>(&games, &store, |player, id| {
            asked.push((player.puuid.clone(), id));
            async move { Ok((id == 30).then(|| timeline("EUW1_30"))) }
        })
        .await
        .unwrap();
        assert_eq!(asked, [("puuid-me".to_owned(), 30), ("puuid-me".to_owned(), 20)], "the cached one is not asked");
        assert_eq!(found.games.iter().map(|g| g.ended_at).collect::<Vec<_>>(), [1, 3], "oldest first");
        assert_eq!(found.missing, 1, "game 20 is not published yet");
        assert_eq!(store.get(30), Some(timeline("EUW1_30")), "kept for next time");

        let failed = gather(&games[..1], &Store::new(&temp("none")), |_, _| async { Err("down") }).await;
        assert_eq!(failed, Err("down"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn fetches_again_a_game_kept_before_badges() {
        let dir = temp("badges");
        let store = Store::new(&dir);
        let me = Identity { puuid: "puuid-me".into(), region: Region::Euw1 };
        let games = [GameRecord { game_id: Some(10), player: Some(me), ..crate::history::tests::played(20, 7) }];
        store.put(10, &PlayerTimeline { badges: None, ..timeline("EUW1_10") }).unwrap();
        let found = gather::<(), _>(&games, &store, |_, _| async { Ok(Some(timeline("EUW1_10"))) }).await.unwrap();
        assert_eq!(found.games[0].timeline.badges, Some(vec![]));
        assert_eq!(store.get(10), Some(timeline("EUW1_10")));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

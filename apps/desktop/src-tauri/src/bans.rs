//! The champions the player bans, kept per League account so champion select can offer their
//! usual ban first: no account reads another's.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crit_types::ChampionId;

/// How many of an account's latest bans are kept: enough to tell a habit, few enough to follow a
/// change of mind within a few evenings.
pub const KEPT: usize = 30;

#[derive(Debug)]
pub struct Bans {
    path: PathBuf,
    /// By PUUID, oldest first.
    by_account: Mutex<BTreeMap<String, Vec<ChampionId>>>,
}

impl Bans {
    /// The bans kept at `path`. An unreadable file reads as none yet.
    pub fn open(path: PathBuf) -> Self {
        let kept = std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        Self { path, by_account: Mutex::new(kept) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, Vec<ChampionId>>> {
        self.by_account.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The account's latest bans, oldest first.
    pub fn of(&self, owner: &str) -> Vec<ChampionId> {
        self.lock().get(owner).cloned().unwrap_or_default()
    }

    /// Keeps one more ban of the account's, on disk too.
    ///
    /// # Errors
    /// When the file cannot be written; the ban is kept for the session all the same.
    pub fn keep(&self, owner: &str, champion: ChampionId) -> std::io::Result<()> {
        let mut all = self.lock();
        let bans = all.entry(owner.to_owned()).or_default();
        bans.push(champion);
        let extra = bans.len().saturating_sub(KEPT);
        bans.drain(..extra);
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(&self.path, serde_json::to_vec(&*all)?)
    }
}

pub fn bans_path(data_dir: &Path) -> PathBuf {
    data_dir.join("bans.json")
}

/// Follows the player's ban through one champion select, an update after the other: `shown` is
/// the ban the client shows as theirs, `None` once the select is over. Answers the ban to keep
/// when it ends. The first ban shown stands: a player who trades their place in the pick order
/// takes their teammate's seat, and the client then shows that teammate's ban as theirs.
#[expect(clippy::option_option, reason = "no champion select, or one with no ban yet")]
pub fn follow(kept: &mut Option<ChampionId>, shown: Option<Option<ChampionId>>) -> Option<ChampionId> {
    match shown {
        Some(shown) => {
            *kept = kept.or(shown);
            None
        }
        None => kept.take(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_each_accounts_latest_bans_across_restarts() {
        let dir = std::env::temp_dir().join(format!("crit-bans-{}", std::process::id()));
        let path = bans_path(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        let bans = Bans::open(path.clone());
        assert_eq!(bans.of("a"), []);

        for id in 0..=u32::try_from(KEPT).unwrap() {
            bans.keep("a", ChampionId(id)).unwrap();
        }
        bans.keep("b", ChampionId(238)).unwrap();

        let reopened = Bans::open(path.clone());
        let kept = reopened.of("a");
        assert_eq!(
            (kept.len(), kept[0], kept[KEPT - 1].0 as usize),
            (KEPT, ChampionId(1), KEPT),
            "the oldest gives way"
        );
        assert_eq!(reopened.of("b"), [ChampionId(238)], "no account reads another's");

        std::fs::write(&path, "not json").unwrap();
        assert_eq!(Bans::open(path).of("a"), []);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_first_ban_of_a_champion_select_is_the_one_kept() {
        let (rammus, zoe) = (ChampionId(33), ChampionId(142));
        let mut kept = None;
        assert_eq!(follow(&mut kept, Some(None)), None, "nothing banned yet");
        assert_eq!(follow(&mut kept, Some(Some(rammus))), None);
        // They trade their place in the pick order: the client shows the teammate's ban as theirs.
        assert_eq!(follow(&mut kept, Some(Some(zoe))), None);
        assert_eq!(follow(&mut kept, None), Some(rammus));
        // The next champion select starts from nothing, and one without a ban keeps none.
        assert_eq!(follow(&mut kept, Some(None)), None);
        assert_eq!(follow(&mut kept, None), None);
    }
}

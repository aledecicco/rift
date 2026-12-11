//! What a player has set about the app, kept per League account: no account reads another's.
//! Everything the player can tweak belongs here, so it follows them and not the computer.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::tab::Placement;

/// One account's settings. Every field has a default, so a new setting reads from older files.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Settings {
    /// Where the player left each overlay widget, by its window's label.
    #[serde(default)]
    pub overlay: BTreeMap<String, Placement>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Shelf {
    /// What was set before Rift knew by whom. The first account the client shows takes it.
    #[serde(flatten)]
    unowned: Settings,
    /// By PUUID.
    #[serde(default)]
    accounts: BTreeMap<String, Settings>,
}

impl Shelf {
    fn of(&self, owner: Option<&str>) -> Settings {
        match owner.map(|owner| self.accounts.get(owner)) {
            None => self.unowned.clone(),
            Some(Some(settings)) => settings.clone(),
            Some(None) if self.accounts.is_empty() => self.unowned.clone(),
            Some(None) => Settings::default(),
        }
    }

    fn of_mut(&mut self, owner: Option<&str>) -> &mut Settings {
        let Some(owner) = owner else { return &mut self.unowned };
        if self.accounts.is_empty() {
            self.accounts.insert(owner.to_owned(), std::mem::take(&mut self.unowned));
        }
        self.accounts.entry(owner.to_owned()).or_default()
    }
}

/// Every account's settings, on disk.
#[derive(Debug)]
pub struct Store {
    path: PathBuf,
    shelf: Mutex<Shelf>,
}

impl Store {
    /// The settings saved at `path`. Without a file, they start from `before`: what Rift kept
    /// elsewhere before settings had a file. An unreadable file starts afresh.
    pub fn open(path: PathBuf, before: impl FnOnce() -> Settings) -> Self {
        let shelf = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_default(),
            Err(_) => Shelf { unowned: before(), accounts: BTreeMap::new() },
        };
        Self { path, shelf: Mutex::new(shelf) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Shelf> {
        self.shelf.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The settings of the account `owner`: the defaults for an account that has set nothing.
    /// Before the client has shown a player, and for the first one it shows, what was set
    /// without an account.
    pub fn of(&self, owner: Option<&str>) -> Settings {
        self.lock().of(owner)
    }

    /// Changes the settings of the account `owner`, and writes them when they did change.
    ///
    /// # Errors
    /// When the folder cannot be created or the file written.
    pub fn change(&self, owner: Option<&str>, change: impl FnOnce(&mut Settings)) -> std::io::Result<()> {
        let mut all = self.lock();
        let before = all.of(owner);
        let settings = all.of_mut(owner);
        change(settings);
        if *settings == before {
            return Ok(());
        }
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_vec(&*all).map_err(std::io::Error::other)?;
        // Written whole then renamed, so a crash never leaves half a file.
        let partial = self.path.with_extension("json.partial");
        std::fs::write(&partial, json)?;
        std::fs::rename(partial, &self.path)
    }
}

pub fn settings_path(data_dir: &Path) -> PathBuf {
    data_dir.join("settings.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn left(settings: &mut Settings, x: i32) {
        settings.overlay.insert("overlay-pace".into(), Placement { x, y: 0 });
    }

    fn pace(settings: &Settings) -> Option<i32> {
        settings.overlay.get("overlay-pace").map(|p| p.x)
    }

    #[test]
    fn each_account_keeps_its_own_settings_and_the_first_takes_what_was_set_before() {
        let dir = tempfile::tempdir().unwrap();
        let path = settings_path(dir.path());
        let before = || {
            let mut settings = Settings::default();
            left(&mut settings, 10);
            settings
        };
        let store = Store::open(path.clone(), before);
        assert_eq!(pace(&store.of(None)), Some(10), "what Rift kept before settings had a file");
        assert_eq!(pace(&store.of(Some("me"))), Some(10), "the only player here so far");
        assert!(!path.exists(), "nothing is written until something changes");

        store.change(Some("me"), |s| left(s, 20)).unwrap();
        assert_eq!(pace(&store.of(Some("someone"))), None, "another account starts from the defaults");
        store.change(Some("someone"), |s| left(s, 30)).unwrap();

        let reopened = Store::open(path.clone(), Settings::default);
        assert_eq!((pace(&reopened.of(Some("me"))), pace(&reopened.of(Some("someone")))), (Some(20), Some(30)));

        std::fs::remove_file(&path).unwrap();
        reopened.change(Some("me"), |s| left(s, 20)).unwrap();
        assert!(!path.exists(), "the same settings are not written again");

        std::fs::write(&path, "not json").unwrap();
        assert_eq!(Store::open(path, before).of(None), Settings::default(), "a broken file starts afresh");
    }
}

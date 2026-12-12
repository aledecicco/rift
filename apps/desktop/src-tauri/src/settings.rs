//! What a player has set about the app, kept per League account: no account reads another's.
//! Everything the player can tweak belongs here, so it follows them and not the computer.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crit_types::RankFilter;
use serde::{Deserialize, Serialize};

use crate::tab::Placement;

/// One account's settings. Every field has a default, so a new setting reads from older files.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Settings {
    /// Where the player left each overlay widget, by its window's label.
    #[serde(default)]
    pub overlay: BTreeMap<String, Placement>,
    /// What the player chose on the settings page.
    #[serde(default)]
    pub prefs: Prefs,
}

/// How much the overlay shows of itself over the game until Tab holds it forward.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Rest {
    Faint,
    #[default]
    Normal,
    Solid,
}

/// What the player chose on the settings page. The defaults are Crit as it is with nothing set.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
#[expect(clippy::struct_excessive_bools, reason = "each is a switch on the settings page")]
pub struct Prefs {
    /// Whether each overlay widget shows in game: the player's numbers, the lane, the jungle, the
    /// build and the lane opponent's power spikes.
    pub overlay_pace: bool,
    pub overlay_lane: bool,
    pub overlay_jungle: bool,
    pub overlay_build: bool,
    pub overlay_spikes: bool,
    /// Whether the death recap, a widget of its own, shows while the player is dead.
    pub death_recap: bool,
    pub overlay_rest: Rest,
    /// Whether the ring shows on the skill to level.
    pub skill_glow: bool,
    /// Whether the app cuts to the Now tab when a champion select or a game starts.
    pub follow_game: bool,
    /// The rank the champion stats open on.
    pub stats_rank: RankFilter,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            overlay_pace: true,
            overlay_lane: true,
            overlay_jungle: true,
            overlay_build: true,
            overlay_spikes: true,
            death_recap: true,
            overlay_rest: Rest::Normal,
            skill_glow: true,
            follow_game: true,
            stats_rank: RankFilter::All,
        }
    }
}

impl Prefs {
    /// Whether the overlay widget whose window is `label` shows in game.
    #[must_use]
    pub fn shows(&self, label: &str) -> bool {
        match label {
            "overlay-pace" => self.overlay_pace,
            "overlay-lane" => self.overlay_lane,
            "overlay-build" => self.overlay_build,
            "overlay-death" => self.death_recap,
            "overlay-jungle" => self.overlay_jungle,
            "overlay-spikes" => self.overlay_spikes,
            _ => true,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Shelf {
    /// What was set before Crit knew by whom. The first account the client shows takes it.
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
    /// The settings saved at `path`. Without a file, they start from `before`: what Crit kept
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
        assert_eq!(pace(&store.of(None)), Some(10), "what Crit kept before settings had a file");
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

    #[test]
    fn what_the_player_chose_is_kept_and_settings_saved_before_a_choice_existed_read_its_default() {
        // A file from before the settings page: only where the overlay sits.
        let before: Settings = serde_json::from_str(r#"{"overlay":{"overlay-pace":{"x":1,"y":2}}}"#).unwrap();
        assert_eq!(before.prefs, Prefs::default());
        assert!(before.prefs.shows("overlay-lane") && before.prefs.skill_glow && before.prefs.follow_game);

        // A choice the file does not hold yet reads its default beside the ones it holds.
        let some: Prefs = serde_json::from_str(r#"{"overlay_lane":false,"overlay_rest":"faint"}"#).unwrap();
        assert!(!some.shows("overlay-lane") && some.shows("overlay-pace") && some.shows("overlay-build"));
        assert_eq!((some.overlay_rest, some.stats_rank), (Rest::Faint, RankFilter::All));

        let dir = tempfile::tempdir().unwrap();
        let path = settings_path(dir.path());
        let store = Store::open(path.clone(), Settings::default);
        store.change(Some("me"), |s| s.prefs.stats_rank = RankFilter::Emerald).unwrap();
        let reopened = Store::open(path, Settings::default);
        assert_eq!(reopened.of(Some("me")).prefs.stats_rank, RankFilter::Emerald);
        assert_eq!(reopened.of(Some("someone")).prefs, Prefs::default(), "another account's are its own");
    }
}

//! Focus goals: one goal the player picks before the game, tracked live from their own stats and
//! kept across games. Only the local player's own visible numbers are read.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use lcu::live::LiveGame;
use serde::{Deserialize, Serialize};

/// Ten minutes, when the laning goals are decided.
const TEN_MINUTES: f64 = 600.0;
/// Shorter games are remakes or early surrenders and count for nothing.
const SHORTEST_GAME: f64 = 15.0 * 60.0;
/// Results kept on disk, newest last.
const HISTORY: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Goal {
    CsAtTen { target: u32 },
    CsPerMinute { target: f64 },
    DeathsBeforeTen { max: u32 },
    Deaths { max: u32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    OnTrack,
    Behind,
    Met,
    Missed,
}

/// What the overlay shows for the goal now.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Progress {
    pub goal: Goal,
    /// The number the goal is about, as it stands.
    pub value: f64,
    /// Where the value is heading at this pace, for goals decided later.
    pub pace: Option<f64>,
    pub state: State,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct GoalResult {
    pub goal: Goal,
    pub value: f64,
    pub met: bool,
}

/// One game's numbers, as far as the goal needs them.
#[derive(Debug, Clone, Default)]
pub struct Tracker {
    at_ten: Option<(u32, u32)>,
    last: Option<(f64, u32, u32)>,
}

impl Tracker {
    pub fn update(&mut self, game: &LiveGame) {
        if self.at_ten.is_none() && game.game_time >= TEN_MINUTES {
            self.at_ten = Some((game.creep_score, game.deaths));
        }
        self.last = Some((game.game_time, game.creep_score, game.deaths));
    }

    #[must_use]
    pub fn progress(&self, goal: Goal) -> Option<Progress> {
        let (time, cs, deaths) = self.last?;
        let minutes = time / 60.0;
        let progress = |value: f64, pace: Option<f64>, state| Progress { goal, value, pace, state };
        Some(match goal {
            Goal::CsAtTen { target } => {
                if let Some((cs, _)) = self.at_ten {
                    progress(f64::from(cs), None, met(cs >= target))
                } else {
                    let pace = (minutes >= 1.0).then(|| f64::from(cs) * TEN_MINUTES / time);
                    let ahead = pace.is_none_or(|p| p >= f64::from(target));
                    progress(f64::from(cs), pace, if ahead { State::OnTrack } else { State::Behind })
                }
            }
            Goal::CsPerMinute { target } => {
                let rate = if minutes >= 1.0 { f64::from(cs) / minutes } else { 0.0 };
                let state = if minutes < 1.0 || rate >= target { State::OnTrack } else { State::Behind };
                progress(rate, None, state)
            }
            Goal::DeathsBeforeTen { max } => match self.at_ten {
                Some((_, deaths)) => progress(f64::from(deaths), None, met(deaths <= max)),
                None if deaths > max => progress(f64::from(deaths), None, State::Missed),
                None => progress(f64::from(deaths), None, State::OnTrack),
            },
            Goal::Deaths { max } if deaths > max => progress(f64::from(deaths), None, State::Missed),
            Goal::Deaths { .. } => progress(f64::from(deaths), None, State::OnTrack),
        })
    }

    /// The goal's outcome once the game ends. `None` for remakes and early surrenders.
    #[must_use]
    pub fn finish(&self, goal: Goal) -> Option<GoalResult> {
        let (time, ..) = self.last?;
        if time < SHORTEST_GAME {
            return None;
        }
        let progress = self.progress(goal)?;
        let met = match progress.state {
            State::Met | State::OnTrack => true,
            State::Behind | State::Missed => false,
        };
        Some(GoalResult { goal, value: progress.value, met })
    }
}

const fn met(yes: bool) -> State {
    if yes { State::Met } else { State::Missed }
}

/// One account's goal and its past results.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GoalBook {
    pub goal: Option<Goal>,
    pub results: Vec<GoalResult>,
}

/// Each account's book, saved as JSON in the app's data folder. No account reads another's.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct GoalShelf {
    /// The book kept before Rift knew whose it was, as the file held it then. The first account
    /// the client shows takes it.
    #[serde(flatten)]
    unowned: GoalBook,
    /// By PUUID.
    #[serde(default)]
    accounts: BTreeMap<String, GoalBook>,
}

impl GoalShelf {
    /// A missing or unreadable file starts a fresh shelf.
    #[must_use]
    pub fn load(path: &Path) -> Self {
        std::fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    }

    /// The book of the account `owner`: empty for an account that has set no goal. Before the
    /// client has shown a player, and for the first one it shows, the book without an account.
    #[must_use]
    pub fn of(&self, owner: Option<&str>) -> &GoalBook {
        static EMPTY: GoalBook = GoalBook { goal: None, results: Vec::new() };
        match owner.map(|owner| self.accounts.get(owner)) {
            None => &self.unowned,
            Some(Some(book)) => book,
            Some(None) if self.accounts.is_empty() => &self.unowned,
            Some(None) => &EMPTY,
        }
    }

    /// The book of the account `owner` to write in. The first account takes the book kept
    /// without one.
    pub fn of_mut(&mut self, owner: Option<&str>) -> &mut GoalBook {
        let Some(owner) = owner else { return &mut self.unowned };
        if self.accounts.is_empty() {
            self.accounts.insert(owner.to_owned(), std::mem::take(&mut self.unowned));
        }
        self.accounts.entry(owner.to_owned()).or_default()
    }

    /// # Errors
    /// When the folder cannot be created or the file written.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_vec_pretty(self).map_err(std::io::Error::other)?;
        // Written whole then renamed, so a crash never leaves half a file.
        let partial = path.with_extension("json.partial");
        std::fs::write(&partial, json)?;
        std::fs::rename(partial, path)
    }
}

impl GoalBook {
    pub fn record(&mut self, result: GoalResult) {
        self.results.push(result);
        let excess = self.results.len().saturating_sub(HISTORY);
        self.results.drain(..excess);
    }

    /// Goals met in a row, up to the latest game.
    #[must_use]
    pub fn streak(&self) -> usize {
        self.results.iter().rev().take_while(|r| r.met).count()
    }
}

/// What the goals screen shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GoalSummary {
    pub goal: Option<Goal>,
    pub results: Vec<GoalResult>,
    pub streak: usize,
}

impl From<&GoalBook> for GoalSummary {
    fn from(book: &GoalBook) -> Self {
        Self { goal: book.goal, results: book.results.clone(), streak: book.streak() }
    }
}

#[must_use]
pub fn book_path(data_dir: &Path) -> PathBuf {
    data_dir.join("goals.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(minutes: f64, cs: u32, deaths: u32) -> LiveGame {
        let path = format!("{}/../../../crates/lcu/fixtures/live/mid.json", env!("CARGO_MANIFEST_DIR"));
        let data = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let mut game = lcu::live::parse(&data).unwrap();
        game.game_time = minutes * 60.0;
        game.creep_score = cs;
        game.deaths = deaths;
        game
    }

    fn play(snapshots: &[(f64, u32, u32)]) -> Tracker {
        let mut tracker = Tracker::default();
        for &(minutes, cs, deaths) in snapshots {
            tracker.update(&game(minutes, cs, deaths));
        }
        tracker
    }

    #[test]
    fn cs_at_ten_shows_the_pace_then_the_result() {
        let goal = Goal::CsAtTen { target: 70 };
        let early = play(&[(5.0, 38, 0)]).progress(goal).unwrap();
        assert_eq!((early.value, early.state), (38.0, State::OnTrack));
        assert!((early.pace.unwrap() - 76.0).abs() < 0.01);

        let behind = play(&[(5.0, 30, 0)]).progress(goal).unwrap();
        assert_eq!(behind.state, State::Behind);

        let decided = play(&[(9.9, 66, 0), (10.0, 68, 0), (20.0, 150, 0)]);
        let late = decided.progress(goal).unwrap();
        assert_eq!((late.value, late.pace, late.state), (68.0, None, State::Missed), "frozen at ten minutes");
        assert_eq!(decided.finish(goal), Some(GoalResult { goal, value: 68.0, met: false }));
    }

    #[test]
    fn the_first_minute_is_never_behind() {
        let start = play(&[(0.5, 0, 0)]);
        assert_eq!(start.progress(Goal::CsAtTen { target: 80 }).unwrap().state, State::OnTrack);
        assert_eq!(start.progress(Goal::CsPerMinute { target: 7.0 }).unwrap().state, State::OnTrack);
    }

    #[test]
    fn cs_per_minute_is_judged_on_the_whole_game() {
        let goal = Goal::CsPerMinute { target: 7.0 };
        let tracker = play(&[(10.0, 60, 0), (30.0, 225, 2)]);
        let progress = tracker.progress(goal).unwrap();
        assert_eq!((progress.value, progress.state), (7.5, State::OnTrack));
        assert_eq!(tracker.finish(goal).map(|r| r.met), Some(true));
    }

    #[test]
    fn deaths_goals_fail_as_soon_as_the_limit_passes() {
        let early = Goal::DeathsBeforeTen { max: 0 };
        assert_eq!(play(&[(6.0, 40, 1)]).progress(early).unwrap().state, State::Missed);
        let clean = play(&[(10.0, 70, 0), (25.0, 180, 4)]);
        assert_eq!(clean.progress(early).unwrap().state, State::Met, "deaths after ten minutes do not count");

        let whole = Goal::Deaths { max: 3 };
        assert_eq!(clean.progress(whole).unwrap().state, State::Missed);
        assert_eq!(play(&[(25.0, 180, 3)]).finish(whole).map(|r| r.met), Some(true));
    }

    #[test]
    fn remakes_count_for_nothing() {
        assert_eq!(play(&[(4.0, 20, 0)]).finish(Goal::Deaths { max: 3 }), None);
        assert_eq!(Tracker::default().finish(Goal::Deaths { max: 3 }), None);
    }

    #[test]
    fn the_book_keeps_a_streak_and_survives_restarts() {
        let dir = std::env::temp_dir().join(format!("rift-goals-{}", std::process::id()));
        let path = book_path(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(GoalShelf::load(&path), GoalShelf::default(), "no file yet");

        let goal = Goal::CsAtTen { target: 70 };
        let mut shelf = GoalShelf::default();
        let book = shelf.of_mut(None);
        book.goal = Some(goal);
        for met in [true, false, true, true] {
            book.record(GoalResult { goal, value: 70.0, met });
        }
        assert_eq!(book.streak(), 2);
        shelf.save(&path).unwrap();
        assert_eq!(GoalShelf::load(&path), shelf);

        let book = shelf.of_mut(None);
        for _ in 0..60 {
            book.record(GoalResult { goal, value: 70.0, met: true });
        }
        assert_eq!(book.results.len(), HISTORY);

        std::fs::write(&path, "not json").unwrap();
        assert_eq!(GoalShelf::load(&path), GoalShelf::default(), "a broken file starts over");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn each_account_keeps_its_own_goal_and_the_first_takes_the_one_kept_before_accounts() {
        let goal = Goal::CsAtTen { target: 70 };
        // The file as Rift wrote it before goals had an account.
        let before = serde_json::json!({ "goal": goal, "results": [{ "goal": goal, "value": 72.0, "met": true }] });
        let mut shelf: GoalShelf = serde_json::from_value(before).unwrap();
        assert_eq!(shelf.of(None).streak(), 1);
        assert_eq!(shelf.of(Some("me")).goal, Some(goal), "the only player here so far");

        shelf.of_mut(Some("me")).record(GoalResult { goal, value: 75.0, met: true });
        assert_eq!(shelf.of(Some("me")).streak(), 2);
        assert_eq!(shelf.of(Some("someone")), &GoalBook::default(), "another account starts with no goal");

        shelf.of_mut(Some("someone")).goal = Some(Goal::Deaths { max: 3 });
        assert_eq!(shelf.of(Some("me")).goal, Some(goal));
        assert_eq!(shelf.of(Some("someone")).goal, Some(Goal::Deaths { max: 3 }));
        let kept: GoalShelf = serde_json::from_value(serde_json::to_value(&shelf).unwrap()).unwrap();
        assert_eq!(kept, shelf);
    }
}

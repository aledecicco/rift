//! The Tab key, which holds the scoreboard open in game. While a game runs and Tab is down, the
//! overlay's widgets come forward: fully opaque, and under the mouse so the player can drag each.
//! Where they leave each is kept for the next game.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use crate::overlay::Widget;

/// How often the key is read: quick enough to follow a short look at the scoreboard.
pub const POLL: Duration = Duration::from_millis(30);

/// Reads `tab_down` every `interval` while `game` says a game runs, and reports each change of
/// whether the overlay is held forward. A game that ends lets it go. Between games it waits for
/// `game` to change, and it stops once the sender is gone.
pub async fn watch(
    mut game: watch::Receiver<bool>,
    interval: Duration,
    mut tab_down: impl FnMut() -> bool,
    mut on_change: impl FnMut(bool),
) {
    let mut held = false;
    loop {
        let running = *game.borrow_and_update();
        let now = running && tab_down();
        if now != held {
            held = now;
            on_change(held);
        }
        if running {
            tokio::time::sleep(interval).await;
        } else if game.changed().await.is_err() {
            return;
        }
    }
}

/// Whether Tab is down now, whichever window has the focus.
#[cfg(windows)]
#[must_use]
pub fn tab_down() -> bool {
    winsafe::GetAsyncKeyState(winsafe::co::VK::TAB)
}

/// League runs only on Windows, so elsewhere Tab never holds the overlay.
#[cfg(not(windows))]
#[must_use]
pub fn tab_down() -> bool {
    false
}

/// A widget's top-left corner where the player left it, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Placement {
    pub x: i32,
    pub y: i32,
}

/// Where one widget was left, on disk. Writes only when the place changed, since Tab is let go
/// many times a game.
#[derive(Debug)]
pub struct Kept {
    path: PathBuf,
    placement: Option<Placement>,
}

impl Kept {
    /// The place saved at `path`, if any. A missing or unreadable file keeps none.
    #[must_use]
    pub fn open(path: PathBuf) -> Self {
        let placement = std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
        Self { path, placement }
    }

    #[must_use]
    pub const fn placement(&self) -> Option<Placement> {
        self.placement
    }

    /// # Errors
    /// When the folder cannot be created or the file written.
    pub fn keep(&mut self, placement: Placement) -> std::io::Result<()> {
        if self.placement == Some(placement) {
            return Ok(());
        }
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(&self.path, serde_json::to_vec(&placement)?)?;
        self.placement = Some(placement);
        Ok(())
    }
}

/// The file that keeps `widget`'s place. The player's numbers keep the file of the overlay that
/// was one window, so they open where it was left.
pub fn placement_path(data_dir: &Path, widget: Widget) -> PathBuf {
    data_dir.join(match widget {
        Widget::Pace => "overlay.json",
        Widget::Lane => "overlay-lane.json",
        Widget::Build => "overlay-build.json",
    })
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use super::*;

    /// Runs the watcher over a Tab key that reads `keys` in turn, then stays up.
    fn start(
        game: watch::Receiver<bool>,
        keys: Vec<bool>,
    ) -> (tokio::task::JoinHandle<()>, tokio::sync::mpsc::UnboundedReceiver<bool>, Arc<Mutex<usize>>) {
        let reads = Arc::new(Mutex::new(0));
        let counted = Arc::clone(&reads);
        let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
        let task = tokio::spawn(watch(
            game,
            Duration::from_millis(1),
            move || {
                let mut n = counted.lock().unwrap();
                *n += 1;
                keys.get(*n - 1).copied().unwrap_or(false)
            },
            move |held| {
                let _ = tx.send(held);
            },
        ));
        (task, rx, reads)
    }

    #[tokio::test]
    async fn holds_the_overlay_while_tab_is_down_in_a_game() {
        let (_game, running) = watch::channel(true);
        let (task, mut changes, _) = start(running, vec![false, true, true, true, false, true]);

        assert_eq!(changes.recv().await, Some(true));
        assert_eq!(changes.recv().await, Some(false));
        assert_eq!(changes.recv().await, Some(true));
        assert_eq!(changes.recv().await, Some(false), "the key stays up after the script");
        task.abort();
    }

    #[tokio::test]
    async fn a_game_that_ends_lets_go_and_tab_is_not_read_between_games() {
        let (game, running) = watch::channel(true);
        let (task, mut changes, reads) = start(running, vec![true; 1000]);
        assert_eq!(changes.recv().await, Some(true));

        game.send_replace(false);
        assert_eq!(changes.recv().await, Some(false));
        let rested = *reads.lock().unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
        assert_eq!(*reads.lock().unwrap(), rested, "no reads without a game");

        game.send_replace(true);
        assert_eq!(changes.recv().await, Some(true), "the next game reads it again");
        task.abort();
    }

    #[tokio::test]
    async fn stops_when_nothing_can_start_a_game_any_more() {
        let (game, running) = watch::channel(false);
        let (task, _changes, _) = start(running, vec![]);
        drop(game);
        tokio::time::timeout(Duration::from_secs(1), task).await.unwrap().unwrap();
    }

    #[test]
    fn keeps_where_the_overlay_was_left_and_writes_only_a_new_place() {
        let dir = std::env::temp_dir().join(format!("rift-overlay-{}", std::process::id()));
        let path = placement_path(&dir, Widget::Pace);
        assert_ne!(path, placement_path(&dir, Widget::Lane), "each widget keeps its own place");
        assert_ne!(placement_path(&dir, Widget::Lane), placement_path(&dir, Widget::Build));
        let _ = std::fs::remove_file(&path);
        assert_eq!(Kept::open(path.clone()).placement(), None);

        let mut kept = Kept::open(path.clone());
        let corner = Placement { x: 1650, y: -40 };
        kept.keep(corner).unwrap();
        assert_eq!(Kept::open(path.clone()).placement(), Some(corner));

        std::fs::remove_file(&path).unwrap();
        kept.keep(corner).unwrap();
        assert!(!path.exists(), "the same place is not written again");
        kept.keep(Placement { x: 10, y: 20 }).unwrap();
        assert_eq!(Kept::open(path.clone()).placement(), Some(Placement { x: 10, y: 20 }));

        std::fs::write(&path, "not json").unwrap();
        assert_eq!(Kept::open(path).placement(), None);
        std::fs::remove_dir_all(dir).unwrap();
    }
}

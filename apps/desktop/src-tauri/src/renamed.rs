//! Crit was called Rift. What a player's Rift kept is carried into Crit's folders the first time
//! Crit starts, before anything reads or writes them.

use std::fs;
use std::path::Path;
use std::thread::sleep;
use std::time::Duration;

/// The folder name Rift kept its data and its log under.
const RIFT: &str = "gg.rift.desktop";
/// Rift's log files, and what Crit calls them.
const LOGS: [(&str, &str); 2] = [("rift.log", crate::diag::FILE), ("rift.1.log", "crit.1.log")];
/// How often a move is tried. A Rift that is still closing holds its folders for a moment.
const TRIES: u32 = 10;
const BETWEEN_TRIES: Duration = Duration::from_millis(300);

/// Moves Rift's folders to `identifier`, Crit's name for them. Does nothing on a computer that never had Rift.
pub fn adopt(identifier: &str) {
    // Tauri keeps the data folder under %APPDATA% and the log and the window's own storage under %LOCALAPPDATA%.
    for base in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(base) {
            adopt_in(Path::new(&base), identifier, TRIES);
        }
    }
}

fn adopt_in(base: &Path, identifier: &str, tries: u32) {
    let (old, new) = (base.join(RIFT), base.join(identifier));
    if !old.is_dir() || new.exists() {
        return;
    }
    for attempt in 1..=tries {
        if fs::rename(&old, &new).is_ok() {
            break;
        }
        if attempt < tries {
            sleep(BETWEEN_TRIES);
        }
    }
    for (rift, crit) in LOGS {
        // A log that is not there is nothing to rename.
        let _ = fs::rename(new.join("logs").join(rift), new.join("logs").join(crit));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CRIT: &str = "io.example.crit";

    #[test]
    fn takes_over_rifts_folder_and_its_log() {
        let base = tempfile::tempdir().unwrap();
        let logs = base.path().join(RIFT).join("logs");
        fs::create_dir_all(&logs).unwrap();
        fs::write(base.path().join(RIFT).join("history.json"), "games").unwrap();
        fs::write(logs.join("rift.log"), "now").unwrap();
        fs::write(logs.join("rift.1.log"), "before").unwrap();

        adopt_in(base.path(), CRIT, 1);

        let crit = base.path().join(CRIT);
        assert!(!base.path().join(RIFT).exists());
        assert_eq!(fs::read_to_string(crit.join("history.json")).unwrap(), "games");
        assert_eq!(fs::read_to_string(crit.join("logs").join("crit.log")).unwrap(), "now");
        assert_eq!(fs::read_to_string(crit.join("logs").join("crit.1.log")).unwrap(), "before");
    }

    #[test]
    fn leaves_crits_own_folder_alone() {
        let base = tempfile::tempdir().unwrap();
        fs::create_dir_all(base.path().join(RIFT)).unwrap();
        fs::create_dir_all(base.path().join(CRIT)).unwrap();
        fs::write(base.path().join(RIFT).join("history.json"), "old").unwrap();
        fs::write(base.path().join(CRIT).join("history.json"), "new").unwrap();

        adopt_in(base.path(), CRIT, 1);

        assert_eq!(fs::read_to_string(base.path().join(CRIT).join("history.json")).unwrap(), "new");
        assert!(base.path().join(RIFT).exists());
    }

    #[test]
    fn does_nothing_without_rift() {
        let base = tempfile::tempdir().unwrap();
        adopt_in(base.path(), CRIT, 1);
        assert!(!base.path().join(CRIT).exists());
    }
}

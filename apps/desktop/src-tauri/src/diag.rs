//! Crit's diagnostic log: why it could not follow a game, for the next bug report. Two files of at
//! most a megabyte each in the app's log folder. Never holds a payload or a player's name.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// The log, in the app's log folder. The one before it is `crit.1.log`.
pub const FILE: &str = "crit.log";
/// How large the log grows before it is moved aside.
const CAP: u64 = 1_000_000;
/// How often the same cause is logged at most, as the game is asked up to four times a second.
pub const EVERY: Duration = Duration::from_mins(1);

/// Starts the log in `dir` and notes the app's version.
pub fn init(dir: &Path) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let file = Capped::open(dir.join(FILE), CAP)?;
    let subscriber = tracing_subscriber::fmt()
        .with_writer(Mutex::new(file))
        .with_ansi(false)
        .with_target(false)
        .with_max_level(tracing::Level::INFO)
        .finish();
    tracing::subscriber::set_global_default(subscriber).map_err(io::Error::other)?;
    tracing::info!("Crit {} on {}", env!("CARGO_PKG_VERSION"), std::env::consts::OS);
    Ok(())
}

/// A log file moved aside to `crit.1.log`, replacing the one there, once it would grow past `cap`.
#[derive(Debug)]
struct Capped {
    path: PathBuf,
    cap: u64,
    file: File,
    size: u64,
}

impl Capped {
    fn open(path: PathBuf, cap: u64) -> io::Result<Self> {
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let size = file.metadata()?.len();
        Ok(Self { path, cap, file, size })
    }
}

impl Write for Capped {
    /// Writes one line, as the log writes each line whole.
    fn write(&mut self, line: &[u8]) -> io::Result<usize> {
        let len = line.len() as u64;
        if self.size > 0 && self.size + len > self.cap {
            fs::rename(&self.path, self.path.with_extension("1.log"))?;
            self.file = OpenOptions::new().create(true).append(true).open(&self.path)?;
            self.size = 0;
        }
        self.file.write_all(line)?;
        self.size += len;
        Ok(line.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

/// Lets each cause through at most once per `every`. Causes that differ only in an index, as in
/// `allPlayers[3]` and `allPlayers[4]`, are one.
#[derive(Debug)]
pub struct Throttle {
    every: Duration,
    causes: HashMap<String, Held>,
}

#[derive(Debug)]
struct Held {
    logged: Instant,
    /// Times the cause came since it was last logged.
    since: u32,
}

impl Throttle {
    pub fn new(every: Duration) -> Self {
        Self { every, causes: HashMap::new() }
    }

    /// Logs `cause` as a warning, unless the same cause was logged less than `every` ago.
    pub fn warn(&mut self, cause: &str) {
        if let Some(line) = self.line(cause, Instant::now()) {
            tracing::warn!("{line}");
        }
    }

    /// The line to log for `cause` at `now`, if any, with how often it came while held back.
    fn line(&mut self, cause: &str, now: Instant) -> Option<String> {
        let key: String =
            cause.split_inclusive('[').map(|part| part.trim_start_matches(|c: char| c.is_ascii_digit())).collect();
        let since = match self.causes.get_mut(&key) {
            Some(held) if now.duration_since(held.logged) < self.every => {
                held.since += 1;
                return None;
            }
            Some(held) => {
                held.logged = now;
                std::mem::take(&mut held.since)
            }
            None => {
                self.causes.insert(key, Held { logged: now, since: 0 });
                0
            }
        };
        Some(if since == 0 { cause.to_owned() } else { format!("{cause} ({since} more not logged)") })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("crit-diag-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_log_keeps_two_files_of_at_most_its_cap() {
        let dir = dir("cap");
        let path = dir.join(FILE);
        let mut log = Capped::open(path.clone(), 10).unwrap();

        for line in ["one\n", "two\n", "three\n", "four\n", "five\n"] {
            log.write_all(line.as_bytes()).unwrap();
        }

        assert_eq!(fs::read_to_string(&path).unwrap(), "four\nfive\n");
        assert_eq!(fs::read_to_string(dir.join("crit.1.log")).unwrap(), "three\n");
        let mut reopened = Capped::open(path.clone(), 10).unwrap();
        reopened.write_all(b"six\n").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "six\n", "a restart counts what the log holds");
        assert_eq!(fs::read_to_string(dir.join("crit.1.log")).unwrap(), "four\nfive\n");
    }

    #[test]
    fn the_log_notes_the_version_then_each_line() {
        let dir = dir("init");

        init(&dir).unwrap();
        tracing::warn!("live client: timed out");

        let log = fs::read_to_string(dir.join(FILE)).unwrap();
        assert!(log.contains(&format!("INFO Crit {} on ", env!("CARGO_PKG_VERSION"))), "{log}");
        assert!(log.contains("WARN live client: timed out\n"), "{log}");
    }

    #[test]
    fn each_cause_is_logged_at_most_once_a_minute_with_how_often_it_came() {
        let mut throttle = Throttle::new(EVERY);
        let start = Instant::now();
        let at = |secs: f64| start + Duration::from_secs_f64(secs);
        let mut lines = Vec::new();
        // Four polls a second, refused for two minutes, and one parse failure for a minute.
        for tick in 0..=480_u32 {
            let now = at(f64::from(tick) / 4.0);
            lines.extend(throttle.line("live client: connection refused", now));
            if tick % 2 == 0 && tick < 240 {
                let player = tick % 10;
                lines.extend(throttle.line(&format!("allPlayers[{player}]: missing field `team`"), now));
            }
        }
        lines.extend(throttle.line("allPlayers[1]: missing field `team`", at(200.0)));

        assert_eq!(
            lines,
            [
                "live client: connection refused",
                "allPlayers[0]: missing field `team`",
                "live client: connection refused (239 more not logged)",
                "live client: connection refused (239 more not logged)",
                "allPlayers[1]: missing field `team` (119 more not logged)",
            ],
            "one line per cause per minute, the same cause at another index included"
        );
    }
}

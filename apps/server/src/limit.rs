//! Keeps requests within Riot's rate limits, per routing host, before Riot has to refuse them.
//! Background work such as the crawler only uses part of each window, so player lookups always
//! find room.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::Duration;

use tokio::time::Instant;

/// Share of each window the crawler may use. The rest stays free for lookups.
const BACKGROUND_SHARE: f64 = 0.7;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Priority {
    /// A person is waiting, as for a profile.
    Interactive,
    /// Nobody waits, as for the crawler.
    Background,
}

/// A set of windows such as "20 per second and 100 per 2 minutes", Riot's development key limits.
#[derive(Debug)]
pub struct Limiter {
    windows: Vec<(u32, Duration)>,
    sent: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl Limiter {
    pub fn new(windows: Vec<(u32, Duration)>) -> Self {
        Self { windows, sent: Mutex::default() }
    }

    /// Reads `20:1,100:120`: requests per seconds, comma separated.
    pub fn parse(spec: &str) -> Option<Self> {
        let windows = spec
            .split(',')
            .map(|w| {
                let (count, seconds) = w.trim().split_once(':')?;
                let (count, seconds) = (count.trim().parse().ok()?, seconds.trim().parse().ok()?);
                (count > 0 && seconds > 0).then(|| (count, Duration::from_secs(seconds)))
            })
            .collect::<Option<Vec<_>>>()?;
        (!windows.is_empty()).then(|| Self::new(windows))
    }

    /// A development key's limits.
    pub fn development() -> Self {
        Self::new(vec![(20, Duration::from_secs(1)), (100, Duration::from_secs(120))])
    }

    /// Waits until a request to `host` fits every window, then counts it.
    pub async fn acquire(&self, host: &str, priority: Priority) {
        loop {
            let wait = {
                let Ok(mut sent) = self.sent.lock() else { return };
                let times = sent.entry(host.to_owned()).or_default();
                let now = Instant::now();
                let longest = self.windows.iter().map(|w| w.1).max().unwrap_or_default();
                while times.front().is_some_and(|t| now.duration_since(*t) >= longest) {
                    times.pop_front();
                }
                let wait = self
                    .windows
                    .iter()
                    .map(|&(count, window)| wait_for(times, now, allowed(count, priority), window))
                    .max();
                match wait {
                    Some(wait) if !wait.is_zero() => wait,
                    _ => {
                        times.push_back(now);
                        return;
                    }
                }
            };
            tokio::time::sleep(wait).await;
        }
    }
}

#[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a share of a u32 fits in usize")]
fn allowed(count: u32, priority: Priority) -> usize {
    match priority {
        Priority::Interactive => count as usize,
        Priority::Background => ((f64::from(count) * BACKGROUND_SHARE).floor() as usize).max(1),
    }
}

/// How long until fewer than `allowed` of `times` fall within the last `window`.
fn wait_for(times: &VecDeque<Instant>, now: Instant, allowed: usize, window: Duration) -> Duration {
    let recent: Vec<&Instant> = times.iter().filter(|t| now.duration_since(**t) < window).collect();
    if recent.len() < allowed {
        return Duration::ZERO;
    }
    // The oldest requests have to age out until one slot is free.
    let frees_a_slot = recent[recent.len() - allowed];
    window.saturating_sub(now.duration_since(*frees_a_slot))
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn burst(limiter: &Limiter, host: &str, n: usize, priority: Priority) -> Duration {
        let start = Instant::now();
        for _ in 0..n {
            limiter.acquire(host, priority).await;
        }
        start.elapsed()
    }

    #[tokio::test(start_paused = true)]
    async fn keeps_within_every_window() {
        let limiter = Limiter::development();

        assert_eq!(burst(&limiter, "euw1", 20, Priority::Interactive).await, Duration::ZERO);
        let next = burst(&limiter, "euw1", 1, Priority::Interactive).await;
        assert_eq!(next, Duration::from_secs(1), "the 21st request waits for the first second to pass");

        // 79 more fill the two-minute window at 20 a second; the 101st waits for it.
        burst(&limiter, "euw1", 79, Priority::Interactive).await;
        let start = Instant::now();
        limiter.acquire("euw1", Priority::Interactive).await;
        let total = Instant::now().duration_since(start);
        assert!(total > Duration::from_secs(100), "waited {total:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn hosts_have_their_own_limits() {
        let limiter = Limiter::development();
        burst(&limiter, "euw1", 20, Priority::Interactive).await;
        assert_eq!(burst(&limiter, "europe", 20, Priority::Interactive).await, Duration::ZERO);
    }

    #[tokio::test(start_paused = true)]
    async fn background_work_leaves_room_for_lookups() {
        let limiter = Limiter::new(vec![(10, Duration::from_secs(10))]);

        assert_eq!(burst(&limiter, "kr", 7, Priority::Background).await, Duration::ZERO);
        let waited = burst(&limiter, "kr", 1, Priority::Background).await;
        assert_eq!(waited, Duration::from_secs(10), "the crawler stops at 70%");

        let limiter = Limiter::new(vec![(10, Duration::from_secs(10))]);
        burst(&limiter, "kr", 7, Priority::Background).await;
        assert_eq!(burst(&limiter, "kr", 3, Priority::Interactive).await, Duration::ZERO, "lookups use the rest");
    }

    #[test]
    fn reads_limits_from_text() {
        let limiter = Limiter::parse("500:10, 30000:600").unwrap();
        assert_eq!(limiter.windows, [(500, Duration::from_secs(10)), (30_000, Duration::from_secs(600))]);
        for bad in ["", "20", "20:x", "0:1", "20:0", "20:1,"] {
            assert!(Limiter::parse(bad).is_none(), "{bad}");
        }
    }
}

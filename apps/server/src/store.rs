//! Crawled games in SQLite, one row per player, and what the desktop app reads from them: stats
//! per champion and role, and each pair's builds.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

use crit_types::{
    Ability, Account, BadgeBoard, BadgeRarity, BadgeRow, Benchmark, Better, Board, BoardRow, Build, ChampionBuild,
    ChampionId, ChampionRoleStats, DayStats, LENGTHS, LengthStats, Matchup, Matchups, Pairing, Patch, RankFilter,
    RiotId, Role, Spread, StatsSnapshot, length_of,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::badges::{RULES, Rule};
use crate::boards::{Entry, Spec};
use crate::ingest::{Game, Pick};

/// The fewest games a benchmark minute rests on.
const MIN_BENCHMARK_GAMES: usize = 3;
/// The fewest games an alternative build rests on.
const MIN_ALTERNATIVE_GAMES: u32 = 100;
/// The most alternatives offered beside the main build.
const MAX_ALTERNATIVES: usize = 3;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    patch TEXT,
    rank TEXT,
    counted INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS picks (
    match_id TEXT NOT NULL REFERENCES matches(id),
    champion INTEGER NOT NULL,
    role TEXT NOT NULL,
    win INTEGER NOT NULL,
    pick TEXT NOT NULL,
    PRIMARY KEY (match_id, champion)
);
CREATE INDEX IF NOT EXISTS picks_by_champion ON picks (champion, role);
CREATE TABLE IF NOT EXISTS bans (
    match_id TEXT NOT NULL REFERENCES matches(id),
    champion INTEGER NOT NULL,
    PRIMARY KEY (match_id, champion)
);
CREATE TABLE IF NOT EXISTS players (
    puuid TEXT PRIMARY KEY,
    crawled_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS board_games (
    board TEXT NOT NULL,
    match_id TEXT NOT NULL,
    puuid TEXT NOT NULL,
    champion INTEGER NOT NULL,
    value REAL NOT NULL,
    PRIMARY KEY (board, match_id, puuid)
);
CREATE TABLE IF NOT EXISTS badge_games (
    badge TEXT NOT NULL,
    match_id TEXT NOT NULL,
    puuid TEXT NOT NULL,
    champion INTEGER NOT NULL,
    PRIMARY KEY (badge, match_id, puuid)
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    puuid TEXT NOT NULL,
    game_name TEXT NOT NULL,
    tag_line TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_by_puuid ON sessions (puuid, created_at);
";

#[derive(Debug)]
pub struct Store(Mutex<Connection>);

fn account(row: &rusqlite::Row<'_>) -> rusqlite::Result<Account> {
    Ok(Account { puuid: row.get(0)?, riot_id: RiotId { game_name: row.get(1)?, tag_line: row.get(2)? } })
}

/// An average as a whole number, zero for none.
#[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "damage in a game, far below u32::MAX")]
fn whole(average: Option<f64>) -> u32 {
    average.map_or(0, |a| a.round().max(0.0) as u32)
}

/// `GOLD`, or `ALL` for every rank, as the desktop app sends it.
fn text<T: Serialize>(value: T) -> String {
    serde_json::to_value(value).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default()
}

impl Store {
    /// # Errors
    /// When the database cannot be opened or set up.
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::setup(Connection::open(path)?)
    }

    #[cfg(test)]
    pub fn in_memory() -> Self {
        Self::setup(Connection::open_in_memory().unwrap()).unwrap()
    }

    fn setup(conn: Connection) -> rusqlite::Result<Self> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.execute_batch(SCHEMA)?;
        conn.execute_batch(crate::duels::SCHEMA)?;
        conn.execute_batch(crate::groups::SCHEMA)?;
        // Databases from before game lengths were kept gain the column; their games have none.
        let has_seconds = conn.prepare("SELECT seconds FROM matches LIMIT 0").is_ok();
        if !has_seconds {
            conn.execute_batch("ALTER TABLE matches ADD COLUMN seconds INTEGER")?;
        }
        // And from before the day a game was played was kept.
        if conn.prepare("SELECT day FROM matches LIMIT 0").is_err() {
            conn.execute_batch("ALTER TABLE matches ADD COLUMN day INTEGER")?;
        }
        Ok(Self(Mutex::new(conn)))
    }

    pub(crate) fn with<T: Default>(&self, f: impl FnOnce(&mut Connection) -> rusqlite::Result<T>) -> T {
        let Ok(mut conn) = self.0.lock() else { return T::default() };
        f(&mut conn).unwrap_or_else(|err| {
            tracing::error!(%err, "database");
            T::default()
        })
    }

    pub fn has_match(&self, id: &str) -> bool {
        self.with(|c| {
            c.query_row("SELECT 1 FROM matches WHERE id = ?1", [id], |_| Ok(())).optional().map(|r| r.is_some())
        })
    }

    /// Whether a stored match is from a patch other than `patch`.
    pub fn is_from_other_patch(&self, id: &str, patch: &Patch) -> bool {
        self.with(|c| {
            c.query_row(
                "SELECT 1 FROM matches WHERE id = ?1 AND (patch IS NULL OR patch != ?2)",
                params![id, patch.as_str()],
                |_| Ok(()),
            )
            .optional()
            .map(|r| r.is_some())
        })
    }

    /// Remembers a match that does not count, such as a remake, so it is not fetched again.
    pub fn skip_match(&self, id: &str, patch: Option<&Patch>) {
        self.with(|c| {
            c.execute(
                "INSERT OR IGNORE INTO matches (id, patch, counted) VALUES (?1, ?2, 0)",
                params![id, patch.map(Patch::as_str)],
            )
        });
    }

    pub fn insert_game(&self, game: &Game, rank: RankFilter) {
        self.with(|c| {
            let tx = c.transaction()?;
            let added = tx.execute(
                "INSERT OR IGNORE INTO matches (id, patch, rank, counted, seconds, day) VALUES (?1, ?2, ?3, 1, ?4, ?5)",
                params![game.id, game.patch.as_str(), text(rank), game.seconds, game.day],
            )?;
            if added == 0 {
                return Ok(());
            }
            for pick in &game.picks {
                let json =
                    serde_json::to_string(pick).map_err(|e| rusqlite::Error::ToSqlConversionFailure(e.into()))?;
                tx.execute(
                    "INSERT OR IGNORE INTO picks (match_id, champion, role, win, pick) VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![game.id, pick.champion.0, text(pick.role), pick.win, json],
                )?;
            }
            for ban in &game.bans {
                tx.execute("INSERT OR IGNORE INTO bans (match_id, champion) VALUES (?1, ?2)", params![game.id, ban.0])?;
            }
            tx.commit()
        });
    }

    /// Whether `puuid`'s matches were read since `since` (Unix seconds).
    pub fn crawled_since(&self, puuid: &str, since: i64) -> bool {
        self.with(|c| {
            c.query_row(
                "SELECT 1 FROM players WHERE puuid = ?1 AND crawled_at >= ?2",
                params![puuid, since],
                |_| Ok(()),
            )
            .optional()
            .map(|r| r.is_some())
        })
    }

    pub fn mark_crawled(&self, puuid: &str, at: i64) {
        self.with(|c| {
            c.execute(
                "INSERT INTO players (puuid, crawled_at) VALUES (?1, ?2)
                 ON CONFLICT (puuid) DO UPDATE SET crawled_at = excluded.crawled_at",
                params![puuid, at],
            )
        });
    }

    /// Counts per champion and role for a patch and rank.
    /// Keeps a game's numbers for the boards. The same game sent again changes nothing.
    pub fn add_board_game(&self, puuid: &str, entry: &Entry) {
        self.with(|conn| {
            let mut insert = conn.prepare_cached(
                "INSERT OR IGNORE INTO board_games (board, match_id, puuid, champion, value) VALUES (?1, ?2, ?3, ?4, ?5)",
            )?;
            for (spec, value) in &entry.values {
                insert.execute(params![spec.id, entry.match_id, puuid, entry.champion.0, value])?;
            }
            let mut badge = conn.prepare_cached(
                "INSERT OR IGNORE INTO badge_games (badge, match_id, puuid, champion) VALUES (?1, ?2, ?3, ?4)",
            )?;
            for rule in &entry.badges {
                badge.execute(params![rule.id, entry.match_id, puuid, entry.champion.0])?;
            }
            Ok(())
        });
    }

    /// Keeps a signed-in player's session under the hash of its token.
    pub fn add_session(&self, token_hash: &str, account: &Account, at: i64) {
        self.with(|conn| {
            conn.execute(
                "INSERT INTO sessions (token_hash, puuid, game_name, tag_line, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![token_hash, account.puuid, account.riot_id.game_name, account.riot_id.tag_line, at],
            )
            .map(|_| ())
        });
    }

    /// The account a session token's hash signs in.
    pub fn session(&self, token_hash: &str) -> Option<Account> {
        self.with(|conn| {
            conn.query_row(
                "SELECT puuid, game_name, tag_line FROM sessions WHERE token_hash = ?1",
                [token_hash],
                account,
            )
            .optional()
        })
    }

    /// Signs a session out. Its player's name leaves the boards once no session of theirs is left.
    pub fn end_session(&self, token_hash: &str) {
        self.with(|conn| conn.execute("DELETE FROM sessions WHERE token_hash = ?1", [token_hash]).map(|_| ()));
    }

    /// The player's account, with its latest Riot ID, while any session of theirs is signed in.
    fn signed_in(&self, puuid: &str) -> Option<Account> {
        self.with(|conn| {
            conn.query_row(
                "SELECT puuid, game_name, tag_line FROM sessions WHERE puuid = ?1 ORDER BY created_at DESC LIMIT 1",
                [puuid],
                account,
            )
            .optional()
        })
    }

    /// Who earned a badge most often, on every champion or one, and where `puuid` stands.
    pub fn badge_board(&self, rule: &Rule, champion: Option<ChampionId>, puuid: Option<&str>) -> BadgeBoard {
        let counts: Vec<(String, u32)> = self.with(|conn| {
            conn.prepare_cached(
                "SELECT puuid, COUNT(*) AS games FROM badge_games
                 WHERE badge = ?1 AND (?2 IS NULL OR champion = ?2)
                 GROUP BY puuid ORDER BY games DESC, puuid",
            )?
            .query_map(params![rule.id, champion.map(|c| c.0)], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect()
        });
        // Tied players share the place of the first of them.
        let row = |i: usize| {
            let (puuid, games) = &counts[i];
            let rank = counts.iter().position(|c| c.1 == *games).unwrap_or(i) + 1;
            BadgeRow {
                rank: u32::try_from(rank).unwrap_or(u32::MAX),
                games: *games,
                name: self.signed_in(puuid).map(|a| a.riot_id),
            }
        };
        BadgeBoard {
            badge: rule.badge(),
            players: u32::try_from(counts.len()).unwrap_or(u32::MAX),
            top: (0..counts.len().min(10)).map(row).collect(),
            yours: puuid.and_then(|p| counts.iter().position(|c| c.0 == p)).map(row),
        }
    }

    /// One board, of every champion or one: each player's best game, best first, and where
    /// `puuid` stands.
    pub fn board(&self, spec: &Spec, champion: Option<ChampionId>, puuid: Option<&str>) -> Board {
        let order = match spec.better {
            Better::Higher => "DESC",
            Better::Lower => "ASC",
        };
        let bests: Vec<(String, f64, u32)> = self.with(|conn| {
            conn.prepare_cached(&format!(
                "SELECT puuid, value, champion FROM (
                    SELECT puuid, value, champion,
                        ROW_NUMBER() OVER (PARTITION BY puuid ORDER BY value {order}, match_id) AS n
                    FROM board_games WHERE board = ?1 AND (?2 IS NULL OR champion = ?2)
                 ) WHERE n = 1 ORDER BY value {order}, puuid"
            ))?
            .query_map(params![spec.id, champion.map(|c| c.0)], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
            .collect()
        });
        // Tied players share the place of the first of them.
        let row = |i: usize| {
            let (puuid, value, champion) = &bests[i];
            let rank = bests.iter().position(|b| b.1.total_cmp(value).is_eq()).unwrap_or(i) + 1;
            BoardRow {
                rank: u32::try_from(rank).unwrap_or(u32::MAX),
                value: *value,
                champion: ChampionId(*champion),
                name: self.signed_in(puuid).map(|a| a.riot_id),
            }
        };
        Board {
            id: spec.id.to_owned(),
            role: spec.role,
            title: spec.title.to_owned(),
            unit: spec.unit,
            better: spec.better,
            players: u32::try_from(bests.len()).unwrap_or(u32::MAX),
            top: (0..bests.len().min(10)).map(row).collect(),
            yours: puuid.and_then(|p| bests.iter().position(|b| b.0 == p)).map(row),
        }
    }

    pub fn snapshot(&self, patch: &Patch, rank: RankFilter) -> StatsSnapshot {
        let (patch_text, rank_text) = (patch.as_str().to_owned(), text(rank));
        let filter = "m.counted = 1 AND m.patch = ?1 AND (?2 = 'ALL' OR m.rank = ?2)";
        let (total_matches, rows, bans, lengths) = self.with(|c| {
            let total: u32 = c.query_row(
                &format!("SELECT COUNT(*) FROM matches m WHERE {filter}"),
                params![patch_text, rank_text],
                |r| r.get(0),
            )?;
            let mut rows = Vec::new();
            let mut stmt = c.prepare(&format!(
                "SELECT p.champion, p.role, COUNT(*), SUM(p.win),
                    AVG(json_extract(p.pick, '$.damage[0]')), AVG(json_extract(p.pick, '$.damage[1]')),
                    AVG(json_extract(p.pick, '$.damage[2]'))
                 FROM picks p JOIN matches m ON m.id = p.match_id
                 WHERE {filter} GROUP BY p.champion, p.role ORDER BY p.champion, p.role"
            ))?;
            let mut query = stmt.query(params![patch_text, rank_text])?;
            while let Some(row) = query.next()? {
                let role: String = row.get(1)?;
                let Ok(role) = serde_json::from_value::<Role>(role.into()) else { continue };
                rows.push(ChampionRoleStats {
                    champion: ChampionId(row.get(0)?),
                    role,
                    games: row.get(2)?,
                    wins: row.get(3)?,
                    // The average skips the games that kept no damage; none of them, and it is zero.
                    damage: [whole(row.get(4)?), whole(row.get(5)?), whole(row.get(6)?)],
                });
            }
            let mut bans = Vec::new();
            let mut stmt = c.prepare(&format!(
                "SELECT b.champion, COUNT(*) FROM bans b JOIN matches m ON m.id = b.match_id
                 WHERE {filter} GROUP BY b.champion ORDER BY b.champion"
            ))?;
            let mut query = stmt.query(params![patch_text, rank_text])?;
            while let Some(row) = query.next()? {
                bans.push((ChampionId(row.get(0)?), row.get(1)?));
            }
            let mut lengths: Vec<LengthStats> = Vec::new();
            let mut stmt = c.prepare(&format!(
                "SELECT p.champion, p.role, m.seconds, p.win FROM picks p JOIN matches m ON m.id = p.match_id
                 WHERE {filter} AND m.seconds > 0 ORDER BY p.champion, p.role"
            ))?;
            let mut query = stmt.query(params![patch_text, rank_text])?;
            while let Some(row) = query.next()? {
                let role: String = row.get(1)?;
                let Ok(role) = serde_json::from_value::<Role>(role.into()) else { continue };
                let champion = ChampionId(row.get(0)?);
                if lengths.last().is_none_or(|l| l.champion != champion || l.role != role) {
                    lengths.push(LengthStats { champion, role, games: [0; LENGTHS], wins: [0; LENGTHS] });
                }
                let (length, win) = (length_of(row.get(2)?), row.get::<_, bool>(3)?);
                if let Some(stats) = lengths.last_mut() {
                    stats.games[length] += 1;
                    stats.wins[length] += u32::from(win);
                }
            }
            Ok((total, rows, bans, lengths))
        });
        StatsSnapshot { patch: patch.clone(), rank, total_matches, bans, rows, lengths }
    }

    /// Each champion's games and wins in each role on each day of `patch`, oldest day first.
    /// Games from before days were kept are left out.
    pub fn days(&self, patch: &Patch, rank: RankFilter) -> Vec<DayStats> {
        self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT p.champion, p.role, m.day, COUNT(*), SUM(p.win) FROM picks p JOIN matches m ON m.id = p.match_id
                 WHERE m.counted = 1 AND m.patch = ?1 AND (?2 = 'ALL' OR m.rank = ?2) AND m.day > 0
                 GROUP BY p.champion, p.role, m.day ORDER BY m.day, p.champion, p.role",
            )?;
            let mut query = stmt.query(params![patch.as_str(), text(rank)])?;
            let mut days = Vec::new();
            while let Some(row) = query.next()? {
                let role: String = row.get(1)?;
                let Ok(role) = serde_json::from_value::<Role>(role.into()) else { continue };
                days.push(DayStats {
                    champion: ChampionId(row.get(0)?),
                    role,
                    day: row.get(2)?,
                    games: row.get(3)?,
                    wins: row.get(4)?,
                });
            }
            Ok(days)
        })
    }

    /// How many crawled picks earned each badge, out of the picks read for badges.
    pub fn badge_rarity(&self, patch: &Patch, rank: RankFilter) -> Vec<BadgeRarity> {
        let read: Vec<Vec<String>> = self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT p.pick FROM picks p JOIN matches m ON m.id = p.match_id
                 WHERE m.counted = 1 AND m.patch = ?1 AND (?2 = 'ALL' OR m.rank = ?2)",
            )?;
            let rows = stmt.query_map(params![patch.as_str(), text(rank)], |r| r.get::<_, String>(0))?;
            Ok(rows
                .filter_map(|r| r.ok().and_then(|json| serde_json::from_str::<Pick>(&json).ok()))
                .filter_map(|pick| pick.badges)
                .collect())
        });
        let of = u32::try_from(read.len()).unwrap_or(u32::MAX);
        RULES
            .iter()
            .map(|rule| {
                let games = read.iter().filter(|ids| ids.iter().any(|id| id == rule.id)).count();
                BadgeRarity { badge: rule.badge(), games: u32::try_from(games).unwrap_or(u32::MAX), of }
            })
            .collect()
    }

    fn picks(&self, champion: ChampionId, role: Role, patch: &Patch, rank: RankFilter) -> Vec<Pick> {
        self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT p.pick FROM picks p JOIN matches m ON m.id = p.match_id
                 WHERE p.champion = ?1 AND p.role = ?2 AND m.counted = 1 AND m.patch = ?3 AND (?4 = 'ALL' OR m.rank = ?4)",
            )?;
            let rows = stmt.query_map(params![champion.0, text(role), patch.as_str(), text(rank)], |r| r.get::<_, String>(0))?;
            Ok(rows.filter_map(|r| r.ok().and_then(|json| serde_json::from_str(&json).ok())).collect())
        })
    }

    /// How games on this champion and role usually go, minute by minute. `None` before any game
    /// with a timeline is stored.
    pub fn benchmark(&self, champion: ChampionId, role: Role, patch: &Patch, rank: RankFilter) -> Option<Benchmark> {
        let picks = self.picks(champion, role, patch, rank);
        let timed: Vec<&Pick> = picks.iter().filter(|p| !p.cs.is_empty()).collect();
        // A minute is shown while at least half the games, and never fewer than `MIN_BENCHMARK_GAMES`, reached it.
        let enough = (timed.len() / 2).max(MIN_BENCHMARK_GAMES);
        let spreads = |values: &dyn Fn(&Pick) -> Vec<f64>| -> Vec<Spread> {
            let series: Vec<Vec<f64>> = timed.iter().map(|p| values(p)).collect();
            (0..)
                .map_while(|i| {
                    let mut at: Vec<f64> = series.iter().filter_map(|s| s.get(i).copied()).collect();
                    (at.len() >= enough).then(|| Spread::of(&mut at)).flatten()
                })
                .collect()
        };
        let cs = spreads(&|p| p.cs.iter().map(|&c| f64::from(c)).collect());
        if cs.is_empty() {
            return None;
        }
        Some(Benchmark {
            champion,
            role,
            patch: patch.clone(),
            rank,
            games: u32::try_from(timed.len()).unwrap_or(u32::MAX),
            gold: spreads(&|p| p.gold.iter().map(|&g| f64::from(g)).collect()),
            core_item_times: spreads(&|p| p.core_item_times.iter().map(|&t| f64::from(t)).collect()),
            cs,
        })
    }

    /// A champion's builds in a role. Games split by keystone and first legendary, the two
    /// choices a build is known by; the most played is the main build, and the next ones are
    /// alternatives once they rest on `MIN_ALTERNATIVE_GAMES`. `None` before any crawled game
    /// finished a legendary.
    pub fn build(&self, champion: ChampionId, role: Role, patch: &Patch, rank: RankFilter) -> Option<ChampionBuild> {
        let picks = self.picks(champion, role, patch, rank);
        let mut groups: BTreeMap<(u32, u32), Vec<&Pick>> = BTreeMap::new();
        for pick in &picks {
            if let Some(legendary) = pick.first_legendary {
                groups.entry((pick.runes.perks[0], legendary)).or_default().push(pick);
            }
        }
        let mut groups: Vec<Vec<&Pick>> = groups.into_values().collect();
        // Stable, so equally played builds keep the order of their keystone and item ids.
        groups.sort_by_key(|picks| std::cmp::Reverse(picks.len()));
        let mut builds = groups.iter().filter_map(|picks| most_played(picks));
        let main = builds.next()?;
        let alternatives =
            builds.take_while(|build| build.games >= MIN_ALTERNATIVE_GAMES).take(MAX_ALTERNATIVES).collect();
        Some(ChampionBuild { champion, role, patch: patch.clone(), rank, main, alternatives })
    }

    /// Results against each lane opponent, and with and against every other champion in the game,
    /// most played first. Teammates are the picks of the game with the same result.
    pub fn matchups(&self, champion: ChampionId, role: Role, patch: &Patch, rank: RankFilter) -> Matchups {
        let picks: Vec<Pick> = self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT p.pick FROM picks p JOIN matches m ON m.id = p.match_id
                 WHERE p.champion = ?1 AND p.role = ?2 AND m.counted = 1 AND m.patch = ?3 AND (?4 = 'ALL' OR m.rank = ?4)",
            )?;
            let rows = stmt.query_map(params![champion.0, text(role), patch.as_str(), text(rank)], |r| r.get::<_, String>(0))?;
            Ok(rows.filter_map(|r| r.ok().and_then(|json| serde_json::from_str(&json).ok())).collect())
        });
        let mut tally: BTreeMap<ChampionId, (u32, u32)> = BTreeMap::new();
        for pick in &picks {
            if let Some(opponent) = pick.opponent {
                let entry = tally.entry(opponent).or_default();
                entry.0 += 1;
                entry.1 += u32::from(pick.win);
            }
        }
        let mut opponents: Vec<Matchup> =
            tally.into_iter().map(|(opponent, (games, wins))| Matchup { opponent, games, wins }).collect();
        opponents.sort_by_key(|m| (std::cmp::Reverse(m.games), m.opponent.0));
        let (allies, enemies) = self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT o.champion, o.win = p.win, COUNT(*), SUM(p.win)
                 FROM picks p JOIN matches m ON m.id = p.match_id
                 JOIN picks o ON o.match_id = p.match_id AND o.champion != p.champion
                 WHERE p.champion = ?1 AND p.role = ?2 AND m.counted = 1 AND m.patch = ?3 AND (?4 = 'ALL' OR m.rank = ?4)
                 GROUP BY o.champion, o.win = p.win ORDER BY COUNT(*) DESC, o.champion",
            )?;
            let mut query = stmt.query(params![champion.0, text(role), patch.as_str(), text(rank)])?;
            let (mut allies, mut enemies) = (Vec::new(), Vec::new());
            while let Some(row) = query.next()? {
                let pairing = Pairing { champion: ChampionId(row.get(0)?), games: row.get(2)?, wins: row.get(3)? };
                if row.get(1)? { allies.push(pairing) } else { enemies.push(pairing) }
            }
            Ok((allies, enemies))
        });
        Matchups { champion, role, patch: patch.clone(), rank, opponents, allies, enemies }
    }
}

/// One build from the games that took it, each part on its own: the most taken rune page, spells,
/// skill priority and starting items, and the most common first three core items followed by the
/// most common fourth. `None` for no games.
fn most_played(picks: &[&Pick]) -> Option<Build> {
    let full: Vec<&Vec<u32>> = picks.iter().map(|p| &p.core_items).filter(|c| c.len() >= 3).collect();
    let core_items = match mode(full.iter().map(|c| c[..3].to_vec())) {
        Some(mut first_three) => {
            let fourth = mode(full.iter().filter(|c| c.len() > 3 && c[..3] == first_three[..]).map(|c| c[3]));
            first_three.extend(fourth);
            first_three
        }
        None => mode(picks.iter().map(|p| p.core_items.clone())).unwrap_or_default(),
    };
    let priority = mode(picks.iter().filter_map(|p| p.skill_priority)).unwrap_or([Ability::Q, Ability::W, Ability::E]);
    Some(Build {
        games: u32::try_from(picks.len()).unwrap_or(u32::MAX),
        wins: u32::try_from(picks.iter().filter(|p| p.win).count()).unwrap_or(u32::MAX),
        runes: mode(picks.iter().map(|p| p.runes.clone()))?,
        summoner_spells: mode(picks.iter().map(|p| p.spells))?,
        skill_order: crit_types::skill_order(priority),
        starting_items: mode(picks.iter().map(|p| p.starting_items.clone()).filter(|s| !s.is_empty()))
            .unwrap_or_default(),
        core_items,
    })
}

/// The most frequent value; ties go to the one whose JSON sorts first, so results are stable.
fn mode<T: Serialize>(values: impl Iterator<Item = T>) -> Option<T> {
    let mut counts: BTreeMap<String, (usize, T)> = BTreeMap::new();
    for value in values {
        let key = serde_json::to_string(&value).unwrap_or_default();
        counts.entry(key).or_insert((0, value)).0 += 1;
    }
    let best = counts.values().map(|(n, _)| *n).max()?;
    counts.into_values().find(|(n, _)| *n == best).map(|(_, v)| v)
}

#[cfg(test)]
pub mod tests {
    use Ability::{E, Q, W};

    use super::*;
    use crate::ingest::tests::game_fixture;

    fn patch() -> Patch {
        Patch::from_ddragon_version("16.23.1").unwrap()
    }

    #[test]
    fn ranks_each_players_best_game_and_keeps_a_game_once() {
        use crate::boards::BOARDS;
        let store = Store::in_memory();
        let [cs, dragon] =
            ["jungle-cs-10", "jungle-first-dragon"].map(|id| BOARDS.iter().find(|b| b.id == id).unwrap());
        let game = |id: &str, champion: u32, values: Vec<(&'static Spec, f64)>| Entry {
            match_id: id.into(),
            champion: ChampionId(champion),
            role: Role::Jungle,
            values,
            badges: vec![],
        };
        store.add_board_game("a", &game("1", 64, vec![(cs, 60.0), (dragon, 400.0)]));
        store.add_board_game("a", &game("2", 64, vec![(cs, 75.0), (dragon, 420.0)]));
        store.add_board_game("b", &game("3", 62, vec![(cs, 70.0), (dragon, 330.0)]));
        store.add_board_game("b", &game("3", 62, vec![(cs, 99.0)]));
        store.add_board_game("c", &game("4", 62, vec![(cs, 70.0)]));

        let board = store.board(cs, None, Some("b"));
        let top: Vec<_> = board.top.iter().map(|r| (r.rank, r.value, r.champion.0)).collect();
        assert_eq!(top, [(1, 75.0, 64), (2, 70.0, 62), (2, 70.0, 62)], "a game sent again keeps its first numbers");
        assert_eq!((board.players, board.yours.map(|r| r.rank)), (3, Some(2)));
        let board = store.board(dragon, None, Some("a"));
        assert_eq!(board.top.iter().map(|r| r.value).collect::<Vec<_>>(), [330.0, 400.0], "earliest first");
        assert_eq!(board.yours.map(|r| (r.rank, r.value)), Some((2, 400.0)));
        assert_eq!(store.board(dragon, None, Some("c")).yours, None);
        assert_eq!(store.board(dragon, None, None).yours, None);

        let wukong = store.board(cs, Some(ChampionId(62)), Some("a"));
        assert_eq!(wukong.top.iter().map(|r| (r.rank, r.value)).collect::<Vec<_>>(), [(1, 70.0), (1, 70.0)]);
        assert_eq!((wukong.players, wukong.yours), (2, None), "a played Kindred, not Wukong");
    }

    #[test]
    fn counts_the_games_each_player_earned_a_badge_in() {
        use crate::badges::RULES;
        let store = Store::in_memory();
        let [penta, dance] = ["penta", "dance"].map(|id| RULES.iter().find(|r| r.id == id).unwrap());
        let game = |id: &str, champion: u32, badges: Vec<&'static Rule>| Entry {
            match_id: id.into(),
            champion: ChampionId(champion),
            role: Role::Middle,
            values: vec![],
            badges,
        };
        store.add_board_game("a", &game("1", 103, vec![penta, dance]));
        store.add_board_game("a", &game("2", 7, vec![penta]));
        store.add_board_game("a", &game("2", 7, vec![penta]));
        store.add_board_game("b", &game("3", 103, vec![penta]));
        store.add_board_game("c", &game("4", 103, vec![penta]));

        let board = store.badge_board(penta, None, Some("b"));
        let top: Vec<_> = board.top.iter().map(|r| (r.rank, r.games)).collect();
        assert_eq!(top, [(1, 2), (2, 1), (2, 1)], "a game sent twice counts once");
        assert_eq!((board.players, board.badge.title.as_str()), (3, "Penta"));
        assert_eq!(board.yours.map(|r| (r.rank, r.games)), Some((2, 1)));
        let ahri = store.badge_board(penta, Some(ChampionId(103)), Some("a"));
        assert_eq!((ahri.players, ahri.yours.map(|r| r.games)), (3, Some(1)));
        assert_eq!(store.badge_board(dance, None, Some("b")).yours, None);
    }

    #[test]
    fn names_players_on_the_boards_only_while_they_are_signed_in() {
        use crate::boards::BOARDS;
        let store = Store::in_memory();
        let cs = BOARDS.iter().find(|b| b.id == "jungle-cs-10").unwrap();
        let entry = Entry {
            match_id: "1".into(),
            champion: ChampionId(64),
            role: Role::Jungle,
            values: vec![(cs, 70.0)],
            badges: vec![],
        };
        store.add_board_game("a", &entry);
        assert_eq!(store.board(cs, None, None).top[0].name, None);

        let account = |name: &str| Account {
            puuid: "a".into(),
            riot_id: RiotId { game_name: name.into(), tag_line: "EUW".into() },
        };
        store.add_session("h1", &account("Old"), 1);
        store.add_session("h2", &account("New"), 2);
        assert_eq!(store.session("h1"), Some(account("Old")));
        assert_eq!(
            store.board(cs, None, Some("a")).yours.unwrap().name,
            Some(account("New").riot_id),
            "the latest name"
        );
        store.end_session("h2");
        assert_eq!(store.board(cs, None, None).top[0].name, Some(account("Old").riot_id));
        store.end_session("h1");
        assert_eq!((store.session("h1"), store.board(cs, None, None).top[0].name.clone()), (None, None));
    }

    /// The three fixture games: two from Gold, one from Diamond.
    pub async fn crawled() -> Store {
        let store = Store::in_memory();
        store.insert_game(&game_fixture(1).await.unwrap(), RankFilter::Gold);
        store.insert_game(&game_fixture(2).await.unwrap(), RankFilter::Gold);
        store.insert_game(&game_fixture(3).await.unwrap(), RankFilter::Diamond);
        store
    }

    #[tokio::test]
    async fn counts_games_wins_and_bans_per_rank() {
        let store = crawled().await;

        let all = store.snapshot(&patch(), RankFilter::All);
        assert_eq!(all.total_matches, 3);
        let ahri = all.rows.iter().find(|r| r.champion == ChampionId(103)).unwrap();
        assert_eq!((ahri.role, ahri.games, ahri.wins), (Role::Middle, 3, 2));
        assert_eq!(all.rows.len(), 10);
        assert_eq!(all.bans.iter().find(|b| b.0 == ChampionId(62)), Some(&(ChampionId(62), 3)));

        let gold = store.snapshot(&patch(), RankFilter::Gold);
        assert_eq!(gold.total_matches, 2);
        assert_eq!(gold.rows.iter().find(|r| r.champion == ChampionId(103)).map(|r| r.wins), Some(2));

        assert_eq!(store.snapshot(&Patch::from_ddragon_version("16.22.1").unwrap(), RankFilter::All).total_matches, 0);
    }

    #[tokio::test]
    async fn splits_each_rows_games_by_how_long_they_ran() {
        let snapshot = crawled().await.snapshot(&patch(), RankFilter::All);
        assert_eq!(snapshot.lengths.len(), snapshot.rows.len());
        for (row, lengths) in snapshot.rows.iter().zip(&snapshot.lengths) {
            assert_eq!((row.champion, row.role), (lengths.champion, lengths.role));
            assert_eq!(lengths.games.iter().sum::<u32>(), row.games);
            assert_eq!(lengths.wins.iter().sum::<u32>(), row.wins);
        }
        assert_eq!(
            [length_of(0), length_of(1_199), length_of(1_200), length_of(1_799), length_of(2_100)],
            [0, 0, 1, 2, 4]
        );
    }

    #[tokio::test]
    async fn rates_each_badge_over_the_picks_read_for_badges() {
        let store = crawled().await;
        let mut before_badges = game_fixture(1).await.unwrap();
        before_badges.id = "EUW1_7400000009".into();
        for pick in &mut before_badges.picks {
            pick.badges = None;
        }
        store.insert_game(&before_badges, RankFilter::Gold);
        let rate = |rank, id: &str| {
            let r = store.badge_rarity(&patch(), rank).into_iter().find(|r| r.badge.id == id).unwrap();
            (r.games, r.of)
        };

        assert_eq!(rate(RankFilter::All, "penta"), (1, 30), "picks crawled before badges are left out");
        assert_eq!(rate(RankFilter::Gold, "dance"), (1, 20));
        assert_eq!(rate(RankFilter::Diamond, "penta"), (0, 10));
        assert_eq!(store.badge_rarity(&patch(), RankFilter::All).len(), RULES.len());
    }

    #[tokio::test]
    async fn tallies_results_against_each_lane_opponent() {
        let store = crawled().await;
        let ahri = store.matchups(ChampionId(103), Role::Middle, &patch(), RankFilter::All);
        assert_eq!(ahri.opponents, [Matchup { opponent: ChampionId(61), games: 3, wins: 2 }], "Orianna in all three");
        let orianna = store.matchups(ChampionId(61), Role::Middle, &patch(), RankFilter::All);
        assert_eq!(orianna.opponents, [Matchup { opponent: ChampionId(103), games: 3, wins: 1 }]);
        assert_eq!(store.matchups(ChampionId(103), Role::Top, &patch(), RankFilter::All).opponents, []);
    }

    #[tokio::test]
    async fn tallies_results_with_each_teammate_and_against_each_enemy() {
        let store = crawled().await;
        let ahri = store.matchups(ChampionId(103), Role::Middle, &patch(), RankFilter::All);
        assert_eq!((ahri.allies.len(), ahri.enemies.len()), (4, 5), "the same ten champions in all three");
        assert!(ahri.allies.iter().chain(&ahri.enemies).all(|p| (p.games, p.wins) == (3, 2)), "{ahri:?}");
        assert!(ahri.enemies.iter().any(|p| p.champion == ChampionId(61)), "the lane opponent is an enemy too");
        assert!(ahri.allies.iter().all(|p| p.champion != ChampionId(103) && p.champion != ChampionId(61)));
        let gold = store.matchups(ChampionId(103), Role::Middle, &patch(), RankFilter::Gold);
        assert!(gold.enemies.iter().all(|p| (p.games, p.wins) == (2, 2)), "{gold:?}");
    }

    #[tokio::test]
    async fn averages_each_champions_damage_by_kind_over_the_games_that_kept_it() {
        let store = Store::in_memory();
        let with = |n: u8, damage: Option<[u32; 3]>| async move {
            let mut game = game_fixture(n).await.unwrap();
            game.picks[0].damage = damage;
            game
        };
        store.insert_game(&with(1, Some([1_000, 20_000, 500])).await, RankFilter::Gold);
        store.insert_game(&with(2, Some([3_000, 10_000, 1_500])).await, RankFilter::Gold);
        store.insert_game(&with(3, None).await, RankFilter::Gold);
        let all = store.snapshot(&patch(), RankFilter::All);
        let row = |champion: u32| all.rows.iter().find(|r| r.champion == ChampionId(champion)).unwrap();
        assert_eq!(row(103).damage, [2_000, 15_000, 1_000]);
        assert_eq!(row(61).damage, [0; 3], "none kept, none told");
    }

    #[tokio::test]
    async fn benchmarks_spread_each_minute_across_games() {
        let store = crawled().await;
        let ahri = store.benchmark(ChampionId(103), Role::Middle, &patch(), RankFilter::All).unwrap();

        assert_eq!(ahri.games, 3);
        assert_eq!(ahri.cs.len(), 30);
        assert_eq!(ahri.cs[9], Spread { low: 55.0, mid: 59.0, high: 63.5 }, "59, 68 and 51 CS at ten minutes");
        assert!((ahri.gold[9].mid - 4500.0).abs() < f64::EPSILON);
        assert_eq!(ahri.core_item_times.len(), 4);
        assert!((ahri.core_item_times[0].mid - 500.0).abs() < f64::EPSILON, "{:?}", ahri.core_item_times[0]);

        assert_eq!(
            store.benchmark(ChampionId(103), Role::Middle, &patch(), RankFilter::Gold),
            None,
            "two games are too few"
        );
        assert_eq!(store.benchmark(ChampionId(103), Role::Top, &patch(), RankFilter::All), None);
    }

    #[tokio::test]
    async fn builds_the_most_played_choices() {
        let store = crawled().await;

        let build = store.build(ChampionId(103), Role::Middle, &patch(), RankFilter::All).unwrap();

        assert_eq!((build.main.games, build.main.wins), (2, 2), "Electrocute and Luden's Echo in two games of three");
        assert_eq!(build.main.runes.primary_style, 8100);
        assert_eq!(build.alternatives, [], "one game is too few for an alternative");
        assert_eq!(build.main.summoner_spells, [4, 14]);
        assert_eq!(build.main.skill_order, crit_types::skill_order([Q, E, W]));
        assert_eq!(build.main.starting_items, [1056, 2003, 2003]);
        assert_eq!(build.main.core_items, [3020, 6655, 3089, 4645]);

        let diamond = store.build(ChampionId(103), Role::Middle, &patch(), RankFilter::Diamond).unwrap();
        assert_eq!(diamond.main.runes.primary_style, 8200);
        assert_eq!(diamond.main.core_items, [3158, 6653, 3157, 4645]);
        assert_eq!(diamond.main.skill_order[..3], [E, Q, W]);

        assert_eq!(store.build(ChampionId(103), Role::Top, &patch(), RankFilter::All), None);

        // The desktop app resolves this file against its Data Dragon fixture in its own tests.
        let golden = format!("{}/fixtures/riot/crawled-build.json", env!("CARGO_MANIFEST_DIR"));
        if std::env::var_os("CRIT_BLESS").is_some() {
            std::fs::write(&golden, serde_json::to_string_pretty(&build).unwrap() + "\n").unwrap();
        }
        let expected: ChampionBuild = serde_json::from_str(&std::fs::read_to_string(&golden).unwrap()).unwrap();
        assert_eq!(build, expected, "rerun with CRIT_BLESS=1 after a deliberate change");
    }

    #[tokio::test]
    async fn alternatives_split_by_keystone_and_first_legendary() {
        let store = Store::in_memory();
        let ahri = game_fixture(1).await.unwrap().picks[0].clone();
        let mut played = 0;
        let mut play = |keystone: u32, legendary: Option<u32>, games: usize, wins: usize| {
            for n in 0..games {
                let mut pick = Pick { win: n < wins, first_legendary: legendary, ..ahri.clone() };
                pick.runes.perks[0] = keystone;
                if let Some(legendary) = legendary {
                    pick.core_items[1] = legendary;
                }
                played += 1;
                let game = Game {
                    id: format!("EUW1_{played}"),
                    patch: patch(),
                    seconds: 1_800,
                    day: 20_797 + played / 300,
                    picks: vec![pick],
                    bans: vec![],
                };
                store.insert_game(&game, RankFilter::Gold);
            }
        };
        let (electrocute, comet, luden, malignance) = (8112, 8229, 6655, 3118);
        play(electrocute, Some(luden), 300, 160);
        play(comet, Some(luden), 150, 70);
        play(electrocute, Some(malignance), 120, 66);
        play(electrocute, Some(4646), 110, 50);
        play(electrocute, Some(3152), 105, 50);
        play(comet, Some(3118), 99, 60);
        play(comet, None, 400, 200);

        let build = store.build(ChampionId(103), Role::Middle, &patch(), RankFilter::All).unwrap();
        assert_eq!((build.main.games, build.main.wins), (300, 160), "the most played build is the main one");
        assert_eq!(build.main.runes.perks[0], electrocute);
        assert_eq!(build.main.core_items[1], luden);
        let shown: Vec<_> = build.alternatives.iter().map(|b| (b.runes.perks[0], b.core_items[1], b.games)).collect();
        assert_eq!(
            shown,
            [(comet, luden, 150), (electrocute, malignance, 120), (electrocute, 4646, 110)],
            "most played first, three at most, games without a legendary left out"
        );
        assert_eq!(build.alternatives[0].wins, 70, "each build counts its own games");
    }

    #[tokio::test]
    async fn games_are_stored_once_and_skipped_matches_are_remembered() {
        let store = crawled().await;
        store.insert_game(&game_fixture(1).await.unwrap(), RankFilter::Iron);
        assert_eq!(store.snapshot(&patch(), RankFilter::All).total_matches, 3);
        assert_eq!(store.snapshot(&patch(), RankFilter::Iron).total_matches, 0, "the first rank tag stays");

        assert!(!store.has_match("EUW1_7400000004"));
        store.skip_match("EUW1_7400000004", Some(&patch()));
        assert!(store.has_match("EUW1_7400000004"));
        assert!(!store.is_from_other_patch("EUW1_7400000004", &patch()));
        store.skip_match("EUW1_7300000000", Some(&Patch::from_ddragon_version("16.22.1").unwrap()));
        assert!(store.is_from_other_patch("EUW1_7300000000", &patch()));
        assert_eq!(store.snapshot(&patch(), RankFilter::All).total_matches, 3, "skipped matches do not count");
    }

    #[test]
    fn players_are_crawled_again_once_stale() {
        let store = Store::in_memory();
        assert!(!store.crawled_since("p", 0));
        store.mark_crawled("p", 1_000);
        assert!(store.crawled_since("p", 900));
        assert!(!store.crawled_since("p", 1_001));
        store.mark_crawled("p", 2_000);
        assert!(store.crawled_since("p", 1_500));
    }

    #[test]
    fn mode_is_stable_on_ties() {
        assert_eq!(mode([3, 1, 3, 1].into_iter()), Some(1));
        assert_eq!(mode([2, 5, 5].into_iter()), Some(5));
        assert_eq!(mode(std::iter::empty::<u8>()), None);
    }

    #[test]
    fn a_database_file_persists() {
        let dir = std::env::temp_dir().join(format!("crit-store-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("crit.db");
        Store::open(&path).unwrap().mark_crawled("p", 5);
        assert!(Store::open(&path).unwrap().crawled_since("p", 5));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn days_count_each_champions_games_by_the_day_they_were_played() {
        let store = Store::in_memory();
        let ahri = game_fixture(1).await.unwrap().picks[0].clone();
        let play = |id: u32, day: u32, win: bool| {
            let game = Game {
                id: format!("EUW1_{id}"),
                patch: patch(),
                seconds: 1_800,
                day,
                picks: vec![Pick { win, ..ahri.clone() }],
                bans: vec![],
            };
            store.insert_game(&game, RankFilter::Gold);
        };
        play(1, 20_801, true);
        play(2, 20_801, false);
        play(3, 20_802, true);
        // A game from before days were kept.
        play(4, 0, true);

        let days = store.days(&patch(), RankFilter::All);
        let read: Vec<(u32, u32, u32)> = days.iter().map(|d| (d.day, d.games, d.wins)).collect();
        assert_eq!(read, [(20_801, 2, 1), (20_802, 1, 1)]);
        assert_eq!((days[0].champion, days[0].role), (ahri.champion, ahri.role));
        assert_eq!(store.days(&patch(), RankFilter::Diamond), []);
    }
}

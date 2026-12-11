//! Duels between two players on Rift: a challenge, its answer, the result both apps report, each
//! player's record, and the monthly season the duel queue plays in.
//!
//! A season is one month's tournament in one region. Players join it, the queue opens once enough
//! have, and it pairs only players of that season, by the points they made in it. Its standings
//! end with the month and nothing carries over. Only a duel the queue made counts: nobody gains
//! points against an opponent they chose. A result
//! counts when both apps report the same game and winner. That is as far as the apps can be
//! trusted; Riot's own record of the game is to replace it once the server can ask for one.

use rift_types::{
    Account, ChampionLock, Duel, DuelChallenge, DuelHome, DuelPlacement, DuelPlayer, DuelPresence, DuelRecord,
    DuelReport, DuelSeason, DuelSeasonState, DuelStanding, DuelStandings, DuelState, DuelTerms, DuelVersus,
};
use rusqlite::{Connection, OptionalExtension, params};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS duel_players (
    puuid TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    region TEXT NOT NULL,
    seen_at INTEGER NOT NULL,
    queued_at INTEGER
);
CREATE TABLE IF NOT EXISTS duel_entries (
    season TEXT NOT NULL,
    puuid TEXT NOT NULL,
    region TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    last_opponent TEXT,
    PRIMARY KEY (season, puuid)
);
CREATE INDEX IF NOT EXISTS duel_entries_by_place ON duel_entries (season, region, points);
CREATE TABLE IF NOT EXISTS duels (
    id TEXT PRIMARY KEY,
    challenger TEXT NOT NULL,
    opponent TEXT NOT NULL,
    terms TEXT NOT NULL,
    state TEXT NOT NULL,
    ranked INTEGER NOT NULL,
    season TEXT,
    created_at INTEGER NOT NULL,
    ended_at INTEGER,
    winner TEXT,
    void_reason TEXT,
    report_challenger TEXT,
    report_opponent TEXT,
    change_challenger INTEGER,
    change_opponent INTEGER
);
CREATE INDEX IF NOT EXISTS duels_by_challenger ON duels (challenger, created_at);
CREATE INDEX IF NOT EXISTS duels_by_opponent ON duels (opponent, created_at);
";

/// How long a challenge waits for its answer, in seconds.
pub const CHALLENGE_SECONDS: i64 = 60;
/// How long an accepted duel may take to be played and reported.
const PLAY_SECONDS: i64 = 2 * 60 * 60;
/// A player whose app asked within this long is there.
const ONLINE_SECONDS: i64 = 20;
/// How long a duel that ended stays the player's latest, for its result to be shown.
const SHOWN_SECONDS: i64 = 10 * 60;
/// Challenges a player may have waiting for answers at once.
const MAX_OUTGOING: i64 = 3;
/// Runes a page holds at most: nine and the two shards short of nine is never more than eleven.
const MAX_RUNES: usize = 11;
/// The first places of a season's standings.
const STANDINGS_TOP: i64 = 100;

/// A season can be joined this long before its month starts; the season before ends then.
const SIGN_UP_SECONDS: i64 = 3 * DAY;
const DAY: i64 = 24 * 60 * 60;
/// Players a season needs before its queue opens: Riot's least for a tournament.
pub const SEASON_PLAYERS: u32 = 20;
/// What a ranked duel does to the season points of its winner and of its loser.
const WIN_POINTS: i64 = 3;
const LOSS_POINTS: i64 = 1;
/// The widest gap in points the queue pairs at once, and how many seconds of waiting widen it by one.
const QUEUE_GAP: i64 = 3;
const QUEUE_WIDENS_EVERY: i64 = 5;

/// Why the server will not do what was asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    #[error("this player is not on Rift")]
    NotOnRift,
    #[error("a duel takes two")]
    Yourself,
    #[error("there is already a duel between you two")]
    AlreadyChallenged,
    #[error("too many challenges waiting for an answer")]
    TooMany,
    #[error("one of you has a duel to play first")]
    Busy,
    #[error("no such duel")]
    NoSuchDuel,
    #[error("this duel is past that")]
    WrongState,
    #[error("these terms cannot be played")]
    BadTerms,
    #[error("join the season first")]
    NotJoined,
    #[error("the season has not started")]
    NotStarted,
}

/// What a player answers a challenge with; the challenger can only cancel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer {
    Accept,
    Decline,
    Cancel,
}

fn text<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default()
}

fn state(text: &str) -> DuelState {
    serde_json::from_value(text.into()).unwrap_or(DuelState::Void)
}

const DUEL: &str = "SELECT d.id, d.challenger, c.name, d.opponent, o.name, d.terms, d.state, d.ranked, d.created_at,
        d.winner, d.void_reason, d.change_challenger, d.change_opponent
    FROM duels d JOIN duel_players c ON c.puuid = d.challenger JOIN duel_players o ON o.puuid = d.opponent";

fn duel(row: &rusqlite::Row<'_>) -> rusqlite::Result<Duel> {
    let terms: String = row.get(5)?;
    let changes: (Option<i32>, Option<i32>) = (row.get(11)?, row.get(12)?);
    Ok(Duel {
        id: row.get(0)?,
        challenger: DuelPlayer { puuid: row.get(1)?, name: row.get(2)? },
        opponent: DuelPlayer { puuid: row.get(3)?, name: row.get(4)? },
        terms: serde_json::from_str(&terms).unwrap_or_else(|_| DuelTerms::queue()),
        state: state(&row.get::<_, String>(6)?),
        ranked: row.get(7)?,
        created_at: row.get(8)?,
        winner: row.get(9)?,
        void_reason: row.get(10)?,
        points_change: changes.0.zip(changes.1).map(|(c, o)| [c, o]),
    })
}

fn find(conn: &Connection, id: &str) -> rusqlite::Result<Option<Duel>> {
    conn.query_row(&format!("{DUEL} WHERE d.id = ?1"), [id], duel).optional()
}

fn list(conn: &Connection, filter: &str, puuid: &str) -> rusqlite::Result<Vec<Duel>> {
    conn.prepare(&format!("{DUEL} WHERE {filter} ORDER BY d.created_at DESC"))?.query_map([puuid], duel)?.collect()
}

/// Notes that `account`'s app asked just now, from `region`, keeping their name current.
pub fn seen(conn: &Connection, account: &Account, region: &str, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO duel_players (puuid, name, region, seen_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (puuid) DO UPDATE SET name = ?2, region = ?3, seen_at = ?4",
        params![account.puuid, account.riot_id.game_name, region, now],
    )?;
    Ok(())
}

/// Ends what ran out of time: challenges nobody answered, duels nobody finished, and waits in the
/// queue of players whose app went away.
fn sweep(conn: &Connection, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE duels SET state = 'expired', ended_at = ?1 WHERE state = 'pending' AND created_at <= ?2",
        params![now, now - CHALLENGE_SECONDS],
    )?;
    conn.execute(
        "UPDATE duels SET state = 'void', ended_at = ?1, void_reason = 'it was never finished'
         WHERE state = 'accepted' AND created_at <= ?2",
        params![now, now - PLAY_SECONDS],
    )?;
    conn.execute("UPDATE duel_players SET queued_at = NULL WHERE seen_at < ?1", [now - ONLINE_SECONDS])?;
    Ok(())
}

fn busy(conn: &Connection, puuid: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM duels WHERE state = 'accepted' AND (challenger = ?1 OR opponent = ?1))",
        [puuid],
        |row| row.get(0),
    )
}

fn insert(
    conn: &Connection,
    id: &str,
    pair: (&str, &str),
    terms: &DuelTerms,
    made: (DuelState, Option<&str>),
    now: i64,
) -> rusqlite::Result<()> {
    let terms = serde_json::to_string(terms).unwrap_or_default();
    conn.execute(
        "INSERT INTO duels (id, challenger, opponent, terms, state, ranked, season, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![id, pair.0, pair.1, terms, text(&made.0), made.1.is_some(), made.1, now],
    )?;
    Ok(())
}

/// Days since 1970 of a date, and the year and month of a day, in the calendar every country
/// shares (Howard Hinnant's `days_from_civil` and `civil_from_days`).
fn first_day(year: i64, month: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let of_era = y.rem_euclid(400);
    let of_year = (153 * ((month + 9) % 12) + 2) / 5;
    era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468
}

fn year_month(day: i64) -> (i64, i64) {
    let z = day + 719_468;
    let era = z.div_euclid(146_097);
    let of_era = z.rem_euclid(146_097);
    let y = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * y + y / 4 - y / 100);
    let m = (5 * of_year + 2) / 153;
    let month = if m < 10 { m + 3 } else { m - 9 };
    (y + era * 400 + i64::from(month <= 2), month)
}

/// The season `now` belongs to: its id, and when its play starts and ends. A month's season can
/// be joined from `SIGN_UP_SECONDS` before the month and ends that long before the next, so there
/// is one season at any time.
fn season_at(now: i64) -> (String, i64, i64) {
    let (year, month) = year_month((now + SIGN_UP_SECONDS).div_euclid(DAY));
    let (next_year, next_month) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    (
        format!("{year:04}-{month:02}"),
        first_day(year, month) * DAY,
        first_day(next_year, next_month) * DAY - SIGN_UP_SECONDS,
    )
}

/// The season of `region` at `now`, as `me` sees it.
pub fn season(conn: &Connection, region: &str, me: Option<&str>, now: i64) -> rusqlite::Result<DuelSeason> {
    let (id, starts_at, ends_at) = season_at(now);
    let players: u32 = conn.query_row(
        "SELECT COUNT(*) FROM duel_entries WHERE season = ?1 AND region = ?2",
        params![id, region],
        |row| row.get(0),
    )?;
    let joined = match me {
        Some(me) => conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM duel_entries WHERE season = ?1 AND puuid = ?2)",
            params![id, me],
            |row| row.get(0),
        )?,
        None => false,
    };
    let state = if now < starts_at {
        DuelSeasonState::SignUp
    } else if players < SEASON_PLAYERS {
        DuelSeasonState::Waiting
    } else {
        DuelSeasonState::Running
    };
    Ok(DuelSeason { id, starts_at, ends_at, state, players, needed: SEASON_PLAYERS, joined })
}

/// `me` joins the season of the region they play in. It can be joined until it ends.
pub fn join(conn: &Connection, me: &str, now: i64) -> rusqlite::Result<Result<DuelSeason, Refused>> {
    let region: Option<String> =
        conn.query_row("SELECT region FROM duel_players WHERE puuid = ?1", [me], |row| row.get(0)).optional()?;
    let Some(region) = region else { return Ok(Err(Refused::NotOnRift)) };
    conn.execute(
        "INSERT OR IGNORE INTO duel_entries (season, puuid, region, joined_at) VALUES (?1, ?2, ?3, ?4)",
        params![season_at(now).0, me, region, now],
    )?;
    season(conn, &region, Some(me), now).map(Ok)
}

/// Pairs the players waiting in the queue: the two of a region's season closest in points, when
/// their gap is within what both have waited for, and they did not just play each other.
fn matchmake(conn: &Connection, now: i64) -> rusqlite::Result<()> {
    let id = season_at(now).0;
    loop {
        let waiting: Vec<(String, String, i64, i64, Option<String>)> = conn
            .prepare(
                "SELECT p.puuid, e.region, e.points, p.queued_at, e.last_opponent FROM duel_players p
                 JOIN duel_entries e ON e.puuid = p.puuid AND e.season = ?1
                 WHERE p.queued_at IS NOT NULL ORDER BY e.region, e.points, p.queued_at",
            )?
            .query_map([&id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let pair = waiting.windows(2).find(|w| {
            let (a, b) = (&w[0], &w[1]);
            let waited = (now - a.3).min(now - b.3).max(0);
            a.1 == b.1
                && (b.2 - a.2) <= QUEUE_GAP + waited / QUEUE_WIDENS_EVERY
                && a.4.as_deref() != Some(&b.0)
                && b.4.as_deref() != Some(&a.0)
        });
        let Some([a, b]) = pair.map(|w| [w[0].0.clone(), w[1].0.clone()]) else { return Ok(()) };
        insert(conn, &crate::auth::token(), (&a, &b), &DuelTerms::queue(), (DuelState::Accepted, Some(&id)), now)?;
        conn.execute("UPDATE duel_players SET queued_at = NULL WHERE puuid IN (?1, ?2)", [&a, &b])?;
    }
}

fn record(conn: &Connection, me: &str, other: Option<&str>) -> rusqlite::Result<DuelRecord> {
    conn.query_row(
        "SELECT COALESCE(SUM(winner = ?1), 0), COALESCE(SUM(winner != ?1), 0) FROM duels
         WHERE state = 'finished' AND (challenger = ?1 OR opponent = ?1)
           AND (?2 IS NULL OR challenger = ?2 OR opponent = ?2)",
        params![me, other],
        |row| Ok(DuelRecord { wins: row.get(0)?, losses: row.get(1)? }),
    )
}

/// `puuid`'s place in the season `id`, among the players of their region who played a duel in it.
fn standing(conn: &Connection, id: &str, puuid: &str) -> rusqlite::Result<Option<DuelStanding>> {
    let found = conn
        .query_row(
            "SELECT p.name, e.points, e.wins, e.losses, e.region FROM duel_entries e
             JOIN duel_players p ON p.puuid = e.puuid WHERE e.season = ?1 AND e.puuid = ?2",
            params![id, puuid],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, u32>(1)?,
                    row.get::<_, u32>(2)?,
                    row.get::<_, u32>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?;
    let Some((name, points, wins, losses, region)) = found else { return Ok(None) };
    let rank = if wins + losses == 0 {
        None
    } else {
        let above: u32 = conn.query_row(
            "SELECT COUNT(*) FROM duel_entries WHERE season = ?1 AND region = ?2 AND wins + losses > 0 AND points > ?3",
            params![id, region, points],
            |row| row.get(0),
        )?;
        Some(above + 1)
    };
    Ok(Some(DuelStanding {
        player: DuelPlayer { puuid: puuid.to_owned(), name },
        points,
        record: DuelRecord { wins, losses },
        rank,
    }))
}

/// Where `me` finished the seasons before `current` they played a duel in, latest first.
fn placements(conn: &Connection, me: &str, current: &str) -> rusqlite::Result<Vec<DuelPlacement>> {
    conn.prepare(
        "SELECT e.season, e.points,
            (SELECT COUNT(*) FROM duel_entries o WHERE o.season = e.season AND o.region = e.region
                AND o.wins + o.losses > 0 AND o.points > e.points) + 1,
            (SELECT COUNT(*) FROM duel_entries o WHERE o.season = e.season AND o.region = e.region
                AND o.wins + o.losses > 0)
         FROM duel_entries e WHERE e.puuid = ?1 AND e.season < ?2 AND e.wins + e.losses > 0
         ORDER BY e.season DESC LIMIT 12",
    )?
    .query_map([me, current], |row| {
        Ok(DuelPlacement { season: row.get(0)?, points: row.get(1)?, rank: row.get(2)?, players: row.get(3)? })
    })?
    .collect()
}

/// Everything about `account`'s duels, noting that their app asked.
pub fn home(conn: &Connection, account: &Account, region: &str, now: i64) -> rusqlite::Result<Option<DuelHome>> {
    seen(conn, account, region, now)?;
    sweep(conn, now)?;
    matchmake(conn, now)?;
    let me = account.puuid.as_str();
    let versus = conn
        .prepare(
            "SELECT p.puuid, p.name, SUM(d.winner = ?1), SUM(d.winner != ?1), MAX(d.ended_at) FROM duels d
             JOIN duel_players p ON p.puuid = CASE WHEN d.challenger = ?1 THEN d.opponent ELSE d.challenger END
             WHERE d.state = 'finished' AND (d.challenger = ?1 OR d.opponent = ?1)
             GROUP BY p.puuid ORDER BY MAX(d.ended_at) DESC",
        )?
        .query_map([me], |row| {
            Ok(DuelVersus {
                opponent: DuelPlayer { puuid: row.get(0)?, name: row.get(1)? },
                record: DuelRecord { wins: row.get(2)?, losses: row.get(3)? },
                last_at: row.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let ended = format!(
        "(d.challenger = ?1 OR d.opponent = ?1) AND d.state IN ('finished', 'void') AND d.ended_at > {}",
        now - SHOWN_SECONDS
    );
    let season = season(conn, region, Some(me), now)?;
    Ok(Some(DuelHome {
        incoming: list(conn, "d.opponent = ?1 AND d.state = 'pending'", me)?,
        outgoing: list(conn, "d.challenger = ?1 AND d.state = 'pending'", me)?,
        active: list(conn, "(d.challenger = ?1 OR d.opponent = ?1) AND d.state = 'accepted'", me)?.into_iter().next(),
        last: list(conn, &ended, me)?.into_iter().next(),
        queued: conn
            .query_row("SELECT queued_at IS NOT NULL FROM duel_players WHERE puuid = ?1", [me], |r| r.get(0))?,
        standing: standing(conn, &season.id, me)?,
        placements: placements(conn, me, &season.id)?,
        season,
        record: record(conn, me, None)?,
        versus,
    }))
}

fn playable(terms: &DuelTerms) -> bool {
    let champions = match terms.champions {
        ChampionLock::Free => true,
        ChampionLock::Mirror { champion } => champion.0 > 0,
        ChampionLock::Each { challenger, opponent } => challenger.0 > 0 && opponent.0 > 0,
    };
    champions && terms.runes.as_ref().is_none_or(|runes| !runes.is_empty() && runes.len() <= MAX_RUNES)
}

/// Sends `challenge` from `me`, to be answered within `CHALLENGE_SECONDS`.
pub fn challenge(
    conn: &Connection,
    me: &str,
    challenge: &DuelChallenge,
    now: i64,
) -> rusqlite::Result<Result<Duel, Refused>> {
    sweep(conn, now)?;
    let other = challenge.opponent.as_str();
    let refused = if other == me {
        Some(Refused::Yourself)
    } else if !playable(&challenge.terms) {
        Some(Refused::BadTerms)
    } else if !conn.query_row("SELECT EXISTS (SELECT 1 FROM duel_players WHERE puuid = ?1)", [other], |r| r.get(0))? {
        Some(Refused::NotOnRift)
    } else if conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM duels WHERE state IN ('pending', 'accepted')
            AND ((challenger = ?1 AND opponent = ?2) OR (challenger = ?2 AND opponent = ?1)))",
        [me, other],
        |r| r.get(0),
    )? {
        Some(Refused::AlreadyChallenged)
    } else if conn.query_row("SELECT COUNT(*) FROM duels WHERE state = 'pending' AND challenger = ?1", [me], |r| {
        r.get::<_, i64>(0)
    })? >= MAX_OUTGOING
    {
        Some(Refused::TooMany)
    } else {
        None
    };
    if let Some(refused) = refused {
        return Ok(Err(refused));
    }
    let id = crate::auth::token();
    insert(conn, &id, (me, other), &challenge.terms, (DuelState::Pending, None), now)?;
    Ok(find(conn, &id)?.ok_or(Refused::NoSuchDuel))
}

/// `me` accepts, declines or cancels the challenge `id`.
pub fn answer(
    conn: &Connection,
    me: &str,
    id: &str,
    answer: Answer,
    now: i64,
) -> rusqlite::Result<Result<Duel, Refused>> {
    sweep(conn, now)?;
    let Some(found) = find(conn, id)? else { return Ok(Err(Refused::NoSuchDuel)) };
    let mine = match answer {
        Answer::Accept | Answer::Decline => found.opponent.puuid == me,
        Answer::Cancel => found.challenger.puuid == me,
    };
    if !mine {
        return Ok(Err(Refused::NoSuchDuel));
    }
    if found.state != DuelState::Pending {
        return Ok(Err(Refused::WrongState));
    }
    let next = match answer {
        Answer::Accept if busy(conn, me)? || busy(conn, &found.challenger.puuid)? => return Ok(Err(Refused::Busy)),
        Answer::Accept => DuelState::Accepted,
        Answer::Decline => DuelState::Declined,
        Answer::Cancel => DuelState::Cancelled,
    };
    let ended = (next != DuelState::Accepted).then_some(now);
    conn.execute("UPDATE duels SET state = ?1, ended_at = ?2 WHERE id = ?3", params![text(&next), ended, id])?;
    if next == DuelState::Accepted {
        // A duel to play takes both out of the queue.
        conn.execute(
            "UPDATE duel_players SET queued_at = NULL WHERE puuid IN (?1, ?2)",
            [me, &found.challenger.puuid],
        )?;
    }
    Ok(find(conn, id)?.ok_or(Refused::NoSuchDuel))
}

/// Ends the duel `found` with `winner`. A duel the queue made gives the winner `WIN_POINTS` in its
/// season and takes `LOSS_POINTS` from the loser, who never goes under zero.
fn finish(conn: &Connection, found: &Duel, winner: &str, now: i64) -> rusqlite::Result<()> {
    let loser = if found.challenger.puuid == winner { &found.opponent.puuid } else { &found.challenger.puuid };
    let season: Option<String> = conn.query_row("SELECT season FROM duels WHERE id = ?1", [&found.id], |r| r.get(0))?;
    let mut changes: (Option<i64>, Option<i64>) = (None, None);
    if let Some(season) = season {
        let had: i64 = conn
            .query_row(
                "SELECT points FROM duel_entries WHERE season = ?1 AND puuid = ?2",
                params![season, loser],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0);
        let lost = -had.min(LOSS_POINTS);
        for (puuid, change, win, other) in [(winner, WIN_POINTS, 1, loser.as_str()), (loser.as_str(), lost, 0, winner)]
        {
            conn.execute(
                "UPDATE duel_entries SET points = points + ?1, wins = wins + ?2, losses = losses + 1 - ?2,
                    last_opponent = ?3 WHERE season = ?4 AND puuid = ?5",
                params![change, win, other, season, puuid],
            )?;
        }
        changes = if found.challenger.puuid == winner {
            (Some(WIN_POINTS), Some(lost))
        } else {
            (Some(lost), Some(WIN_POINTS))
        };
    }
    conn.execute(
        "UPDATE duels SET state = 'finished', ended_at = ?1, winner = ?2, change_challenger = ?3, change_opponent = ?4 WHERE id = ?5",
        params![now, winner, changes.0, changes.1, found.id],
    )?;
    Ok(())
}

/// Takes what `me`'s app saw end the duel `id`. With both sides in, the duel is finished when
/// they tell the same game and winner, and void when either says it must not count or they differ.
pub fn report(
    conn: &Connection,
    me: &str,
    id: &str,
    report: &DuelReport,
    now: i64,
) -> rusqlite::Result<Result<Duel, Refused>> {
    sweep(conn, now)?;
    let Some(found) = find(conn, id)?.filter(|d| d.challenger.puuid == me || d.opponent.puuid == me) else {
        return Ok(Err(Refused::NoSuchDuel));
    };
    if found.state != DuelState::Accepted {
        return Ok(Err(Refused::WrongState));
    }
    let column = if found.challenger.puuid == me { "report_challenger" } else { "report_opponent" };
    conn.execute(
        &format!("UPDATE duels SET {column} = ?1 WHERE id = ?2"),
        params![serde_json::to_string(report).unwrap_or_default(), id],
    )?;
    let (first, second): (Option<String>, Option<String>) =
        conn.query_row("SELECT report_challenger, report_opponent FROM duels WHERE id = ?1", [id], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;
    let read = |text: Option<String>| text.and_then(|t| serde_json::from_str::<DuelReport>(&t).ok());
    if let (Some(a), Some(b)) = (read(first), read(second)) {
        let players = [found.challenger.puuid.as_str(), found.opponent.puuid.as_str()];
        let void = |reason: &str| {
            conn.execute(
                "UPDATE duels SET state = 'void', ended_at = ?1, void_reason = ?2 WHERE id = ?3",
                params![now, reason, id],
            )
        };
        match (&a.winner, &b.winner) {
            (Some(winner), Some(other))
                if winner == other && a.game_id == b.game_id && players.contains(&winner.as_str()) =>
            {
                finish(conn, &found, winner, now)?;
            }
            (Some(_), Some(_)) => {
                void("the two sides reported different results")?;
            }
            _ => {
                let reason =
                    a.void_reason.or(b.void_reason).unwrap_or_else(|| "it was not played to its terms".to_owned());
                void(&reason)?;
            }
        }
    }
    Ok(find(conn, id)?.ok_or(Refused::NoSuchDuel))
}

/// Puts `me` in the duel queue, or takes them out. Waiting takes a place in the season of their
/// region and a season whose queue is open; a player with a duel to play cannot wait for another.
pub fn queue(conn: &Connection, me: &str, wait: bool, now: i64) -> rusqlite::Result<Result<(), Refused>> {
    let region: Option<String> =
        conn.query_row("SELECT region FROM duel_players WHERE puuid = ?1", [me], |row| row.get(0)).optional()?;
    let Some(region) = region else { return Ok(Err(Refused::NotOnRift)) };
    if wait {
        if busy(conn, me)? {
            return Ok(Err(Refused::Busy));
        }
        let season = season(conn, &region, Some(me), now)?;
        if !season.joined {
            return Ok(Err(Refused::NotJoined));
        }
        if season.state != DuelSeasonState::Running {
            return Ok(Err(Refused::NotStarted));
        }
    }
    conn.execute(
        "UPDATE duel_players SET queued_at = CASE WHEN ?1 THEN COALESCE(queued_at, ?2) END WHERE puuid = ?3",
        params![wait, now, me],
    )?;
    Ok(Ok(()))
}

/// Whether `other` can be challenged, and `me`'s record against them.
pub fn presence(conn: &Connection, me: &str, other: &str, now: i64) -> rusqlite::Result<DuelPresence> {
    let seen_at: Option<i64> =
        conn.query_row("SELECT seen_at FROM duel_players WHERE puuid = ?1", [other], |row| row.get(0)).optional()?;
    Ok(DuelPresence {
        on_rift: seen_at.is_some(),
        online: seen_at.is_some_and(|at| at >= now - ONLINE_SECONDS),
        record: record(conn, me, Some(other))?,
    })
}

/// The season of `region` at `now`: its first places, and `me`'s.
pub fn standings(conn: &Connection, region: &str, me: Option<&str>, now: i64) -> rusqlite::Result<DuelStandings> {
    let season = season(conn, region, me, now)?;
    let top = conn
        .prepare(
            "SELECT e.puuid, p.name, e.points, e.wins, e.losses FROM duel_entries e
             JOIN duel_players p ON p.puuid = e.puuid
             WHERE e.season = ?1 AND e.region = ?2 AND e.wins + e.losses > 0
             ORDER BY e.points DESC, e.wins DESC, e.joined_at LIMIT ?3",
        )?
        .query_map(params![season.id, region, STANDINGS_TOP], |row| {
            Ok(DuelStanding {
                player: DuelPlayer { puuid: row.get(0)?, name: row.get(1)? },
                points: row.get(2)?,
                record: DuelRecord { wins: row.get(3)?, losses: row.get(4)? },
                rank: None,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    // Level points share a place.
    let mut placed: Vec<DuelStanding> = Vec::with_capacity(top.len());
    for (i, mut standing) in top.into_iter().enumerate() {
        let level = placed.last().filter(|above| above.points == standing.points).and_then(|above| above.rank);
        standing.rank = level.or(u32::try_from(i + 1).ok());
        placed.push(standing);
    }
    let me = match me {
        Some(me) => standing(conn, &season.id, me)?,
        None => None,
    };
    Ok(DuelStandings { season, top: placed, me })
}

#[cfg(test)]
mod tests {
    use rift_types::{ChampionId, DuelRule, RiotId};

    use super::*;

    fn conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        conn
    }

    fn account(name: &str) -> Account {
        Account { puuid: name.to_lowercase(), riot_id: RiotId { game_name: name.into(), tag_line: "EUW".into() } }
    }

    fn here(conn: &Connection, names: &[&str], now: i64) {
        for name in names {
            seen(conn, &account(name), "EUW1", now).unwrap();
        }
    }

    /// Signs `names` in and joins them to the season, with enough others for its queue to open.
    fn enter(conn: &Connection, names: &[&str], now: i64) {
        let others: Vec<String> = (names.len()..SEASON_PLAYERS as usize).map(|i| format!("Other{i}")).collect();
        for name in names.iter().copied().chain(others.iter().map(String::as_str)) {
            seen(conn, &account(name), "EUW1", now).unwrap();
            join(conn, &name.to_lowercase(), now).unwrap().unwrap();
        }
    }

    fn classic(opponent: &str) -> DuelChallenge {
        DuelChallenge { opponent: opponent.into(), terms: DuelTerms::queue() }
    }

    fn won(game_id: u64, winner: &str) -> DuelReport {
        DuelReport { game_id, winner: Some(winner.into()), void_reason: None }
    }

    fn at_home(conn: &Connection, name: &str, now: i64) -> DuelHome {
        home(conn, &account(name), "EUW1", now).unwrap().unwrap()
    }

    #[test]
    fn a_challenge_is_answered_played_and_kept_on_both_records() {
        let conn = conn();
        here(&conn, &["Ana", "Ben"], 0);
        let terms = DuelTerms {
            rule: DuelRule::FirstBlood,
            champions: ChampionLock::Mirror { champion: ChampionId(103) },
            runes: Some(vec![8112, 8139]),
        };
        let sent = challenge(&conn, "ana", &DuelChallenge { opponent: "ben".into(), terms: terms.clone() }, 1)
            .unwrap()
            .unwrap();
        assert_eq!((sent.state, sent.ranked, &sent.terms), (DuelState::Pending, false, &terms));
        assert_eq!(sent.opponent, DuelPlayer { puuid: "ben".into(), name: "Ben".into() });
        assert_eq!(at_home(&conn, "Ben", 2).incoming, std::slice::from_ref(&sent));
        assert_eq!(at_home(&conn, "Ana", 2).outgoing, std::slice::from_ref(&sent));

        assert_eq!(
            answer(&conn, "ana", &sent.id, Answer::Accept, 3).unwrap(),
            Err(Refused::NoSuchDuel),
            "not hers to accept"
        );
        let accepted = answer(&conn, "ben", &sent.id, Answer::Accept, 3).unwrap().unwrap();
        assert_eq!(accepted.state, DuelState::Accepted);
        assert_eq!(at_home(&conn, "Ana", 4).active, Some(accepted.clone()));

        let waiting = report(&conn, "ana", &sent.id, &won(77, "ana"), 600).unwrap().unwrap();
        assert_eq!(waiting.state, DuelState::Accepted, "one side is not a result");
        let done = report(&conn, "ben", &sent.id, &won(77, "ana"), 601).unwrap().unwrap();
        assert_eq!((done.state, done.winner.as_deref(), done.points_change), (DuelState::Finished, Some("ana"), None));

        let ana = at_home(&conn, "Ana", 602);
        assert_eq!((ana.record, ana.active, ana.last), (DuelRecord { wins: 1, losses: 0 }, None, Some(done)));
        assert_eq!(ana.versus.len(), 1);
        assert_eq!(
            (ana.versus[0].opponent.name.as_str(), ana.versus[0].record),
            ("Ben", DuelRecord { wins: 1, losses: 0 })
        );
        assert_eq!(ana.standing, None, "a challenge is not part of a season");
        assert_eq!(presence(&conn, "ben", "ana", 603).unwrap().record, DuelRecord { wins: 0, losses: 1 });
        assert_eq!(report(&conn, "ben", &sent.id, &won(77, "ben"), 604).unwrap(), Err(Refused::WrongState));
    }

    #[test]
    fn a_challenge_can_be_refused_declined_cancelled_or_run_out() {
        let conn = conn();
        here(&conn, &["Ana", "Ben", "Cy"], 0);
        assert_eq!(challenge(&conn, "ana", &classic("ana"), 1).unwrap(), Err(Refused::Yourself));
        assert_eq!(challenge(&conn, "ana", &classic("nobody"), 1).unwrap(), Err(Refused::NotOnRift));
        let bad = DuelTerms { runes: Some(vec![]), ..DuelTerms::queue() };
        assert_eq!(
            challenge(&conn, "ana", &DuelChallenge { opponent: "ben".into(), terms: bad }, 1).unwrap(),
            Err(Refused::BadTerms)
        );

        let first = challenge(&conn, "ana", &classic("ben"), 1).unwrap().unwrap();
        assert_eq!(challenge(&conn, "ben", &classic("ana"), 2).unwrap(), Err(Refused::AlreadyChallenged));
        assert_eq!(answer(&conn, "ben", &first.id, Answer::Decline, 3).unwrap().unwrap().state, DuelState::Declined);
        assert_eq!(answer(&conn, "ben", &first.id, Answer::Accept, 4).unwrap(), Err(Refused::WrongState));

        let second = challenge(&conn, "ana", &classic("ben"), 5).unwrap().unwrap();
        assert_eq!(answer(&conn, "ana", &second.id, Answer::Cancel, 6).unwrap().unwrap().state, DuelState::Cancelled);

        let third = challenge(&conn, "ana", &classic("ben"), 10).unwrap().unwrap();
        assert_eq!(at_home(&conn, "Ben", 10 + CHALLENGE_SECONDS).incoming, [], "not answered in time");
        assert_eq!(answer(&conn, "ben", &third.id, Answer::Accept, 80).unwrap(), Err(Refused::WrongState));

        // A player with a duel to play cannot take another.
        let played = challenge(&conn, "ana", &classic("ben"), 100).unwrap().unwrap();
        let other = challenge(&conn, "cy", &classic("ben"), 100).unwrap().unwrap();
        answer(&conn, "ben", &played.id, Answer::Accept, 101).unwrap().unwrap();
        assert_eq!(answer(&conn, "ben", &other.id, Answer::Accept, 102).unwrap(), Err(Refused::Busy));
        assert_eq!(queue(&conn, "ana", true, 103).unwrap(), Err(Refused::Busy));
    }

    #[test]
    fn reports_that_differ_or_a_broken_lock_make_the_duel_void() {
        let conn = conn();
        here(&conn, &["Ana", "Ben"], 0);
        let play = |now: i64| {
            let sent = challenge(&conn, "ana", &classic("ben"), now).unwrap().unwrap();
            answer(&conn, "ben", &sent.id, Answer::Accept, now).unwrap().unwrap();
            sent.id
        };
        let id = play(1);
        report(&conn, "ana", &id, &won(7, "ana"), 2).unwrap().unwrap();
        let void = report(&conn, "ben", &id, &won(7, "ben"), 3).unwrap().unwrap();
        assert_eq!(
            (void.state, void.void_reason.as_deref()),
            (DuelState::Void, Some("the two sides reported different results"))
        );

        let id = play(10);
        report(&conn, "ana", &id, &won(8, "ana"), 11).unwrap().unwrap();
        assert_eq!(
            report(&conn, "ben", &id, &won(9, "ana"), 12).unwrap().unwrap().state,
            DuelState::Void,
            "another game"
        );

        let id = play(20);
        let broken =
            DuelReport { game_id: 10, winner: None, void_reason: Some("Ben did not play the champion set".into()) };
        report(&conn, "ana", &id, &broken, 21).unwrap().unwrap();
        let void = report(&conn, "ben", &id, &won(10, "ben"), 22).unwrap().unwrap();
        assert_eq!(void.void_reason.as_deref(), Some("Ben did not play the champion set"));

        let id = play(30);
        let never = at_home(&conn, "Ana", 30 + PLAY_SECONDS);
        assert_eq!(never.active, None);
        assert_eq!(find(&conn, &id).unwrap().unwrap().void_reason.as_deref(), Some("it was never finished"));
        assert_eq!(never.record, DuelRecord::default(), "nothing void is on a record");
    }

    #[test]
    fn the_queue_pairs_close_points_and_only_its_duels_count_in_the_season() {
        let conn = conn();
        enter(&conn, &["Ana", "Ben", "Cy"], 0);
        conn.execute("UPDATE duel_entries SET points = 30, wins = 10 WHERE puuid = 'cy'", []).unwrap();
        for name in ["ana", "ben", "cy"] {
            queue(&conn, name, true, 0).unwrap().unwrap();
        }
        let ana = at_home(&conn, "Ana", 1);
        let made = ana.active.clone().unwrap();
        assert_eq!((made.ranked, made.state, &made.terms), (true, DuelState::Accepted, &DuelTerms::queue()));
        assert_eq!([made.challenger.puuid.as_str(), made.opponent.puuid.as_str()], ["ana", "ben"]);
        assert!(!ana.queued && at_home(&conn, "Cy", 1).queued, "30 points away, Cy waits");

        report(&conn, "ana", &made.id, &won(5, "ben"), 50).unwrap().unwrap();
        let done = report(&conn, "ben", &made.id, &won(5, "ben"), 51).unwrap().unwrap();
        assert_eq!(done.points_change, Some([0, 3]), "nobody goes under zero");
        let ben = at_home(&conn, "Ben", 52).standing.unwrap();
        assert_eq!((ben.points, ben.record, ben.rank), (3, DuelRecord { wins: 1, losses: 0 }, Some(2)));

        // The same two are not paired again straight away, however long they wait.
        here(&conn, &["Ana", "Ben", "Cy"], 60);
        for name in ["ana", "ben", "cy"] {
            queue(&conn, name, true, 60).unwrap().unwrap();
        }
        assert_eq!(at_home(&conn, "Ben", 61).active, None, "Ana just played him, Cy is 27 points away");
        for now in [80, 99, 118, 137, 156, 175] {
            here(&conn, &["Ana", "Ben", "Cy"], now);
        }
        let next = at_home(&conn, "Ben", 181).active.unwrap();
        assert_eq!(
            [next.challenger.puuid.as_str(), next.opponent.puuid.as_str()],
            ["ben", "cy"],
            "two minutes of waiting widened the gap"
        );
        assert!(at_home(&conn, "Ana", 182).queued);
        report(&conn, "ben", &next.id, &won(6, "ben"), 200).unwrap().unwrap();
        let lost = report(&conn, "cy", &next.id, &won(6, "ben"), 201).unwrap().unwrap();
        assert_eq!(lost.points_change, Some([3, -1]));

        let top = standings(&conn, "EUW1", Some("ana"), 202).unwrap();
        let places: Vec<_> = top.top.iter().map(|s| (s.player.name.as_str(), s.points, s.rank)).collect();
        assert_eq!(places, [("Cy", 29, Some(1)), ("Ben", 6, Some(2)), ("Ana", 0, Some(3))]);
        assert_eq!(top.me.unwrap().rank, Some(3));
        assert_eq!(standings(&conn, "NA1", None, 202).unwrap().top, []);
    }

    #[test]
    fn a_season_is_joined_before_or_after_it_starts_and_opens_with_enough_players() {
        let december = first_day(2026, 12) * DAY;
        assert_eq!(season_at(december - SIGN_UP_SECONDS - 1).0, "2026-11", "November is still on");
        let (id, starts_at, ends_at) = season_at(december - SIGN_UP_SECONDS);
        assert_eq!((id.as_str(), starts_at), ("2026-12", december));
        assert_eq!(ends_at, first_day(2027, 1) * DAY - SIGN_UP_SECONDS);
        assert_eq!(season_at(ends_at).0, "2027-01");

        let conn = conn();
        let early = december - DAY;
        here(&conn, &["Ana"], early);
        assert_eq!(join(&conn, "nobody", early).unwrap(), Err(Refused::NotOnRift));
        assert_eq!(queue(&conn, "ana", true, early).unwrap(), Err(Refused::NotJoined));
        let joined = join(&conn, "ana", early).unwrap().unwrap();
        assert_eq!(
            (joined.state, joined.players, joined.needed, joined.joined),
            (DuelSeasonState::SignUp, 1, 20, true)
        );
        assert_eq!(queue(&conn, "ana", true, early).unwrap(), Err(Refused::NotStarted));
        assert_eq!(season(&conn, "EUW1", Some("ana"), december).unwrap().state, DuelSeasonState::Waiting);
        assert_eq!(queue(&conn, "ana", true, december).unwrap(), Err(Refused::NotStarted), "one player is no season");

        // Players who join once it is on open it, and can queue straight away.
        enter(&conn, &["Ana", "Ben"], december + DAY);
        let on = season(&conn, "EUW1", Some("ben"), december + DAY).unwrap();
        assert_eq!((on.state, on.players, on.joined), (DuelSeasonState::Running, 20, true));
        assert_eq!(queue(&conn, "ben", true, december + DAY).unwrap(), Ok(()));
        assert!(!season(&conn, "NA1", None, december + DAY).unwrap().joined);
    }

    #[test]
    fn the_next_season_starts_level_and_keeps_where_the_last_one_ended() {
        let conn = conn();
        let december = first_day(2026, 12) * DAY;
        enter(&conn, &["Ana", "Ben"], december);
        for name in ["ana", "ben"] {
            queue(&conn, name, true, december).unwrap().unwrap();
        }
        let made = at_home(&conn, "Ana", december + 1).active.unwrap();
        report(&conn, "ana", &made.id, &won(5, "ana"), december + 50).unwrap().unwrap();
        report(&conn, "ben", &made.id, &won(5, "ana"), december + 51).unwrap().unwrap();
        assert_eq!(at_home(&conn, "Ana", december + 52).placements, [], "this season is not over");

        let january = first_day(2027, 1) * DAY;
        let ana = at_home(&conn, "Ana", january);
        assert_eq!((ana.season.id.as_str(), ana.season.joined, ana.standing), ("2027-01", false, None));
        assert_eq!(ana.placements, [DuelPlacement { season: "2026-12".into(), rank: 1, players: 2, points: 3 }]);
        assert_eq!(at_home(&conn, "Ben", january).placements[0].rank, 2);
        assert_eq!(queue(&conn, "ana", true, january).unwrap(), Err(Refused::NotJoined));
    }

    #[test]
    fn a_player_whose_app_went_away_leaves_the_queue_and_reads_offline() {
        let conn = conn();
        enter(&conn, &["Ana", "Ben"], 0);
        queue(&conn, "ben", true, 0).unwrap().unwrap();
        assert!(presence(&conn, "ana", "ben", 5).unwrap().online);
        let later = at_home(&conn, "Ana", 100);
        assert!(!later.queued);
        let ben = presence(&conn, "ana", "ben", 100).unwrap();
        assert!(ben.on_rift && !ben.online);
        assert!(!presence(&conn, "ana", "nobody", 100).unwrap().on_rift);
        queue(&conn, "ana", true, 101).unwrap().unwrap();
        assert_eq!(at_home(&conn, "Ana", 102).active, None, "Ben is no longer waiting");
    }
}

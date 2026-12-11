//! Duels between two players on Rift: a challenge, its answer, the result both apps report, each
//! player's record, and the ladder the duel queue moves.
//!
//! Only a duel the queue made is ranked: nobody climbs against an opponent they chose. A result
//! counts when both apps report the same game and winner. That is as far as the apps can be
//! trusted; Riot's own record of the game is to replace it once the server can ask for one.

use rift_types::{
    Account, ChampionLock, Duel, DuelChallenge, DuelHome, DuelLadder, DuelPlayer, DuelPresence, DuelRecord, DuelReport,
    DuelStanding, DuelState, DuelTerms, DuelVersus,
};
use rusqlite::{Connection, OptionalExtension, params};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS duel_players (
    puuid TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    region TEXT NOT NULL,
    seen_at INTEGER NOT NULL,
    rating INTEGER NOT NULL,
    ranked_games INTEGER NOT NULL DEFAULT 0,
    ranked_wins INTEGER NOT NULL DEFAULT 0,
    queued_at INTEGER,
    last_ranked_opponent TEXT
);
CREATE TABLE IF NOT EXISTS duels (
    id TEXT PRIMARY KEY,
    challenger TEXT NOT NULL,
    opponent TEXT NOT NULL,
    terms TEXT NOT NULL,
    state TEXT NOT NULL,
    ranked INTEGER NOT NULL,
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
/// The ladder's first places.
const LADDER_TOP: i64 = 100;

/// Elo, as chess rates it: everyone starts level, a new player's rating moves twice as fast.
const START_RATING: i32 = 1200;
const NEW_PLAYER_GAMES: i64 = 30;
const K_NEW: f64 = 40.0;
const K: f64 = 20.0;
/// The widest rating gap the queue pairs at once, and how much wider each second of waiting makes it.
const QUEUE_GAP: i64 = 100;
const QUEUE_WIDENS: i64 = 10;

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
        rating_change: changes.0.zip(changes.1).map(|(c, o)| [c, o]),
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
        "INSERT INTO duel_players (puuid, name, region, seen_at, rating) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (puuid) DO UPDATE SET name = ?2, region = ?3, seen_at = ?4",
        params![account.puuid, account.riot_id.game_name, region, now, START_RATING],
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
    made: (DuelState, bool),
    now: i64,
) -> rusqlite::Result<()> {
    let terms = serde_json::to_string(terms).unwrap_or_default();
    conn.execute(
        "INSERT INTO duels (id, challenger, opponent, terms, state, ranked, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, pair.0, pair.1, terms, text(&made.0), made.1, now],
    )?;
    Ok(())
}

/// Pairs the players waiting in the queue: the two of a region closest in rating, when their gap
/// is within what both have waited for, and they did not just play each other.
fn matchmake(conn: &Connection, now: i64) -> rusqlite::Result<()> {
    loop {
        let waiting: Vec<(String, String, i64, i64, Option<String>)> = conn
            .prepare("SELECT puuid, region, rating, queued_at, last_ranked_opponent FROM duel_players WHERE queued_at IS NOT NULL ORDER BY region, rating")?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let pair = waiting.windows(2).find(|w| {
            let (a, b) = (&w[0], &w[1]);
            let waited = (now - a.3).min(now - b.3).max(0);
            a.1 == b.1
                && (b.2 - a.2) <= QUEUE_GAP + QUEUE_WIDENS * waited
                && a.4.as_deref() != Some(&b.0)
                && b.4.as_deref() != Some(&a.0)
        });
        let Some([a, b]) = pair.map(|w| [w[0].0.clone(), w[1].0.clone()]) else { return Ok(()) };
        // The one who waited longer hosts.
        insert(conn, &crate::auth::token(), (&a, &b), &DuelTerms::queue(), (DuelState::Accepted, true), now)?;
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

fn standing(conn: &Connection, puuid: &str, region: Option<&str>) -> rusqlite::Result<Option<DuelStanding>> {
    let found = conn
        .query_row(
            "SELECT name, rating, ranked_games, ranked_wins, region FROM duel_players WHERE puuid = ?1",
            [puuid],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i32>(1)?,
                    row.get::<_, u32>(2)?,
                    row.get::<_, u32>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?;
    let Some((name, rating, games, wins, own_region)) = found else { return Ok(None) };
    let rank = if games == 0 || region.is_some_and(|r| r != own_region) {
        None
    } else {
        let above: u32 = conn.query_row(
            "SELECT COUNT(*) FROM duel_players WHERE ranked_games > 0 AND rating > ?1 AND (?2 IS NULL OR region = ?2)",
            params![rating, region],
            |row| row.get(0),
        )?;
        Some(above + 1)
    };
    Ok(Some(DuelStanding {
        player: DuelPlayer { puuid: puuid.to_owned(), name },
        rating,
        record: DuelRecord { wins, losses: games - wins },
        rank,
    }))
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
    let Some(standing) = standing(conn, me, Some(region))? else { return Ok(None) };
    Ok(Some(DuelHome {
        incoming: list(conn, "d.opponent = ?1 AND d.state = 'pending'", me)?,
        outgoing: list(conn, "d.challenger = ?1 AND d.state = 'pending'", me)?,
        active: list(conn, "(d.challenger = ?1 OR d.opponent = ?1) AND d.state = 'accepted'", me)?.into_iter().next(),
        last: list(conn, &ended, me)?.into_iter().next(),
        queued: conn
            .query_row("SELECT queued_at IS NOT NULL FROM duel_players WHERE puuid = ?1", [me], |r| r.get(0))?,
        standing,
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
    insert(conn, &id, (me, other), &challenge.terms, (DuelState::Pending, false), now)?;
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

/// What a result does to two ratings, the winner's first.
fn rated(winner: (i32, i64), loser: (i32, i64)) -> (i32, i32) {
    let expected = 1.0 / (1.0 + 10f64.powf(f64::from(loser.0 - winner.0) / 400.0));
    let k = |games: i64| if games < NEW_PLAYER_GAMES { K_NEW } else { K };
    #[expect(clippy::cast_possible_truncation, reason = "a rating change is a few dozen points")]
    let change = |k: f64, by: f64| (k * by).round() as i32;
    (change(k(winner.1), 1.0 - expected), change(k(loser.1), expected - 1.0))
}

/// Ends the duel `found` with `winner`, moving both ratings when it is ranked.
fn finish(conn: &Connection, found: &Duel, winner: &str, now: i64) -> rusqlite::Result<()> {
    let loser = if found.challenger.puuid == winner { &found.opponent.puuid } else { &found.challenger.puuid };
    let mut changes: (Option<i32>, Option<i32>) = (None, None);
    if found.ranked {
        let rating = |puuid: &str| {
            conn.query_row("SELECT rating, ranked_games FROM duel_players WHERE puuid = ?1", [puuid], |row| {
                Ok((row.get::<_, i32>(0)?, row.get::<_, i64>(1)?))
            })
        };
        let (won, lost) = rated(rating(winner)?, rating(loser)?);
        for (puuid, change, win, other) in [(winner, won, 1, loser.as_str()), (loser.as_str(), lost, 0, winner)] {
            conn.execute(
                "UPDATE duel_players SET rating = rating + ?1, ranked_games = ranked_games + 1,
                    ranked_wins = ranked_wins + ?2, last_ranked_opponent = ?3 WHERE puuid = ?4",
                params![change, win, other, puuid],
            )?;
        }
        changes = if found.challenger.puuid == winner { (Some(won), Some(lost)) } else { (Some(lost), Some(won)) };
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

/// Puts `me` in the duel queue, or takes them out. A player with a duel to play cannot wait for another.
pub fn queue(conn: &Connection, me: &str, wait: bool, now: i64) -> rusqlite::Result<Result<(), Refused>> {
    if wait && busy(conn, me)? {
        return Ok(Err(Refused::Busy));
    }
    let changed = conn.execute(
        "UPDATE duel_players SET queued_at = CASE WHEN ?1 THEN COALESCE(queued_at, ?2) END WHERE puuid = ?3",
        params![wait, now, me],
    )?;
    Ok(if changed == 0 { Err(Refused::NotOnRift) } else { Ok(()) })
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

/// The ladder of `region`, the world's without one, with `me`'s place on it.
pub fn ladder(conn: &Connection, region: Option<&str>, me: Option<&str>) -> rusqlite::Result<DuelLadder> {
    let top = conn
        .prepare(
            "SELECT puuid, name, rating, ranked_games, ranked_wins FROM duel_players
             WHERE ranked_games > 0 AND (?1 IS NULL OR region = ?1) ORDER BY rating DESC, ranked_games DESC LIMIT ?2",
        )?
        .query_map(params![region, LADDER_TOP], |row| {
            let (games, wins): (u32, u32) = (row.get(3)?, row.get(4)?);
            Ok(DuelStanding {
                player: DuelPlayer { puuid: row.get(0)?, name: row.get(1)? },
                rating: row.get(2)?,
                record: DuelRecord { wins, losses: games - wins },
                rank: None,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    // Level ratings share a place.
    let mut ranked: Vec<DuelStanding> = Vec::with_capacity(top.len());
    for (i, mut standing) in top.into_iter().enumerate() {
        let level = ranked.last().filter(|above| above.rating == standing.rating).and_then(|above| above.rank);
        standing.rank = level.or(u32::try_from(i + 1).ok());
        ranked.push(standing);
    }
    let me = match me {
        Some(me) => standing(conn, me, region)?,
        None => None,
    };
    Ok(DuelLadder { top: ranked, me })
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
        assert_eq!((done.state, done.winner.as_deref(), done.rating_change), (DuelState::Finished, Some("ana"), None));

        let ana = at_home(&conn, "Ana", 602);
        assert_eq!((ana.record, ana.active, ana.last), (DuelRecord { wins: 1, losses: 0 }, None, Some(done)));
        assert_eq!(ana.versus.len(), 1);
        assert_eq!(
            (ana.versus[0].opponent.name.as_str(), ana.versus[0].record),
            ("Ben", DuelRecord { wins: 1, losses: 0 })
        );
        assert_eq!(ana.standing.rating, START_RATING, "a challenge does not move the ladder");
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
    fn the_queue_pairs_close_ratings_and_only_its_duels_move_the_ladder() {
        let conn = conn();
        here(&conn, &["Ana", "Ben", "Cy"], 0);
        conn.execute("UPDATE duel_players SET rating = 1600 WHERE puuid = 'cy'", []).unwrap();
        for name in ["ana", "ben", "cy"] {
            queue(&conn, name, true, 0).unwrap().unwrap();
        }
        let ana = at_home(&conn, "Ana", 1);
        let made = ana.active.clone().unwrap();
        assert_eq!((made.ranked, made.state, &made.terms), (true, DuelState::Accepted, &DuelTerms::queue()));
        assert_eq!([made.challenger.puuid.as_str(), made.opponent.puuid.as_str()], ["ana", "ben"]);
        assert!(!ana.queued && at_home(&conn, "Cy", 1).queued, "400 points away, Cy waits");

        report(&conn, "ana", &made.id, &won(5, "ben"), 50).unwrap().unwrap();
        let done = report(&conn, "ben", &made.id, &won(5, "ben"), 51).unwrap().unwrap();
        assert_eq!(done.rating_change, Some([-20, 20]), "level ratings, new players: half of 40 each way");
        let ben = at_home(&conn, "Ben", 52);
        assert_eq!(
            (ben.standing.rating, ben.standing.record, ben.standing.rank),
            (1220, DuelRecord { wins: 1, losses: 0 }, Some(1))
        );

        // The same two are not paired again straight away, however long they wait.
        here(&conn, &["Ana", "Ben", "Cy"], 60);
        for name in ["ana", "ben", "cy"] {
            queue(&conn, name, true, 60).unwrap().unwrap();
        }
        assert_eq!(at_home(&conn, "Ben", 61).active, None, "Ana just played him, Cy is 380 points away");
        here(&conn, &["Ana", "Ben", "Cy"], 80);
        here(&conn, &["Ana", "Ben", "Cy"], 99);
        let ben = at_home(&conn, "Ben", 100);
        let next = ben.active.unwrap();
        assert_eq!(
            [next.challenger.puuid.as_str(), next.opponent.puuid.as_str()],
            ["ben", "cy"],
            "the wait widened the gap"
        );
        assert!(at_home(&conn, "Ana", 101).queued);

        let top = ladder(&conn, Some("EUW1"), Some("ana")).unwrap();
        let places: Vec<_> = top.top.iter().map(|s| (s.player.name.as_str(), s.rating, s.rank)).collect();
        assert_eq!(places, [("Ben", 1220, Some(1)), ("Ana", 1180, Some(2))]);
        assert_eq!(top.me.unwrap().rank, Some(2));
        assert_eq!(ladder(&conn, Some("NA1"), None).unwrap().top, []);
        assert_eq!(ladder(&conn, None, None).unwrap().top.len(), 2);
    }

    #[test]
    fn a_player_whose_app_went_away_leaves_the_queue_and_reads_offline() {
        let conn = conn();
        here(&conn, &["Ana", "Ben"], 0);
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

    #[test]
    fn an_upset_moves_ratings_more_and_a_settled_player_moves_less() {
        assert_eq!(rated((1200, 0), (1200, 0)), (20, -20));
        assert_eq!(rated((1200, 0), (1600, 100)), (36, -18), "a new player beats a settled one 400 above");
        assert_eq!(rated((1600, 100), (1200, 100)), (2, -2));
    }
}

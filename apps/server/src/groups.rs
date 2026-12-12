//! The names players give the groups they queue with, shared by every member: one of them names
//! the group and all of them see the name.
//!
//! A group is its members' PUUIDs. Only a member may name it or read its name, and the latest
//! name stands.

use crit_types::GroupName;
use rusqlite::{Connection, params};

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS group_names (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    named_by TEXT NOT NULL,
    named_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
    key TEXT NOT NULL,
    puuid TEXT NOT NULL,
    PRIMARY KEY (key, puuid)
);
CREATE INDEX IF NOT EXISTS group_members_by_puuid ON group_members (puuid);
";

/// A premade is five at most, and a group is at least two.
const MEMBERS: std::ops::RangeInclusive<usize> = 2..=5;
/// The longest name kept, in characters: the length the app's field takes.
const NAME_LENGTH: usize = 32;

/// Why the server will not name the group.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    #[error("only a member can name a group")]
    NotAMember,
    #[error("a group is two to five players")]
    NotAGroup,
}

/// The members in the one order every member's app gives the same group, each once.
fn members(group: &GroupName) -> Vec<&str> {
    let mut members: Vec<&str> = group.members.iter().map(String::as_str).filter(|m| !m.is_empty()).collect();
    members.sort_unstable();
    members.dedup();
    members
}

/// Names the group for all its members, as `puuid` asks at `now`; an empty name takes the name
/// away.
pub fn name(conn: &mut Connection, puuid: &str, group: &GroupName, now: i64) -> rusqlite::Result<Result<(), Refused>> {
    let members = members(group);
    if !MEMBERS.contains(&members.len()) {
        return Ok(Err(Refused::NotAGroup));
    }
    if !members.contains(&puuid) {
        return Ok(Err(Refused::NotAMember));
    }
    let key = members.join("+");
    let name: String = group.name.trim().chars().take(NAME_LENGTH).collect();
    let tx = conn.transaction()?;
    if name.is_empty() {
        tx.execute("DELETE FROM group_names WHERE key = ?1", [&key])?;
        tx.execute("DELETE FROM group_members WHERE key = ?1", [&key])?;
    } else {
        tx.execute(
            "INSERT INTO group_names (key, name, named_by, named_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (key) DO UPDATE SET name = ?2, named_by = ?3, named_at = ?4",
            params![key, name, puuid, now],
        )?;
        for member in &members {
            tx.execute("INSERT OR IGNORE INTO group_members (key, puuid) VALUES (?1, ?2)", params![key, member])?;
        }
    }
    tx.commit()?;
    Ok(Ok(()))
}

/// The names of the groups `puuid` is a member of.
pub fn names(conn: &Connection, puuid: &str) -> rusqlite::Result<Vec<GroupName>> {
    let mut found = conn.prepare(
        "SELECT n.key, n.name FROM group_members m JOIN group_names n ON n.key = m.key
         WHERE m.puuid = ?1 ORDER BY n.key",
    )?;
    let rows = found.query_map([puuid], |row| {
        let (key, name): (String, String) = (row.get(0)?, row.get(1)?);
        Ok(GroupName { members: key.split('+').map(str::to_owned).collect(), name })
    })?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn group(members: &[&str], name: &str) -> GroupName {
        GroupName { members: members.iter().map(|&m| m.to_owned()).collect(), name: name.into() }
    }

    #[test]
    fn a_member_names_the_group_for_every_member_and_no_one_else() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();

        assert_eq!(name(&mut conn, "ana", &group(&["ben", "ana", "cy"], " Thursdays "), 1).unwrap(), Ok(()));
        let theirs = vec![group(&["ana", "ben", "cy"], "Thursdays")];
        assert_eq!(names(&conn, "ben").unwrap(), theirs, "another member sees it, whatever order their app gave");
        assert_eq!(names(&conn, "cy").unwrap(), theirs);
        assert_eq!(names(&conn, "dee").unwrap(), [], "not a member");

        let outsider = name(&mut conn, "dee", &group(&["ana", "ben", "cy"], "Mine now"), 2).unwrap();
        assert_eq!(outsider, Err(Refused::NotAMember));
        assert_eq!(name(&mut conn, "ana", &group(&["ana", "ana"], "Alone"), 2).unwrap(), Err(Refused::NotAGroup));
        let six = ["a", "b", "c", "d", "e", "f"];
        assert_eq!(name(&mut conn, "a", &group(&six, "Six"), 2).unwrap(), Err(Refused::NotAGroup));

        // The latest name stands, cut to what the app's field takes.
        let long = "x".repeat(50);
        assert_eq!(name(&mut conn, "cy", &group(&["cy", "ben", "ana"], &long), 3).unwrap(), Ok(()));
        assert_eq!(names(&conn, "ana").unwrap()[0].name.len(), NAME_LENGTH);
        let by: String = conn.query_row("SELECT named_by FROM group_names", [], |row| row.get(0)).unwrap();
        assert_eq!(by, "cy");

        // A smaller group of the same players has its own name.
        assert_eq!(name(&mut conn, "ana", &group(&["ana", "ben"], "Duo"), 4).unwrap(), Ok(()));
        assert_eq!(names(&conn, "ben").unwrap().len(), 2);
        assert_eq!(names(&conn, "cy").unwrap().len(), 1);

        assert_eq!(name(&mut conn, "ben", &group(&["ana", "ben", "cy"], "  "), 5).unwrap(), Ok(()));
        assert_eq!(names(&conn, "cy").unwrap(), [], "an empty name takes the name away");
    }
}

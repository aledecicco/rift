//! The groups the player keeps queuing with, found in the client's match history: who they are,
//! how the games together went, and what each of them plays in them. Kept in the app's data
//! folder, so the record grows past the page of games the client lists.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crit_types::{ChampionId, GroupName, Role};
use lcu::import::Rest;
use lcu::match_history::{self, Side, Sided};
use serde::{Deserialize, Serialize};

/// Games on the player's side before a teammate counts as someone they queue with: twice can be
/// matchmaking pairing the same strangers again.
const COMPANION_GAMES: usize = 3;
/// Games together before a group is shown.
const GROUP_GAMES: usize = 2;
/// Lineups listed for a group.
const LINEUPS: usize = 3;
/// Champions listed for each member.
const CHAMPIONS: usize = 5;

/// Every game the app has read a side of for one account, and the names the player gave their
/// groups there.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Book {
    /// Whose games these are, by PUUID.
    owner: String,
    games: BTreeMap<u64, Side>,
    /// By a group's key.
    names: BTreeMap<String, String>,
    /// The keys of the groups whose name here is the one all their members share.
    #[serde(default)]
    shared: BTreeSet<String>,
}

/// Games and wins.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Record {
    pub games: u32,
    pub wins: u32,
}

impl Record {
    fn add(&mut self, won: bool) {
        self.games += 1;
        self.wins += u32::from(won);
    }
}

/// A champion a member played in the group's games.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Played {
    pub champion: ChampionId,
    pub games: u32,
    pub wins: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Member {
    pub name: String,
    pub me: bool,
    /// The role they played most in the group's games.
    pub role: Option<Role>,
    /// Most played first.
    pub champions: Vec<Played>,
}

/// Champions the whole group played together more than once, one a member in the members' order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Lineup {
    pub picks: Vec<ChampionId>,
    pub games: u32,
    pub wins: u32,
}

/// A set of players the signed-in player keeps queuing with, and the games all of them were in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Group {
    /// What the group is named and found again by.
    pub key: String,
    /// The player's name for it.
    pub name: Option<String>,
    /// The player first.
    pub members: Vec<Member>,
    pub record: Record,
    /// The lineups played more than once, most won first.
    pub lineups: Vec<Lineup>,
    /// When they last played, in Unix milliseconds.
    pub last_played: i64,
    /// The run the group is on: wins in a row when positive, losses when negative.
    pub streak: i32,
}

/// What the groups screen shows.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Groups {
    /// Most games together first.
    pub groups: Vec<Group>,
    /// The player's games with no one they queue with.
    pub alone: Record,
}

/// Each account's book, by PUUID. No account reads another's, and each keeps its own while
/// another plays.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Shelf {
    books: BTreeMap<String, Book>,
}

impl Shelf {
    /// A missing or unreadable file starts a fresh books. A file from before each account had its
    /// own book holds one book, which stays its owner's.
    #[must_use]
    pub fn load(path: &Path) -> Self {
        let Ok(bytes) = std::fs::read(path) else { return Self::default() };
        if let Ok(books) = serde_json::from_slice(&bytes) {
            return books;
        }
        match serde_json::from_slice::<Book>(&bytes) {
            Ok(book) if !book.owner.is_empty() => Self { books: BTreeMap::from([(book.owner.clone(), book)]) },
            _ => Self::default(),
        }
    }

    /// # Errors
    /// When the folder cannot be created or the file written.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_vec(self).map_err(std::io::Error::other)?;
        // Written whole then renamed, so a crash never leaves half a file.
        let partial = path.with_extension("json.partial");
        std::fs::write(&partial, json)?;
        std::fs::rename(partial, path)
    }

    /// The book of the account `puuid`, started when it has none.
    fn of(&mut self, puuid: &str) -> &mut Book {
        self.books.entry(puuid.to_owned()).or_insert_with(|| Book { owner: puuid.to_owned(), ..Book::default() })
    }
}

/// A group's members as every member's app names them: the key's players and the player, in order.
fn members(puuid: &str, key: &str) -> Vec<String> {
    let mut members: Vec<String> = key.split('+').chain([puuid]).map(str::to_owned).collect();
    members.sort_unstable();
    members
}

impl Book {
    /// Brings the names here in line with `shared`, the names the server holds for the player's
    /// groups: a shared name stands over the one here, and a name that was shared and no longer
    /// is has been taken away by a member. Answers, by key, the names only this book has, for
    /// the server.
    fn share(&mut self, shared: &[GroupName]) -> Vec<(String, GroupName)> {
        let keys: Vec<String> = self.groups().groups.into_iter().map(|g| g.key).collect();
        let mut unsent = Vec::new();
        for key in keys {
            let members = members(&self.owner, &key);
            match shared.iter().find(|s| s.members == members) {
                Some(found) => {
                    self.names.insert(key.clone(), found.name.clone());
                    self.shared.insert(key);
                }
                None if self.shared.remove(&key) => {
                    self.names.remove(&key);
                }
                None => {
                    if let Some(name) = self.names.get(&key) {
                        unsent.push((key, GroupName { members, name: name.clone() }));
                    }
                }
            }
        }
        unsent
    }

    /// Games that counted, oldest first.
    fn counted(&self) -> Vec<&Side> {
        let mut games: Vec<&Side> = self.games.values().filter(|g| !g.remake).collect();
        games.sort_by_key(|g| (g.started_at, g.game_id));
        games
    }

    #[must_use]
    pub fn groups(&self) -> Groups {
        let games = self.counted();
        let mut seen: BTreeMap<&str, usize> = BTreeMap::new();
        for mate in games.iter().flat_map(|g| &g.with) {
            *seen.entry(&mate.puuid).or_default() += 1;
        }
        let mut alone = Record::default();
        let mut sets: BTreeSet<BTreeSet<&str>> = BTreeSet::new();
        for game in &games {
            let set: BTreeSet<&str> =
                game.with.iter().map(|m| m.puuid.as_str()).filter(|p| seen[p] >= COMPANION_GAMES).collect();
            if set.is_empty() {
                alone.add(game.won);
            } else {
                sets.insert(set);
            }
        }
        let mut groups: Vec<Group> = sets
            .into_iter()
            .filter_map(|set| {
                let together: Vec<&Side> = games
                    .iter()
                    .copied()
                    .filter(|g| set.iter().all(|p| g.with.iter().any(|m| m.puuid == *p)))
                    .collect();
                (together.len() >= GROUP_GAMES).then(|| self.group(&set, &together))
            })
            .collect();
        groups.sort_by_key(|g| std::cmp::Reverse((g.record.games, g.members.len())));
        Groups { groups, alone }
    }

    /// `set` with the games all of it was in, oldest first.
    fn group(&self, set: &BTreeSet<&str>, together: &[&Side]) -> Group {
        let key = set.iter().copied().collect::<Vec<_>>().join("+");
        let mut record = Record::default();
        for game in together {
            record.add(game.won);
        }
        let latest = together.last().map(|g| g.won);
        let run = together.iter().rev().take_while(|g| Some(g.won) == latest).count();
        let run = i32::try_from(run).unwrap_or(i32::MAX);
        let mut members = vec![member(true, together.iter().map(|g| (&g.me, g.won)))];
        members.extend(set.iter().map(|puuid| {
            member(false, together.iter().filter_map(|g| Some((g.with.iter().find(|m| m.puuid == *puuid)?, g.won))))
        }));
        let mut played: BTreeMap<Vec<ChampionId>, Record> = BTreeMap::new();
        for game in together {
            let picks = std::iter::once(Some(game.me.champion))
                .chain(set.iter().map(|puuid| game.with.iter().find(|m| m.puuid == *puuid).map(|m| m.champion)))
                .collect::<Option<Vec<_>>>();
            if let Some(picks) = picks {
                played.entry(picks).or_default().add(game.won);
            }
        }
        let mut lineups: Vec<Lineup> = played
            .into_iter()
            .filter(|(_, r)| r.games > 1)
            .map(|(picks, r)| Lineup { picks, games: r.games, wins: r.wins })
            .collect();
        lineups.sort_by_key(|l| (std::cmp::Reverse(l.wins), l.games));
        lineups.truncate(LINEUPS);
        Group {
            lineups,
            name: self.names.get(&key).cloned(),
            key,
            members,
            record,
            last_played: together.last().map_or(0, |g| g.started_at),
            streak: if latest == Some(true) { run } else { -run },
        }
    }
}

/// One member from their lines in the group's games, oldest first.
fn member<'a>(me: bool, lines: impl Iterator<Item = (&'a Sided, bool)>) -> Member {
    let mut name = String::new();
    let mut roles: BTreeMap<Role, u32> = BTreeMap::new();
    let mut champions: BTreeMap<ChampionId, Record> = BTreeMap::new();
    for (line, won) in lines {
        // The latest game's: a Riot ID can change.
        name.clone_from(&line.name);
        if let Some(role) = line.role {
            *roles.entry(role).or_default() += 1;
        }
        champions.entry(line.champion).or_default().add(won);
    }
    let mut champions: Vec<Played> =
        champions.into_iter().map(|(champion, r)| Played { champion, games: r.games, wins: r.wins }).collect();
    champions.sort_by_key(|p| (std::cmp::Reverse(p.games), std::cmp::Reverse(p.wins)));
    champions.truncate(CHAMPIONS);
    Member { name, me, role: roles.into_iter().max_by_key(|(_, games)| *games).map(|(role, _)| role), champions }
}

/// The books on disk.
#[derive(Debug)]
pub struct Store {
    path: PathBuf,
    book: Mutex<Shelf>,
}

impl Store {
    #[must_use]
    pub fn open(path: PathBuf) -> Self {
        Self { book: Mutex::new(Shelf::load(&path)), path }
    }

    fn book(&self) -> std::sync::MutexGuard<'_, Shelf> {
        self.book.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The groups of the account `puuid`.
    #[must_use]
    pub fn groups(&self, puuid: &str) -> Groups {
        self.book().books.get(puuid).map_or_default(Book::groups)
    }

    /// Names the group `key` of the account `puuid`; an empty name takes its name away.
    ///
    /// # Errors
    /// When the books cannot be saved.
    pub fn name(&self, puuid: &str, key: &str, name: &str) -> std::io::Result<()> {
        let mut books = self.book();
        let book = books.of(puuid);
        match name.trim() {
            "" => book.names.remove(key),
            name => book.names.insert(key.to_owned(), name.to_owned()),
        };
        books.save(&self.path)
    }

    /// The members of the group `key` of the account `puuid`, as the server knows a group.
    #[must_use]
    pub fn members(puuid: &str, key: &str) -> Vec<String> {
        members(puuid, key)
    }

    /// Takes `shared`, the names the server holds for the groups of the account `puuid`, over the
    /// ones here, and answers by key the names only this computer has, for the server.
    pub fn share(&self, puuid: &str, shared: &[GroupName]) -> Vec<(String, GroupName)> {
        let mut books = self.book();
        let before = books.of(puuid).clone();
        let unsent = books.of(puuid).share(shared);
        if *books.of(puuid) != before
            && let Err(e) = books.save(&self.path)
        {
            eprintln!("could not save the groups: {e}");
        }
        unsent
    }

    /// Notes that the server holds the name of the group `key` of the account `puuid` as it is
    /// here, or that it holds none any more.
    pub fn sent(&self, puuid: &str, key: &str) {
        let mut books = self.book();
        let book = books.of(puuid);
        let changed =
            if book.names.contains_key(key) { book.shared.insert(key.to_owned()) } else { book.shared.remove(key) };
        if changed && let Err(e) = books.save(&self.path) {
            eprintln!("could not save the groups: {e}");
        }
    }

    /// Reads the games the client lists for `puuid` that the book does not hold yet. A game the
    /// client does not answer is left for the next time.
    pub async fn refresh(&self, rest: &Rest, puuid: &str) {
        let Ok(list) = match_history::latest(rest).await else { return };
        let missing: Vec<u64> = {
            let mut books = self.book();
            let book = books.of(puuid);
            match_history::listed_ids(&list).into_iter().filter(|id| !book.games.contains_key(id)).collect()
        };
        let mut read = Vec::new();
        for id in missing {
            if let Ok(Some(game)) = match_history::game(rest, id).await
                && let Some(side) = match_history::side(&game, puuid)
            {
                read.push(side);
            }
        }
        if read.is_empty() {
            return;
        }
        let mut books = self.book();
        books.of(puuid).games.extend(read.into_iter().map(|side| (side.game_id, side)));
        if let Err(e) = books.save(&self.path) {
            eprintln!("could not save the groups: {e}");
        }
    }
}

#[must_use]
pub fn book_path(data_dir: &Path) -> PathBuf {
    data_dir.join("groups.json")
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn sided(puuid: &str, champion: u32, role: Role) -> Sided {
        Sided { puuid: puuid.into(), name: puuid.to_uppercase(), champion: ChampionId(champion), role: Some(role) }
    }

    /// Game `id` on Ahri mid, with each of `with` on the bottom lane.
    fn game(id: u64, won: bool, with: &[(&str, u32)]) -> Side {
        Side {
            game_id: id,
            started_at: i64::try_from(id).unwrap() * 1_000,
            won,
            remake: false,
            me: sided("me", 103, Role::Middle),
            with: with.iter().map(|(p, c)| sided(p, *c, Role::Bottom)).collect(),
        }
    }

    fn book(games: Vec<Side>) -> Book {
        Book { owner: "me".into(), games: games.into_iter().map(|g| (g.game_id, g)).collect(), ..Book::default() }
    }

    #[test]
    fn a_group_is_the_people_who_keep_being_on_the_players_side() {
        let found = book(vec![
            game(1, true, &[("ana", 222), ("ben", 412), ("stranger-1", 1)]),
            game(2, true, &[("ana", 222), ("ben", 412), ("stranger-2", 1)]),
            game(3, false, &[("ana", 51), ("ben", 412)]),
            game(4, true, &[("ana", 222), ("stranger-1", 1)]),
            game(5, false, &[("stranger-3", 1)]),
            Side { remake: true, ..game(6, false, &[("ana", 222), ("ben", 412)]) },
        ])
        .groups();
        // Ana was there four times and Ben three; a stranger met twice is not someone they queue with.
        let shown: Vec<_> = found.groups.iter().map(|g| (g.key.as_str(), g.record, g.streak)).collect();
        assert_eq!(
            shown,
            [("ana", Record { games: 4, wins: 3 }, 1), ("ana+ben", Record { games: 3, wins: 2 }, -1)],
            "the duo's record counts the trio's games"
        );
        assert_eq!(found.alone, Record { games: 1, wins: 0 });

        // Ahri, Jinx and Thresh twice; the game Ana played another champion is a lineup of its own.
        assert_eq!(
            found.groups[1].lineups,
            [Lineup { picks: vec![ChampionId(103), ChampionId(222), ChampionId(412)], games: 2, wins: 2 }]
        );
        assert_eq!(
            found.groups[0].lineups[0],
            Lineup { picks: vec![ChampionId(103), ChampionId(222)], games: 3, wins: 3 }
        );
        let trio = &found.groups[1];
        assert_eq!(trio.last_played, 3_000);
        let names: Vec<_> = trio.members.iter().map(|m| (m.name.as_str(), m.me, m.role)).collect();
        assert_eq!(
            names,
            [("ME", true, Some(Role::Middle)), ("ANA", false, Some(Role::Bottom)), ("BEN", false, Some(Role::Bottom))]
        );
        assert_eq!(
            trio.members[1].champions,
            [
                Played { champion: ChampionId(222), games: 2, wins: 2 },
                Played { champion: ChampionId(51), games: 1, wins: 0 }
            ]
        );
    }

    #[test]
    fn two_games_with_someone_make_no_group() {
        let found = book(vec![game(1, true, &[("ana", 222)]), game(2, true, &[("ana", 222)])]).groups();
        assert_eq!(found, Groups { groups: vec![], alone: Record { games: 2, wins: 2 } });
    }

    #[tokio::test]
    async fn reads_new_games_from_the_client_keeps_them_and_names_a_group() {
        let full = |id: u64| {
            json!({
                "gameId": id, "gameCreation": id, "gameType": "MATCHED_GAME",
                "participants": [
                    { "participantId": 1, "teamId": 100, "championId": 103, "stats": { "win": true, "champLevel": 1, "kills": 0, "deaths": 0, "assists": 0, "totalMinionsKilled": 0, "neutralMinionsKilled": 0 }, "timeline": { "lane": "MIDDLE", "role": "SOLO" } },
                    { "participantId": 2, "teamId": 100, "championId": 222, "stats": { "win": true, "champLevel": 1, "kills": 0, "deaths": 0, "assists": 0, "totalMinionsKilled": 0, "neutralMinionsKilled": 0 }, "timeline": { "lane": "BOTTOM", "role": "DUO_CARRY" } }
                ],
                "participantIdentities": [
                    { "participantId": 1, "player": { "puuid": "me", "gameName": "Me" } },
                    { "participantId": 2, "player": { "puuid": "ana", "gameName": "Ana" } }
                ]
            })
        };
        let server = MockServer::start().await;
        Mock::given(path("/lol-match-history/v1/products/lol/current-summoner/matches"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "games": { "games": [
                { "gameId": 1 }, { "gameId": 2 }, { "gameId": 3 }, { "gameId": 4 }
            ] } })))
            .mount(&server)
            .await;
        for id in 1..=3 {
            Mock::given(path(format!("/lol-match-history/v1/games/{id}")))
                .respond_with(ResponseTemplate::new(200).set_body_json(full(id)))
                .expect(1)
                .mount(&server)
                .await;
        }
        let rest = Rest::new(server.uri(), "Basic x".into()).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(book_path(dir.path()));

        store.refresh(&rest, "me").await;
        // A second look asks only for the game the client did not answer.
        store.refresh(&rest, "me").await;
        let found = store.groups("me");
        assert_eq!((found.groups.len(), found.groups[0].record), (1, Record { games: 3, wins: 3 }));
        assert_eq!(found.groups[0].members[1].name, "Ana");

        store.name("me", "ana", " Thursdays ").unwrap();
        let reopened = Store::open(book_path(dir.path()));
        assert_eq!(reopened.groups("me").groups[0].name.as_deref(), Some("Thursdays"));

        // Another account's games are not this one's, and the first keeps its own meanwhile.
        let other = MockServer::start().await;
        Mock::given(path("/lol-match-history/v1/products/lol/current-summoner/matches"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "games": { "games": [] } })))
            .mount(&other)
            .await;
        reopened.refresh(&Rest::new(other.uri(), "Basic x".into()).unwrap(), "someone-else").await;
        assert_eq!(reopened.groups("someone-else"), Groups::default());
        assert_eq!(reopened.groups("me").groups[0].name.as_deref(), Some("Thursdays"));

        // The name only this computer has goes to the server, once.
        let ours = || GroupName { members: vec!["ana".into(), "me".into()], name: "Thursdays".into() };
        assert_eq!(reopened.share("me", &[]), [("ana".to_owned(), ours())]);
        reopened.sent("me", "ana");
        assert_eq!(reopened.share("me", &[ours()]), []);
        // A member renames it: their name stands here too.
        assert_eq!(reopened.share("me", &[GroupName { name: "Fridays".into(), ..ours() }]), []);
        assert_eq!(reopened.groups("me").groups[0].name.as_deref(), Some("Fridays"));
        // A member takes the name away: it is not sent back.
        assert_eq!(reopened.share("me", &[]), []);
        assert_eq!(reopened.groups("me").groups[0].name, None);

        reopened.name("me", "ana", "Mondays").unwrap();
        reopened.name("me", "ana", "").unwrap();
        assert_eq!(reopened.groups("me").groups[0].name, None);

        // A file from before each account had its own book stays its owner's.
        let before = book_path(dir.path()).with_file_name("before.json");
        std::fs::write(&before, r#"{"owner":"me","games":{},"names":{"ana":"Thursdays"}}"#).unwrap();
        assert_eq!(Shelf::load(&before).books["me"].names["ana"], "Thursdays");
    }
}

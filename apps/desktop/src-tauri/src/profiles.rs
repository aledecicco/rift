//! Summoner profiles: ranks and recent matches for a Riot ID. They come from the Rift server,
//! which holds the Riot API key, and from a deterministic mock until that server exists.

use lcu::scoreboard::{Line, Teams};
use rift_types::{
    ChampionId, MatchDetail, MatchSummary, PlayerDetail, Profile, RankedEntry, RankedQueue, Region, RiotId, Role,
    TeamDetail, Tier,
};
use serde::Serialize;

use crate::ddragon::{Catalog, GameData, Item, SummonerSpell};
use crate::stats::splitmix64;

/// A profile with its item and spell ids resolved for display.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ProfileView {
    /// Made up by the mock, not looked up on Riot.
    pub mocked: bool,
    pub riot_id: RiotId,
    pub region: Region,
    pub level: u32,
    pub profile_icon: u32,
    pub ranked: Vec<RankedEntry>,
    pub matches: Vec<MatchView>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MatchView {
    pub id: String,
    pub queue_id: u16,
    pub started_at: i64,
    pub duration_seconds: u32,
    pub champion: ChampionId,
    pub role: Option<Role>,
    pub win: bool,
    pub remake: bool,
    pub kills: u16,
    pub deaths: u16,
    pub assists: u16,
    pub creep_score: u32,
    /// The six slots in order, empty slots left out.
    pub items: Vec<Item>,
    pub trinket: Option<Item>,
    pub summoner_spells: Vec<SummonerSpell>,
}

/// Both teams of a match with item and spell ids resolved for display.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MatchDetailView {
    pub id: String,
    pub queue_id: u16,
    pub started_at: i64,
    pub duration_seconds: u32,
    /// Blue side first, then red.
    pub teams: [TeamView; 2],
}

/// One side of a game for display, whether from Riot's record of it or the player's own.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TeamView {
    /// `None` when the game's end was not seen.
    pub win: Option<bool>,
    pub players: Vec<PlayerView>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlayerView {
    /// The player whose game it is.
    pub owner: bool,
    /// `None` for bots.
    pub riot_id: Option<RiotId>,
    /// `ChampionId(0)` for a champion this patch does not have.
    pub champion: ChampionId,
    /// The skin worn, by Data Dragon skin number; `None` for the default, as in Riot's records.
    pub skin: Option<u16>,
    pub role: Option<Role>,
    pub champion_level: u8,
    pub kills: u16,
    pub deaths: u16,
    pub assists: u16,
    pub creep_score: u32,
    /// `None` when the game did not show it.
    pub gold: Option<u32>,
    /// Damage dealt to champions; `None` when the game did not show it, as for the ones below.
    pub damage: Option<u32>,
    pub damage_taken: Option<u32>,
    /// Damage dealt to turrets, and to objectives (turrets, inhibitors and epic monsters).
    pub damage_turrets: Option<u32>,
    pub damage_objectives: Option<u32>,
    pub vision: Option<u32>,
    pub wards_placed: Option<u32>,
    pub wards_killed: Option<u32>,
    /// The six slots in order, empty slots left out.
    pub items: Vec<Item>,
    pub trinket: Option<Item>,
    pub summoner_spells: Vec<SummonerSpell>,
}

/// The six slots without the empty ones, then the trinket. Leaves out ids the current patch no
/// longer has, such as items removed since the match.
fn resolve_items(ids: &[u32; 7], data: &GameData) -> (Vec<Item>, Option<Item>) {
    let item = |id: &u32| data.items.get(id).cloned();
    (ids[..6].iter().filter_map(item).collect(), item(&ids[6]))
}

fn resolve_spells(ids: [u32; 2], data: &GameData) -> Vec<SummonerSpell> {
    ids.iter().filter_map(|id| data.summoner_spells.get(id).cloned()).collect()
}

#[must_use]
pub fn resolve(profile: Profile, data: &GameData, mocked: bool) -> ProfileView {
    ProfileView {
        mocked,
        riot_id: profile.riot_id,
        region: profile.region,
        level: profile.level,
        profile_icon: profile.profile_icon,
        ranked: profile.ranked,
        matches: profile.matches.into_iter().map(|m| resolve_match(m, data)).collect(),
    }
}

/// One player's side of a game, from a profile or the client's match history, resolved for display.
#[must_use]
pub fn resolve_match(m: MatchSummary, data: &GameData) -> MatchView {
    let (items, trinket) = resolve_items(&m.items, data);
    MatchView {
        items,
        trinket,
        summoner_spells: resolve_spells(m.summoner_spells, data),
        id: m.id,
        queue_id: m.queue_id,
        started_at: m.started_at,
        duration_seconds: m.duration_seconds,
        champion: m.champion,
        role: m.role,
        win: m.win,
        remake: m.remake,
        kills: m.kills,
        deaths: m.deaths,
        assists: m.assists,
        creep_score: m.creep_score,
    }
}

/// Marks `owner`'s line, by Riot ID without regard to case.
#[must_use]
pub fn resolve_detail(detail: MatchDetail, owner: &RiotId, data: &GameData) -> MatchDetailView {
    let key = |id: &RiotId| (id.game_name.to_lowercase(), id.tag_line.to_lowercase());
    let owner = key(owner);
    let player = |p: PlayerDetail| {
        let (items, trinket) = resolve_items(&p.items, data);
        PlayerView {
            owner: p.riot_id.as_ref().is_some_and(|id| key(id) == owner),
            items,
            trinket,
            summoner_spells: resolve_spells(p.summoner_spells, data),
            riot_id: p.riot_id,
            champion: p.champion,
            skin: None,
            role: p.role,
            champion_level: p.champion_level,
            kills: p.kills,
            deaths: p.deaths,
            assists: p.assists,
            creep_score: p.creep_score,
            gold: Some(p.gold),
            damage: Some(p.damage),
            damage_taken: p.damage_taken,
            damage_turrets: None,
            damage_objectives: None,
            vision: p.vision,
            wards_placed: p.wards_placed,
            wards_killed: p.wards_killed,
        }
    };
    MatchDetailView {
        id: detail.id,
        queue_id: detail.queue_id,
        started_at: detail.started_at,
        duration_seconds: detail.duration_seconds,
        teams: detail
            .teams
            .map(|t| TeamView { win: Some(t.win), players: t.players.into_iter().map(player).collect() }),
    }
}

/// Both teams of one of the player's recorded games for display, as the game showed them, the
/// player's own line marked.
#[must_use]
pub fn resolve_teams(teams: Teams, catalog: &Catalog, data: &GameData) -> [TeamView; 2] {
    let player = |l: Line| {
        let (items, trinket) = resolve_items(&l.items, data);
        PlayerView {
            owner: l.me,
            riot_id: l.riot_id,
            champion: catalog.champions.iter().find(|c| c.slug == l.champion).map_or(ChampionId(0), |c| c.id),
            skin: l.skin,
            role: l.role,
            champion_level: l.level,
            kills: l.kills,
            deaths: l.deaths,
            assists: l.assists,
            creep_score: l.cs,
            gold: l.gold,
            damage: l.damage,
            damage_taken: l.damage_taken,
            damage_turrets: l.damage_turrets,
            damage_objectives: l.damage_objectives,
            vision: l.vision,
            wards_placed: l.wards_placed,
            wards_killed: l.wards_killed,
            items,
            trinket,
            summoner_spells: l.spells.map_or_default(|s| resolve_spells(s, data)),
        }
    };
    teams.map(|t| TeamView { win: t.won, players: t.players.into_iter().map(player).collect() })
}

const MOCK_MATCHES: u64 = 20;
const ARAM: u16 = 450;
/// Mostly ranked solo, some flex, normals and ARAM.
const MOCK_QUEUES: [u16; 8] = [420, 420, 420, 420, 440, 400, 490, ARAM];
const FLASH: u32 = 4;
const STEALTH_WARD: u32 = 3340;
/// A made-up player's name is one word of each, so no real player is named.
const MOCK_ADJECTIVES: [&str; 16] = [
    "Amber", "Brisk", "Copper", "Dusky", "Ember", "Frosty", "Gilded", "Hollow", "Ivory", "Jaded", "Lunar", "Mossy",
    "Quiet", "Rusty", "Silent", "Velvet",
];
const MOCK_NOUNS: [&str; 16] = [
    "Anvil", "Badger", "Cinder", "Drift", "Fern", "Grove", "Heron", "Kettle", "Lantern", "Marrow", "Nettle", "Otter",
    "Pike", "Quill", "Thistle", "Wren",
];

/// Repeatable numbers below each call's bound, seeded by `key`.
fn sequence(key: &str) -> impl FnMut(u64) -> u64 {
    let mut seed = key.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3));
    move |bound| {
        seed = splitmix64(seed);
        seed % bound.max(1)
    }
}

/// Items worth a slot in a made-up build.
fn finished_items(data: &GameData) -> Vec<u32> {
    data.items.values().filter(|i| i.finished && i.gold >= 2_200 && !i.has_tag("Consumable")).map(|i| i.id).collect()
}

/// One finished item per six minutes, and a ward on Summoner's Rift.
#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo small bounds")]
fn mock_items(role: Option<Role>, minutes: u32, finished: &[u32], next: &mut impl FnMut(u64) -> u64) -> [u32; 7] {
    let mut items = [0; 7];
    for slot in items.iter_mut().take((minutes as usize / 6).min(6)) {
        *slot = finished.get(next(finished.len() as u64) as usize).copied().unwrap_or(0);
    }
    items[6] = if role.is_some() { STEALTH_WARD } else { 0 };
    items
}

const fn cs_per_minute(role: Option<Role>) -> u32 {
    match role {
        Some(Role::Utility) => 1,
        Some(Role::Jungle) => 5,
        None => 3,
        Some(_) => 6,
    }
}

/// A made-up vision score a minute, in tenths: supports ward the most.
const fn vision_per_minute(role: Option<Role>) -> u32 {
    match role {
        Some(Role::Utility) => 20,
        Some(Role::Jungle) => 12,
        _ => 7,
    }
}

/// The same profile for the same Riot ID on every run, built from this patch's champions and
/// items. `now` is Unix time in milliseconds; matches go back from it.
#[must_use]
#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo small bounds")]
pub fn mock(riot_id: &RiotId, region: Region, now: i64, champions: &[ChampionId], data: &GameData) -> Profile {
    let key = format!("{}#{}@{}", riot_id.game_name, riot_id.tag_line, region.as_str()).to_lowercase();
    let mut next = sequence(&key);

    let main = Role::ALL[next(5) as usize];
    let pool: Vec<ChampionId> = (0..3).map(|_| champions[next(champions.len() as u64) as usize]).collect();
    let mut ranked = Vec::new();
    // One player in five has not played ranked this season.
    if next(5) > 0 {
        ranked.push(mock_entry(RankedQueue::Solo, &mut next));
        if next(2) == 0 {
            ranked.push(mock_entry(RankedQueue::Flex, &mut next));
        }
    }

    let finished = finished_items(data);
    let mut started_at = now;
    let first_id = 7_200_000_000 + next(1_000_000_000);
    let matches = (0..MOCK_MATCHES)
        .map(|i| {
            let queue_id = MOCK_QUEUES[next(MOCK_QUEUES.len() as u64) as usize];
            let duration_seconds = 15 * 60 + next(25 * 60) as u32;
            started_at -= i64::from(duration_seconds) * 1_000 + (10 + next(600)).cast_signed() * 60_000;
            let role = (queue_id != ARAM).then(|| if next(5) == 0 { Role::ALL[next(5) as usize] } else { main });
            let minutes = duration_seconds / 60;
            let items = mock_items(role, minutes, &finished, &mut next);
            MatchSummary {
                id: format!("{}_{}", region.as_str(), first_id - i * 7),
                queue_id,
                started_at,
                duration_seconds,
                champion: pool[next(pool.len() as u64) as usize],
                role,
                win: next(100) < 52,
                remake: false,
                kills: next(14) as u16,
                deaths: next(11) as u16,
                assists: next(18) as u16,
                creep_score: minutes * cs_per_minute(role) + next(u64::from(minutes) * 2) as u32,
                items,
                summoner_spells: [FLASH, role_spell(role)],
            }
        })
        .collect();

    Profile {
        riot_id: riot_id.clone(),
        region,
        level: 30 + next(570) as u32,
        profile_icon: next(29) as u32,
        ranked,
        matches,
    }
}

/// Both teams of a game in `owner`'s mock profile: the owner's line as the profile shows it, and
/// nine made-up players, the same for the same game on every run. `None` for a game the mock
/// profile does not have.
#[must_use]
#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo small bounds")]
pub fn mock_detail(
    owner: &RiotId,
    region: Region,
    now: i64,
    match_id: &str,
    champions: &[ChampionId],
    data: &GameData,
) -> Option<MatchDetail> {
    let m = mock(owner, region, now, champions, data).matches.into_iter().find(|m| m.id == match_id)?;
    let mut next = sequence(match_id);
    let minutes = m.duration_seconds / 60;
    let finished = finished_items(data);

    // Champions other than the owner's, none twice while the list has enough.
    let mut others: Vec<ChampionId> = champions.iter().copied().filter(|c| *c != m.champion).collect();
    for k in 0..others.len().min(9) {
        let pick = k + next((others.len() - k) as u64) as usize;
        others.swap(k, pick);
    }
    let first_name = next(MOCK_ADJECTIVES.len() as u64) as usize;
    let ours = next(2) as usize;
    let slot = match m.role {
        Some(role) => Role::ALL.iter().position(|r| *r == role).unwrap_or(0),
        None => next(5) as usize,
    };

    let mut made_up = 0;
    let teams = [0, 1].map(|side| {
        let players = (0..5)
            .map(|s| {
                let role = m.role.map(|_| Role::ALL[s]);
                if side == ours && s == slot {
                    let line = mock_player(owner.clone(), role, m.champion, minutes, &finished, &mut next);
                    return PlayerDetail {
                        kills: m.kills,
                        deaths: m.deaths,
                        assists: m.assists,
                        creep_score: m.creep_score,
                        items: m.items,
                        summoner_spells: m.summoner_spells,
                        ..line
                    };
                }
                let adjective = MOCK_ADJECTIVES[(first_name + made_up) % MOCK_ADJECTIVES.len()];
                let noun = MOCK_NOUNS[next(MOCK_NOUNS.len() as u64) as usize];
                let name =
                    RiotId { game_name: format!("{adjective} {noun}"), tag_line: (1_000 + next(9_000)).to_string() };
                let champion = others.get(made_up % others.len().max(1)).copied().unwrap_or(m.champion);
                made_up += 1;
                mock_player(name, role, champion, minutes, &finished, &mut next)
            })
            .collect();
        TeamDetail { win: (side == ours) == m.win, players }
    });

    Some(MatchDetail {
        id: m.id,
        queue_id: m.queue_id,
        started_at: m.started_at,
        duration_seconds: m.duration_seconds,
        teams,
    })
}

#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo small bounds")]
fn mock_player(
    riot_id: RiotId,
    role: Option<Role>,
    champion: ChampionId,
    minutes: u32,
    finished: &[u32],
    next: &mut impl FnMut(u64) -> u64,
) -> PlayerDetail {
    let kills = next(12) as u16;
    PlayerDetail {
        riot_id: Some(riot_id),
        champion,
        role,
        champion_level: (6 + minutes / 3 + next(3) as u32).min(18) as u8,
        kills,
        deaths: next(10) as u16,
        assists: next(16) as u16,
        creep_score: minutes * cs_per_minute(role) + next(u64::from(minutes) * 2) as u32,
        gold: minutes * 380 + u32::from(kills) * 300 + next(2_000) as u32,
        damage: minutes * 600 + next(u64::from(minutes) * 500) as u32,
        damage_taken: Some(minutes * 700 + next(u64::from(minutes) * 400) as u32),
        vision: Some(minutes * vision_per_minute(role) / 10 + next(10) as u32),
        wards_placed: Some(minutes * vision_per_minute(role) / 25 + next(4) as u32),
        wards_killed: Some(minutes * vision_per_minute(role) / 60 + next(3) as u32),
        items: mock_items(role, minutes, finished, next),
        summoner_spells: [FLASH, role_spell(role)],
    }
}

#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo small bounds")]
fn mock_entry(queue: RankedQueue, next: &mut impl FnMut(u64) -> u64) -> RankedEntry {
    use Tier::{Bronze, Challenger, Diamond, Emerald, Gold, Grandmaster, Iron, Master, Platinum, Silver};
    // Weighted towards the middle of the ladder, like the real one.
    const TIERS: [Tier; 16] = [
        Iron,
        Bronze,
        Bronze,
        Silver,
        Silver,
        Silver,
        Gold,
        Gold,
        Gold,
        Platinum,
        Platinum,
        Emerald,
        Emerald,
        Diamond,
        Master,
        Grandmaster,
    ];
    let tier = if next(500) == 0 { Challenger } else { TIERS[next(16) as usize] };
    let wins = 10 + next(200) as u32;
    RankedEntry {
        queue,
        tier,
        division: if tier.has_divisions() { 1 + next(4) as u8 } else { 1 },
        league_points: if tier.has_divisions() { next(100) as u16 } else { next(1_200) as u16 },
        wins,
        losses: wins - wins / 10 + next(u64::from(wins / 5)) as u32,
    }
}

const fn role_spell(role: Option<Role>) -> u32 {
    match role {
        Some(Role::Top) => 12,           // Teleport
        Some(Role::Jungle) => 11,        // Smite
        Some(Role::Bottom) => 7,         // Heal
        Some(Role::Utility) => 3,        // Exhaust
        Some(Role::Middle) | None => 14, // Ignite
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ddragon;

    const NOW: i64 = 1_796_400_000_000;

    fn faker() -> RiotId {
        RiotId::parse("Hide on bush#KR1").unwrap()
    }

    fn champions() -> Vec<ChampionId> {
        vec![ChampionId(62), ChampionId(103)]
    }

    #[tokio::test]
    async fn the_mock_is_stable_per_player_and_ignores_case() {
        let data = ddragon::tests::game_data().await;
        let a = mock(&faker(), Region::Kr, NOW, &champions(), &data);
        let upper = RiotId { game_name: "HIDE ON BUSH".into(), tag_line: "kr1".into() };

        assert_eq!(a, mock(&faker(), Region::Kr, NOW, &champions(), &data));
        assert_eq!(a.matches, mock(&upper, Region::Kr, NOW, &champions(), &data).matches);
        assert_ne!(a.matches, mock(&faker(), Region::Euw1, NOW, &champions(), &data).matches);
    }

    #[tokio::test]
    async fn mock_matches_are_plausible() {
        let data = ddragon::tests::game_data().await;
        for name in ["Hide on bush#KR1", "Caps#EUW", "Doublelift#NA1", "Someone#1234", "Another#EUNE"] {
            let profile = mock(&RiotId::parse(name).unwrap(), Region::Euw1, NOW, &champions(), &data);
            assert_eq!(profile.matches.len(), 20);
            let mut last = NOW;
            for m in &profile.matches {
                assert!(m.started_at + i64::from(m.duration_seconds) * 1_000 < last, "newest first, no overlap");
                last = m.started_at;
                assert!((15 * 60..40 * 60).contains(&m.duration_seconds));
                assert!(champions().contains(&m.champion));
                assert_eq!(m.role.is_none(), m.queue_id == ARAM);
                assert!(m.items[..6].iter().all(|id| *id == 0 || data.items[id].finished), "{name}: {:?}", m.items);
            }
            for entry in &profile.ranked {
                assert!((1..=4).contains(&entry.division));
                assert!(entry.tier.has_divisions() || entry.division == 1);
                let rate = f64::from(entry.wins) / f64::from(entry.wins + entry.losses);
                assert!((0.4..0.6).contains(&rate), "{name}: {entry:?}");
            }
        }
    }

    #[tokio::test]
    async fn resolving_drops_what_the_patch_no_longer_has() {
        let data = ddragon::tests::game_data().await;
        let mut profile = mock(&faker(), Region::Kr, NOW, &champions(), &data);
        let first = &mut profile.matches[0];
        first.items = [3089, 0, 999_999, 0, 0, 0, STEALTH_WARD];
        first.summoner_spells = [FLASH, 999];

        let view = resolve(profile, &data, true);

        let m = &view.matches[0];
        assert_eq!(m.items.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), ["Rabadon's Deathcap"]);
        assert_eq!(m.trinket.as_ref().map(|i| i.name.as_str()), Some("Stealth Ward"));
        assert_eq!(m.summoner_spells.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Flash"]);
        assert_eq!(view.matches.len(), 20);
    }

    #[tokio::test]
    async fn mock_details_hold_the_profiles_line_and_nine_made_up_players() {
        let data = ddragon::tests::game_data().await;
        let champions: Vec<ChampionId> = (1..=40).map(ChampionId).collect();
        for name in ["Hide on bush#KR1", "Caps#EUW", "Someone#1234"] {
            let owner = RiotId::parse(name).unwrap();
            for m in mock(&owner, Region::Euw1, NOW, &champions, &data).matches {
                let detail = mock_detail(&owner, Region::Euw1, NOW, &m.id, &champions, &data).unwrap();

                assert_eq!(Some(&detail), mock_detail(&owner, Region::Euw1, NOW, &m.id, &champions, &data).as_ref());
                assert_eq!(
                    (&detail.id, detail.queue_id, detail.duration_seconds),
                    (&m.id, m.queue_id, m.duration_seconds)
                );
                let players: Vec<&PlayerDetail> = detail.teams.iter().flat_map(|t| &t.players).collect();
                let lines: Vec<_> = players.iter().filter(|p| p.riot_id.as_ref() == Some(&owner)).collect();
                let [line] = lines[..] else { panic!("{name}: one line for the owner") };
                assert_eq!(
                    (line.champion, line.role, line.kills, line.deaths, line.assists, line.creep_score),
                    (m.champion, m.role, m.kills, m.deaths, m.assists, m.creep_score)
                );
                assert_eq!((line.items, line.summoner_spells), (m.items, m.summoner_spells));
                let ours = detail.teams.iter().position(|t| t.players.iter().any(|p| std::ptr::eq(p, *line))).unwrap();
                assert_eq!((detail.teams[ours].win, detail.teams[1 - ours].win), (m.win, !m.win));

                let roles = if m.role.is_some() { Role::ALL.map(Some) } else { [None; 5] };
                for team in &detail.teams {
                    assert_eq!(team.players.iter().map(|p| p.role).collect::<Vec<_>>(), roles, "{name}");
                }
                let names: std::collections::HashSet<_> =
                    players.iter().filter_map(|p| p.riot_id.as_ref().map(|id| &id.game_name)).collect();
                let picks: std::collections::HashSet<_> = players.iter().map(|p| p.champion).collect();
                assert_eq!((names.len(), picks.len()), (10, 10), "{name}: nobody and no champion twice");
                assert!(players.iter().all(|p| (1..=18).contains(&p.champion_level) && p.gold > 0 && p.damage > 0));
            }
            assert_eq!(mock_detail(&owner, Region::Euw1, NOW, "EUW1_1", &champions, &data), None, "not in the profile");
        }
    }

    #[tokio::test]
    async fn resolving_a_detail_marks_the_owner_whatever_the_case() {
        let data = ddragon::tests::game_data().await;
        let owner = faker();
        let first = mock(&owner, Region::Kr, NOW, &champions(), &data).matches.swap_remove(0);
        let mut detail = mock_detail(&owner, Region::Kr, NOW, &first.id, &champions(), &data).unwrap();
        let line = detail.teams.iter_mut().flat_map(|t| &mut t.players).find(|p| p.riot_id == Some(faker())).unwrap();
        line.items = [3089, 0, 999_999, 0, 0, 0, STEALTH_WARD];
        line.summoner_spells = [FLASH, 999];

        let view = resolve_detail(detail, &RiotId { game_name: "HIDE ON BUSH".into(), tag_line: "kr1".into() }, &data);

        let owners: Vec<&PlayerView> = view.teams.iter().flat_map(|t| &t.players).filter(|p| p.owner).collect();
        let [line] = owners[..] else { panic!("one owner, got {}", owners.len()) };
        assert_eq!(line.riot_id, Some(faker()));
        assert_eq!(line.items.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), ["Rabadon's Deathcap"]);
        assert_eq!(line.trinket.as_ref().map(|i| i.name.as_str()), Some("Stealth Ward"));
        assert_eq!(line.summoner_spells.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Flash"]);
        assert!(line.gold.is_some() && line.damage.is_some() && line.skin.is_none(), "Riot's record has no skins");
        assert!(line.vision.is_some() && line.wards_placed.is_some() && line.damage_taken.is_some());
        assert_eq!(view.teams.map(|t| t.win.is_some()), [true, true]);
    }

    #[tokio::test]
    async fn a_recorded_scoreboard_resolves_into_the_same_teams_leaving_out_what_the_game_did_not_show() {
        use lcu::scoreboard::Team;

        let data = ddragon::tests::game_data().await;
        let server = ddragon::tests::fake_ddragon().await;
        let catalog = ddragon::fetch_catalog(&reqwest::Client::new(), &server.uri()).await.unwrap();
        let live = Line { me: true, skin: Some(14), ..crate::history::tests::line("Ahri", 5) };
        let end = Line {
            gold: Some(9_000),
            damage: Some(14_000),
            damage_taken: Some(16_000),
            vision: Some(24),
            wards_placed: Some(9),
            wards_killed: Some(2),
            spells: Some([FLASH, 999]),
            items: [3089, 0, 999_999, 0, 0, 0, STEALTH_WARD],
            ..crate::history::tests::line("Nobody", 1)
        };
        let teams = [Team { won: Some(true), players: vec![live] }, Team { won: None, players: vec![end] }];

        let [ours, theirs] = resolve_teams(teams, &catalog, &data);

        assert_eq!((ours.win, theirs.win), (Some(true), None));
        let ahri = &ours.players[0];
        assert_eq!((ahri.owner, ahri.champion, ahri.skin, ahri.champion_level), (true, ChampionId(103), Some(14), 11));
        assert_eq!((ahri.kills, ahri.deaths, ahri.assists, ahri.creep_score), (5, 2, 6, 140));
        assert_eq!((ahri.gold, ahri.damage), (None, None), "the live game shows no one's");
        assert_eq!(ahri.summoner_spells.len(), 0, "nor anyone's spells");
        let other = &theirs.players[0];
        assert_eq!((other.owner, other.champion), (false, ChampionId(0)), "a champion this patch lacks");
        assert_eq!((other.gold, other.damage), (Some(9_000), Some(14_000)));
        assert_eq!(
            (other.damage_taken, other.vision, other.wards_placed, other.wards_killed),
            (Some(16_000), Some(24), Some(9), Some(2))
        );
        assert_eq!(other.items.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), ["Rabadon's Deathcap"]);
        assert_eq!(other.trinket.as_ref().map(|i| i.name.as_str()), Some("Stealth Ward"));
        assert_eq!(other.summoner_spells.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Flash"]);
    }
}

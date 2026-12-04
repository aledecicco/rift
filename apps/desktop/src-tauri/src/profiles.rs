//! Summoner profiles: ranks and recent matches for a Riot ID. They come from the Rift server,
//! which holds the Riot API key, and from a deterministic mock until that server exists.

use rift_types::{ChampionId, MatchSummary, Profile, RankedEntry, RankedQueue, Region, RiotId, Role, Tier};
use serde::Serialize;

use crate::ddragon::{GameData, Item, SummonerSpell};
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

/// Leaves out ids the current patch no longer has, such as items removed since the match.
#[must_use]
pub fn resolve(profile: Profile, data: &GameData, mocked: bool) -> ProfileView {
    let item = |id: &u32| data.items.get(id).cloned();
    ProfileView {
        mocked,
        riot_id: profile.riot_id,
        region: profile.region,
        level: profile.level,
        profile_icon: profile.profile_icon,
        ranked: profile.ranked,
        matches: profile
            .matches
            .into_iter()
            .map(|m| MatchView {
                items: m.items[..6].iter().filter_map(item).collect(),
                trinket: item(&m.items[6]),
                summoner_spells: m
                    .summoner_spells
                    .iter()
                    .filter_map(|id| data.summoner_spells.get(id).cloned())
                    .collect(),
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
            })
            .collect(),
    }
}

const MOCK_MATCHES: u64 = 20;
const ARAM: u16 = 450;
/// Mostly ranked solo, some flex, normals and ARAM.
const MOCK_QUEUES: [u16; 8] = [420, 420, 420, 420, 440, 400, 490, ARAM];
const FLASH: u32 = 4;
const STEALTH_WARD: u32 = 3340;

/// The same profile for the same Riot ID on every run, built from this patch's champions and
/// items. `now` is Unix time in milliseconds; matches go back from it.
#[must_use]
#[expect(clippy::cast_possible_truncation, reason = "values are reduced modulo small bounds")]
pub fn mock(riot_id: &RiotId, region: Region, now: i64, champions: &[ChampionId], data: &GameData) -> Profile {
    let key = format!("{}#{}@{}", riot_id.game_name, riot_id.tag_line, region.as_str()).to_lowercase();
    let mut seed = key.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3));
    let mut next = |bound: u64| {
        seed = splitmix64(seed);
        seed % bound.max(1)
    };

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

    let finished: Vec<u32> = data
        .items
        .values()
        .filter(|i| i.finished && i.gold >= 2_200 && !i.has_tag("Consumable"))
        .map(|i| i.id)
        .collect();
    let mut started_at = now;
    let first_id = 7_200_000_000 + next(1_000_000_000);
    let matches = (0..MOCK_MATCHES)
        .map(|i| {
            let queue_id = MOCK_QUEUES[next(MOCK_QUEUES.len() as u64) as usize];
            let duration_seconds = 15 * 60 + next(25 * 60) as u32;
            started_at -= i64::from(duration_seconds) * 1_000 + (10 + next(600)).cast_signed() * 60_000;
            let role = (queue_id != ARAM).then(|| if next(5) == 0 { Role::ALL[next(5) as usize] } else { main });
            let minutes = duration_seconds / 60;
            let per_minute = match role {
                Some(Role::Utility) => 1,
                Some(Role::Jungle) => 5,
                None => 3,
                Some(_) => 6,
            };
            let mut items = [0; 7];
            for slot in items.iter_mut().take((minutes as usize / 6).min(6)) {
                *slot = finished.get(next(finished.len() as u64) as usize).copied().unwrap_or(0);
            }
            items[6] = if role.is_some() { STEALTH_WARD } else { 0 };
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
                creep_score: minutes * per_minute + next(u64::from(minutes) * 2) as u32,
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
}

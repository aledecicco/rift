//! Wire types shared by the desktop app and the stats server, and the badges both award.

pub mod badges;

use serde::{Deserialize, Serialize};

/// Numeric champion key, as in Data Dragon's `key` and match-v5's `championId`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct ChampionId(pub u32);

/// Game patch as `major.minor`, e.g. `16.23`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Patch(String);

impl Patch {
    /// Takes a Data Dragon version such as `16.23.1` and keeps `major.minor`.
    #[must_use]
    pub fn from_ddragon_version(version: &str) -> Option<Self> {
        let mut parts = version.split('.');
        let major: u32 = parts.next()?.parse().ok()?;
        let minor: u32 = parts.next()?.parse().ok()?;
        Some(Self(format!("{major}.{minor}")))
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Mirrors match-v5 `teamPosition`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Role {
    Top,
    Jungle,
    Middle,
    Bottom,
    Utility,
}

impl Role {
    pub const ALL: [Role; 5] = [Role::Top, Role::Jungle, Role::Middle, Role::Bottom, Role::Utility];

    /// The serialized name, for URL paths.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Role::Top => "TOP",
            Role::Jungle => "JUNGLE",
            Role::Middle => "MIDDLE",
            Role::Bottom => "BOTTOM",
            Role::Utility => "UTILITY",
        }
    }

    /// From match-v5's `teamPosition`, which is empty when Riot could not tell.
    #[must_use]
    pub fn from_team_position(position: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|r| r.as_str() == position)
    }
}

/// Tier bucket of the players a stat was sampled from. `All` until the crawler splits by rank.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RankFilter {
    #[default]
    All,
    Iron,
    Bronze,
    Silver,
    Gold,
    Platinum,
    Emerald,
    Diamond,
    Master,
    Grandmaster,
    Challenger,
}

/// Counts for one champion in one role. Rates are derived, never stored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChampionRoleStats {
    pub champion: ChampionId,
    pub role: Role,
    pub games: u32,
    pub wins: u32,
    /// The damage to champions the champion deals in a game there, on average: physical, magic
    /// and true. Zeros from a server that does not keep it.
    #[serde(default)]
    pub damage: [u32; 3],
}

/// Every champion's stats for one patch and rank bucket.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StatsSnapshot {
    pub patch: Patch,
    pub rank: RankFilter,
    /// Matches sampled. Pick rate of a row is `games / total_matches`.
    pub total_matches: u32,
    /// Matches in which each champion was banned at least once.
    pub bans: Vec<(ChampionId, u32)>,
    pub rows: Vec<ChampionRoleStats>,
    /// Each row's games again, split by how long the game ran. Empty from a server that does not
    /// keep game lengths.
    #[serde(default)]
    pub lengths: Vec<LengthStats>,
}

/// Minutes that split games by length: under 20, 20 to 25, 25 to 30, 30 to 35, and 35 or more.
pub const LENGTH_EDGES: [u32; 4] = [20, 25, 30, 35];
/// How many lengths `LENGTH_EDGES` splits games into.
pub const LENGTHS: usize = LENGTH_EDGES.len() + 1;

/// Which of the `LENGTHS` a game of `seconds` falls in.
#[must_use]
pub fn length_of(seconds: u32) -> usize {
    LENGTH_EDGES.iter().filter(|&&edge| seconds >= edge * 60).count()
}

/// One number of an ability that a patch changed, rank by rank.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AbilityChange {
    pub champion: ChampionId,
    pub ability: Ability,
    /// What the numbers are: `damage`, or `damage per 100 ability power`.
    pub what: String,
    pub before: Vec<f64>,
    pub after: Vec<f64>,
}

/// The patches an ability-changes request compares.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct PatchPair {
    pub from: Patch,
    pub to: Patch,
}

/// A champion's games and wins in one role on one day of a patch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DayStats {
    pub champion: ChampionId,
    pub role: Role,
    /// Days since the Unix epoch, by UTC.
    pub day: u32,
    pub games: u32,
    pub wins: u32,
}

/// A champion's games and wins in one role by game length, shortest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LengthStats {
    pub champion: ChampionId,
    pub role: Role,
    pub games: [u32; LENGTHS],
    pub wins: [u32; LENGTHS],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Ability {
    Q,
    W,
    E,
    R,
}

/// The level-by-level order that maxes basic abilities in `priority` order: one point in each by
/// level 3, R at 6, 11 and 16, and no basic ability above rank `ceil(level / 2)`.
#[must_use]
pub fn skill_order(priority: [Ability; 3]) -> Vec<Ability> {
    let index = |a: Ability| a as usize;
    let mut ranks = [0u8; 4];
    (1..=18u8)
        .map(|level| {
            let pick = match level {
                6 | 11 | 16 => Ability::R,
                1..=3 => priority[usize::from(level - 1)],
                _ => priority
                    .into_iter()
                    .find(|&a| ranks[index(a)] < 5 && ranks[index(a)] < level.div_ceil(2))
                    // Unreachable: the three basics can never all sit at their cap at once.
                    .unwrap_or(priority[0]),
            };
            ranks[index(pick)] += 1;
            pick
        })
        .collect()
}

/// A full rune page in the order the client's perk API takes it: keystone, the three other primary
/// runes by row, two secondary runes, then one shard per row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunePage {
    pub primary_style: u32,
    pub sub_style: u32,
    pub perks: [u32; 9],
}

/// A champion's builds in a role: the main build, the most played, and the alternatives players
/// also take, most played first.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChampionBuild {
    pub champion: ChampionId,
    pub role: Role,
    pub patch: Patch,
    pub rank: RankFilter,
    /// The main build's fields sit beside the champion's, so the build reads as the main build.
    #[serde(flatten)]
    pub main: Build,
    /// Each differs from the main build in its keystone or its first legendary item.
    pub alternatives: Vec<Build>,
}

/// One way to build a champion, from the games that took it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Build {
    pub games: u32,
    pub wins: u32,
    pub runes: RunePage,
    pub summoner_spells: [u32; 2],
    /// One entry per champion level, 1 to 18.
    pub skill_order: Vec<Ability>,
    pub starting_items: Vec<u32>,
    pub core_items: Vec<u32>,
}

/// Where a number usually lands: the median, and the middle half of players around it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Spread {
    /// The 25th percentile.
    pub low: f64,
    pub mid: f64,
    /// The 75th percentile.
    pub high: f64,
}

impl Spread {
    /// `None` for no values. Percentiles interpolate between neighbours.
    #[must_use]
    pub fn of(values: &mut [f64]) -> Option<Self> {
        if values.is_empty() {
            return None;
        }
        values.sort_by(f64::total_cmp);
        #[expect(clippy::cast_precision_loss, reason = "sample counts are far below 2^52")]
        let at = |q: f64| {
            let position = q * (values.len() - 1) as f64;
            #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "position is within the slice")]
            let (below, above) = (position.floor() as usize, position.ceil() as usize);
            values[below] + (values[above] - values[below]) * position.fract()
        };
        Some(Self { low: at(0.25), mid: at(0.5), high: at(0.75) })
    }
}

/// One player's game from match-v5, minute by minute and event by event: what Crit reads to
/// study the player's own games.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlayerTimeline {
    pub match_id: String,
    pub champion: ChampionId,
    pub role: Option<Role>,
    pub win: bool,
    /// Game length in seconds.
    pub duration: u32,
    /// Every rune picked, the keystone first, then the stat shards.
    pub runes: Vec<u32>,
    /// The player at the end of each minute, from minute 1.
    pub me: Vec<Minute>,
    /// The enemy in the same role, the same way. Empty without one.
    pub opponent: Vec<Minute>,
    /// The player's team's gold minus the enemy team's, at the end of each minute.
    pub gold_lead: Vec<i64>,
    /// What the player did and what happened around them, in order.
    pub events: Vec<TimelineEvent>,
    /// The badges the player earned in the game. `None` in timelines kept before badges existed.
    #[serde(default)]
    pub badges: Option<Vec<Badge>>,
}

/// Something rare a player did in a game, read from Riot's record of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Badge {
    pub id: String,
    pub title: String,
    pub description: String,
}

/// How often a badge is earned in crawled ranked games.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BadgeRarity {
    pub badge: Badge,
    /// Picks that earned it.
    pub games: u32,
    /// Picks read for badges.
    pub of: u32,
}

/// The players who earned one badge most often, in games put on the boards.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BadgeBoard {
    pub badge: Badge,
    /// Players who earned it at least once.
    pub players: u32,
    /// The ten who earned it most.
    pub top: Vec<BadgeRow>,
    /// The asking player's count and place.
    pub yours: Option<BadgeRow>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BadgeRow {
    /// From 1.
    pub rank: u32,
    /// Games in which the player earned the badge.
    pub games: u32,
    /// The player's Riot ID, while they are signed in to Crit with Riot.
    pub name: Option<RiotId>,
}

/// A player at the end of one minute.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Minute {
    pub gold: u32,
    pub xp: u32,
    pub level: u8,
    /// Lane minions and jungle monsters.
    pub cs: u32,
    /// Map position, 0 to about 15000 on each axis.
    pub x: i32,
    pub y: i32,
}

/// One of the player's games, sent for the boards. It carries no numbers: the server reads every
/// one from Riot's record of the game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameClaim {
    pub region: Region,
    pub game_id: u64,
    pub puuid: String,
}

/// How a board's numbers read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    /// How many in the game.
    Count,
    /// How many each minute of the game.
    PerMinute,
    /// A share of the team's, from 0 to 1.
    Share,
    /// Game seconds.
    Seconds,
}

/// Which end of a board is the top.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Better {
    Higher,
    Lower,
}

/// A global board of one number for one role: each player's best game, best first.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Board {
    pub id: String,
    pub role: Role,
    pub title: String,
    pub unit: Unit,
    pub better: Better,
    /// Players on the board.
    pub players: u32,
    /// The ten best players' best games.
    pub top: Vec<BoardRow>,
    /// The asking player's best game and its place.
    pub yours: Option<BoardRow>,
}

/// One player's best game on a board.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BoardRow {
    /// From 1.
    pub rank: u32,
    pub value: f64,
    pub champion: ChampionId,
    /// The player's Riot ID, while they are signed in to Crit with Riot. `None` otherwise.
    #[serde(default)]
    pub name: Option<RiotId>,
}

/// A Riot account signed in to Crit through Riot Sign On.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Account {
    pub puuid: String,
    pub riot_id: RiotId,
}

/// The name of a group of players who queue together, the same for every member. To name a
/// group, any member sends its members and the name; an empty name takes the name away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GroupName {
    /// The members' PUUIDs, the one who asks among them.
    pub members: Vec<String>,
    pub name: String,
}

/// A sign-in under way: the page to open in the player's browser, and the handle the app
/// finishes it with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignInStart {
    pub url: String,
    pub handle: String,
}

/// What the app asks to finish a sign-in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignInFinish {
    pub handle: String,
}

/// A finished sign-in: the account, and the token the app sends as `Authorization: Bearer`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Session {
    pub token: String,
    pub account: Account,
}

/// One event of the game. `at` is milliseconds since the game started.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TimelineEvent {
    Bought {
        at: u64,
        item: u32,
    },
    Sold {
        at: u64,
        item: u32,
    },
    /// The player took back a purchase.
    Undo {
        at: u64,
        item: u32,
    },
    Skill {
        at: u64,
        slot: u8,
    },
    Kill {
        at: u64,
        x: i32,
        y: i32,
    },
    Assist {
        at: u64,
        x: i32,
        y: i32,
    },
    Death {
        at: u64,
        x: i32,
        y: i32,
        killer: Option<ChampionId>,
    },
    Ward {
        at: u64,
    },
    WardKill {
        at: u64,
    },
    /// A dragon, herald, baron, grub or Atakhan, and whether the player's team took it.
    Monster {
        at: u64,
        monster: String,
        ours: bool,
    },
    /// A tower or inhibitor, and whether the player's team took it.
    Building {
        at: u64,
        ours: bool,
    },
}

impl TimelineEvent {
    #[must_use]
    pub const fn at(&self) -> u64 {
        match self {
            Self::Bought { at, .. }
            | Self::Sold { at, .. }
            | Self::Undo { at, .. }
            | Self::Skill { at, .. }
            | Self::Kill { at, .. }
            | Self::Assist { at, .. }
            | Self::Death { at, .. }
            | Self::Ward { at }
            | Self::WardKill { at }
            | Self::Monster { at, .. }
            | Self::Building { at, .. } => *at,
        }
    }
}

/// How players on a champion and role usually progress through a game.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Benchmark {
    pub champion: ChampionId,
    pub role: Role,
    pub patch: Patch,
    pub rank: RankFilter,
    pub games: u32,
    /// CS by the end of each minute, from minute 1.
    pub cs: Vec<Spread>,
    /// Gold earned by the end of each minute, from minute 1.
    pub gold: Vec<Spread>,
    /// Seconds into the game when the first, second, third and fourth core items were bought.
    pub core_item_times: Vec<Spread>,
}

/// How a champion in one role fares against each lane opponent, and beside and against every
/// other champion in the game.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Matchups {
    pub champion: ChampionId,
    pub role: Role,
    pub patch: Patch,
    pub rank: RankFilter,
    /// Most played opponents first.
    pub opponents: Vec<Matchup>,
    /// Its results with each champion on its team, in any lane, most played first. Empty from a
    /// server that does not keep them.
    #[serde(default)]
    pub allies: Vec<Pairing>,
    /// Its results against each champion on the other team, in any lane, most played first.
    #[serde(default)]
    pub enemies: Vec<Pairing>,
}

/// A champion's games in the same game as another, on its team or against it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pairing {
    pub champion: ChampionId,
    pub games: u32,
    /// Wins for the champion the pairing is told for, not the other.
    pub wins: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Matchup {
    pub opponent: ChampionId,
    pub games: u32,
    /// Wins for the champion, not the opponent.
    pub wins: u32,
}

/// A player's name and tag, `Name#TAG`. Riot IDs compare without regard to case.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RiotId {
    pub game_name: String,
    pub tag_line: String,
}

impl RiotId {
    /// Reads `Name#TAG`: a name of 3 to 16 characters and a tag of 3 to 5 letters or digits.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let (name, tag) = text.trim().rsplit_once('#')?;
        let (name, tag) = (name.trim(), tag.trim());
        let name_ok = (3..=16).contains(&name.chars().count());
        let tag_ok = (3..=5).contains(&tag.chars().count()) && tag.chars().all(char::is_alphanumeric);
        (name_ok && tag_ok).then(|| Self { game_name: name.to_owned(), tag_line: tag.to_owned() })
    }
}

/// A platform routing value, as in `na1.api.riotgames.com`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Region {
    Br1,
    Eun1,
    Euw1,
    Jp1,
    Kr,
    La1,
    La2,
    Me1,
    Na1,
    Oc1,
    Ru,
    Sg2,
    Tr1,
    Tw2,
    Vn2,
}

impl Region {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Region::Br1 => "BR1",
            Region::Eun1 => "EUN1",
            Region::Euw1 => "EUW1",
            Region::Jp1 => "JP1",
            Region::Kr => "KR",
            Region::La1 => "LA1",
            Region::La2 => "LA2",
            Region::Me1 => "ME1",
            Region::Na1 => "NA1",
            Region::Oc1 => "OC1",
            Region::Ru => "RU",
            Region::Sg2 => "SG2",
            Region::Tr1 => "TR1",
            Region::Tw2 => "TW2",
            Region::Vn2 => "VN2",
        }
    }
}

/// league-v4 `queueType`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RankedQueue {
    #[serde(rename = "RANKED_SOLO_5x5")]
    Solo,
    #[serde(rename = "RANKED_FLEX_SR")]
    Flex,
}

/// league-v4 `tier`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Tier {
    Iron,
    Bronze,
    Silver,
    Gold,
    Platinum,
    Emerald,
    Diamond,
    Master,
    Grandmaster,
    Challenger,
}

impl Tier {
    /// Master and above have no divisions.
    #[must_use]
    pub const fn has_divisions(self) -> bool {
        !matches!(self, Tier::Master | Tier::Grandmaster | Tier::Challenger)
    }
}

/// A player's standing in one ranked queue this season, from league-v4.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankedEntry {
    pub queue: RankedQueue,
    pub tier: Tier,
    /// 1 to 4, 1 the highest. Always 1 from Master up.
    pub division: u8,
    pub league_points: u16,
    pub wins: u32,
    pub losses: u32,
}

/// The local player's side of one match, from match-v5.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MatchSummary {
    /// match-v5 id, e.g. `EUW1_7212345678`.
    pub id: String,
    pub queue_id: u16,
    /// Unix time in milliseconds.
    pub started_at: i64,
    pub duration_seconds: u32,
    pub champion: ChampionId,
    /// `None` outside Summoner's Rift's roles.
    pub role: Option<Role>,
    pub win: bool,
    /// Ended by an early surrender before the game counted, as after an AFK at the start.
    pub remake: bool,
    pub kills: u16,
    pub deaths: u16,
    pub assists: u16,
    pub creep_score: u32,
    /// Six slots and the trinket, 0 for an empty slot.
    pub items: [u32; 7],
    pub summoner_spells: [u32; 2],
}

/// One match with both teams, from match-v5.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MatchDetail {
    /// match-v5 id, e.g. `EUW1_7212345678`.
    pub id: String,
    pub queue_id: u16,
    /// Unix time in milliseconds.
    pub started_at: i64,
    pub duration_seconds: u32,
    /// Blue side (100) first, then red (200).
    pub teams: [TeamDetail; 2],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TeamDetail {
    pub win: bool,
    pub players: Vec<PlayerDetail>,
}

/// One player's line in a match.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlayerDetail {
    /// `None` for bots.
    pub riot_id: Option<RiotId>,
    pub champion: ChampionId,
    /// `None` outside Summoner's Rift's roles.
    pub role: Option<Role>,
    pub champion_level: u8,
    pub kills: u16,
    pub deaths: u16,
    pub assists: u16,
    pub creep_score: u32,
    pub gold: u32,
    /// Damage dealt to champions.
    pub damage: u32,
    /// `None` from a server that predates it, as for the ones below.
    #[serde(default)]
    pub damage_taken: Option<u32>,
    #[serde(default)]
    pub vision: Option<u32>,
    #[serde(default)]
    pub wards_placed: Option<u32>,
    #[serde(default)]
    pub wards_killed: Option<u32>,
    /// Six slots and the trinket, 0 for an empty slot.
    pub items: [u32; 7],
    pub summoner_spells: [u32; 2],
}

/// A player looked up by Riot ID: their account, ranks and recent matches.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Profile {
    pub riot_id: RiotId,
    pub region: Region,
    pub level: u32,
    pub profile_icon: u32,
    pub ranked: Vec<RankedEntry>,
    /// Newest first. Custom games are never included.
    pub matches: Vec<MatchSummary>,
}

/// Paths the stats server serves. The desktop app builds its URLs from these.
/// What ends a duel. `Classic` is the usual 1v1 rule: whichever of the three comes first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DuelRule {
    FirstBlood,
    HundredCs,
    FirstTower,
    Classic,
}

/// The champions a duel is played on, when the challenger sets them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ChampionLock {
    Free,
    /// Both on the same champion.
    Mirror {
        champion: ChampionId,
    },
    Each {
        challenger: ChampionId,
        opponent: ChampionId,
    },
}

/// What a duel is played to and with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelTerms {
    pub rule: DuelRule,
    pub champions: ChampionLock,
    /// The runes both must wear, by id in any order; `None` leaves them free.
    #[serde(default)]
    pub runes: Option<Vec<u32>>,
}

impl DuelTerms {
    /// What the duel queue plays: the classic rule, anything else free.
    #[must_use]
    pub const fn queue() -> Self {
        Self { rule: DuelRule::Classic, champions: ChampionLock::Free, runes: None }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelPlayer {
    pub puuid: String,
    /// The game name of their Riot ID.
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DuelState {
    /// Sent, not answered yet.
    Pending,
    /// To be played: the challenger makes the lobby.
    Accepted,
    Declined,
    Cancelled,
    /// Not answered in time.
    Expired,
    Finished,
    /// Does not count: a lock broken, reports that differ, never played.
    Void,
}

/// One duel between two players on Crit, from the challenge to its result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Duel {
    pub id: String,
    pub challenger: DuelPlayer,
    pub opponent: DuelPlayer,
    pub terms: DuelTerms,
    pub state: DuelState,
    /// Made by the season's queue, so it counts in the season's standings.
    pub ranked: bool,
    /// Unix time in seconds.
    pub created_at: i64,
    /// The winner's PUUID once finished.
    pub winner: Option<String>,
    /// Why it does not count, once void.
    pub void_reason: Option<String>,
    /// What the result did to each player's season points, challenger first; ranked duels only.
    pub points_change: Option<[i32; 2]>,
}

/// A challenge to send.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelChallenge {
    /// The PUUID of the player challenged.
    pub opponent: String,
    pub terms: DuelTerms,
}

/// What one side's app saw end a duel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelReport {
    /// The client's id of the game the duel was played in.
    pub game_id: u64,
    /// The winner's PUUID; `None` when the duel must not count, with why.
    pub winner: Option<String>,
    #[serde(default)]
    pub void_reason: Option<String>,
}

/// Duels won and lost.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelRecord {
    pub wins: u32,
    pub losses: u32,
}

/// Where a duel season is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DuelSeasonState {
    /// Open to join; play starts at `starts_at`.
    SignUp,
    /// Past its start, with fewer players than it takes to play.
    Waiting,
    /// The queue is open. Joining stays open until the end.
    Running,
}

/// One month's duel tournament in one region: players join, queue against each other, and are
/// placed by the points they made in it. Nothing carries over to the next.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelSeason {
    /// The month it is played in, as `2026-12`.
    pub id: String,
    /// When play starts and ends, in Unix seconds.
    pub starts_at: i64,
    pub ends_at: i64,
    pub state: DuelSeasonState,
    /// Players who joined, and how many it takes for the queue to open.
    pub players: u32,
    pub needed: u32,
    /// Whether the asking player joined.
    pub joined: bool,
}

/// A player's place in a duel season.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelStanding {
    pub player: DuelPlayer,
    /// Three for a win, one off for a loss, never under zero.
    pub points: u32,
    /// The season's duels.
    pub record: DuelRecord,
    /// 1 for the top; `None` before a first duel of the season.
    pub rank: Option<u32>,
}

/// Where the player finished a past season.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelPlacement {
    pub season: String,
    pub rank: u32,
    /// Players who played a duel in it.
    pub players: u32,
    pub points: u32,
}

/// The player's record against one opponent, every duel counted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelVersus {
    pub opponent: DuelPlayer,
    pub record: DuelRecord,
    /// When they last duelled, in Unix seconds.
    pub last_at: i64,
}

/// Everything about the signed-in player's duels, asked every few seconds: asking is also how
/// the server knows the player is there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelHome {
    /// Challenges waiting for the player's answer.
    pub incoming: Vec<Duel>,
    /// The player's own challenges not answered yet.
    pub outgoing: Vec<Duel>,
    /// The duel to play now.
    pub active: Option<Duel>,
    /// The latest duel that ended, for its result to be shown.
    pub last: Option<Duel>,
    /// Whether the player waits in the duel queue.
    pub queued: bool,
    /// The season of the player's region, their place in it once they joined, and where they
    /// finished earlier ones, latest first.
    pub season: DuelSeason,
    pub standing: Option<DuelStanding>,
    pub placements: Vec<DuelPlacement>,
    /// Every duel, ranked or not.
    pub record: DuelRecord,
    pub versus: Vec<DuelVersus>,
}

/// Whether a player can be challenged, and the signed-in player's record against them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelPresence {
    /// Signed in to Crit at some point.
    pub on_crit: bool,
    /// Their app asked the server moments ago.
    pub online: bool,
    pub record: DuelRecord,
}

/// A region's duel season: its first places, and the asking player's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DuelStandings {
    pub season: DuelSeason,
    pub top: Vec<DuelStanding>,
    pub me: Option<DuelStanding>,
}

pub mod routes {
    /// With `Authorization: Bearer` and `region` in the query: GET the player's
    /// [`DuelHome`](super::DuelHome); POST a [`DuelChallenge`](super::DuelChallenge). Under it,
    /// `/{id}/accept`, `/{id}/decline`, `/{id}/cancel` and `/{id}/report` (a
    /// [`DuelReport`](super::DuelReport)) answer the [`Duel`](super::Duel).
    pub const DUELS: &str = "/v1/duels";
    /// POST to wait in the duel queue, DELETE to leave it.
    pub const DUEL_QUEUE: &str = "/v1/duels/queue";
    /// With `region` in the query: GET its [`DuelStandings`](super::DuelStandings); POST, signed
    /// in, to join its season, answered with the [`DuelSeason`](super::DuelSeason).
    pub const DUEL_SEASON: &str = "/v1/duels/season";
    /// A player's [`DuelPresence`](super::DuelPresence) by PUUID, e.g. `/v1/duels/players/<puuid>`.
    pub const DUEL_PLAYERS: &str = "/v1/duels/players";
    /// With `Authorization: Bearer`: GET the [`GroupName`](super::GroupName) of every group the
    /// player is a member of; PUT one to name a group they are a member of.
    pub const GROUP_NAMES: &str = "/v1/groups/names";
    pub const STATS: &str = "/v1/stats";
    /// Each champion's games and wins by day, oldest first. Takes `patch` and `rank` in the query.
    pub const DAYS: &str = "/v1/days";
    /// The ability damage a patch changed, read from the game's own files. Takes `from` and `to`.
    pub const ABILITY_CHANGES: &str = "/v1/ability-changes";
    /// Build for one champion in one role, e.g. `/v1/builds/103/MIDDLE`. Takes `patch` and `rank` in the query.
    pub const BUILDS: &str = "/v1/builds";
    /// A champion's results against each lane opponent, e.g. `/v1/matchups/103/MIDDLE`. Takes `patch` and `rank`.
    pub const MATCHUPS: &str = "/v1/matchups";
    /// How a champion in one role usually progresses, e.g. `/v1/benchmarks/103/MIDDLE`. Takes `patch` and `rank`.
    pub const BENCHMARKS: &str = "/v1/benchmarks";
    /// A player's profile, e.g. `/v1/profiles/EUW1/Faker/KR1`. Answers 404 for an unknown player.
    pub const PROFILES: &str = "/v1/profiles";
    /// Both teams of one match, e.g. `/v1/matches/EUW1/EUW1_7212345678`. Answers 404 for an
    /// unknown or custom game.
    pub const MATCHES: &str = "/v1/matches";
    /// One player's timeline of one game, e.g. `/v1/timelines/EUW1/7400000001/<puuid>`. Answers 404
    /// while Riot has not published the game, and for a player who was not in it.
    pub const TIMELINES: &str = "/v1/timelines";
    /// The global boards of one role, e.g. `/v1/boards/JUNGLE?puuid=<puuid>`. POST a [`GameClaim`]
    /// here, without the role, to put a game on its role's boards.
    pub const BOARDS: &str = "/v1/boards";
    /// Badge boards: who earned each badge most often, e.g. `/v1/badges?puuid=<puuid>&champion=64`.
    pub const BADGES: &str = "/v1/badges";
    pub const BADGE_RARITY: &str = "/v1/badges/rarity";
    /// POST to start signing in with Riot; answers a [`SignInStart`](super::SignInStart).
    pub const SIGN_IN: &str = "/v1/auth/start";
    /// Where Riot Sign On sends the player's browser back, with `code` and `state`.
    pub const SIGN_IN_CALLBACK: &str = "/v1/auth/callback";
    /// POST a [`SignInFinish`](super::SignInFinish): 200 with a [`Session`](super::Session) once the
    /// player signed in, 202 while they have not, 404 for an unknown or expired handle.
    pub const SIGN_IN_FINISH: &str = "/v1/auth/finish";
    /// With `Authorization: Bearer`: GET the [`Account`](super::Account), DELETE to sign out.
    pub const SESSION: &str = "/v1/auth/session";
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spreads_take_the_middle_half() {
        let spread = Spread::of(&mut [9.0, 1.0, 5.0, 3.0, 7.0]).unwrap();
        assert_eq!(spread, Spread { low: 3.0, mid: 5.0, high: 7.0 });
        let spread = Spread::of(&mut [10.0, 20.0]).unwrap();
        assert_eq!(spread, Spread { low: 12.5, mid: 15.0, high: 17.5 });
        assert_eq!(Spread::of(&mut []), None);
    }

    #[test]
    fn patch_keeps_major_minor() {
        assert_eq!(Patch::from_ddragon_version("16.23.1").unwrap().as_str(), "16.23");
        assert!(Patch::from_ddragon_version("lolpatch_7.20").is_none());
    }

    #[test]
    fn riot_ids_need_a_name_and_a_tag() {
        let id = RiotId::parse("  Hide on bush #KR1 ").unwrap();
        assert_eq!((id.game_name.as_str(), id.tag_line.as_str()), ("Hide on bush", "KR1"));
        assert_eq!(RiotId::parse("a#b#EUW").map(|i| i.game_name), Some("a#b".into()), "the tag follows the last #");
        for bad in ["NoTag", "ab#EUW", "Name#E", "Name#EUWEST", "Name#E W", "#EUW", "Seventeen chars!!#EUW"] {
            assert_eq!(RiotId::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn regions_and_queues_use_riot_names() {
        assert_eq!(serde_json::to_string(&Region::Euw1).unwrap(), format!("\"{}\"", Region::Euw1.as_str()));
        assert_eq!(serde_json::to_string(&RankedQueue::Solo).unwrap(), "\"RANKED_SOLO_5x5\"");
        assert!(Tier::Diamond.has_divisions() && !Tier::Master.has_divisions());
    }

    #[test]
    fn skill_order_maxes_in_priority_order_within_level_caps() {
        use Ability::{E, Q, R, W};
        let order = skill_order([Q, E, W]);
        assert_eq!(order, [Q, E, W, Q, Q, R, Q, E, Q, E, R, E, E, W, W, R, W, W]);

        for priority in [[Q, W, E], [Q, E, W], [W, Q, E], [W, E, Q], [E, Q, W], [E, W, Q]] {
            let order = skill_order(priority);
            assert_eq!(order.len(), 18);
            let mut ranks = [0u8; 4];
            for (level, &a) in (1u8..).zip(&order) {
                ranks[a as usize] += 1;
                if a != R {
                    assert!(ranks[a as usize] <= level.div_ceil(2), "{priority:?} at level {level}");
                }
            }
            assert_eq!(ranks, [5, 5, 5, 3]);
        }
    }

    #[test]
    fn role_uses_match_v5_names() {
        for role in Role::ALL {
            assert_eq!(serde_json::to_string(&role).unwrap(), format!("\"{}\"", role.as_str()));
        }
    }
}

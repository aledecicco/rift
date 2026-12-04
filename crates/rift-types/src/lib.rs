//! Wire types shared by the desktop app and the stats server.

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
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Ability {
    Q,
    W,
    E,
    R,
}

/// A full rune page in the order the client's perk API takes it: keystone, the three other primary
/// runes by row, two secondary runes, then one shard per row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunePage {
    pub primary_style: u32,
    pub sub_style: u32,
    pub perks: [u32; 9],
}

/// The most played build for a champion in a role.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChampionBuild {
    pub champion: ChampionId,
    pub role: Role,
    pub patch: Patch,
    pub rank: RankFilter,
    pub games: u32,
    pub wins: u32,
    pub runes: RunePage,
    pub summoner_spells: [u32; 2],
    /// One entry per champion level, 1 to 18.
    pub skill_order: Vec<Ability>,
    pub starting_items: Vec<u32>,
    pub core_items: Vec<u32>,
}

/// Paths the stats server serves. The desktop app builds its URLs from these.
pub mod routes {
    pub const STATS: &str = "/v1/stats";
    /// Build for one champion in one role, e.g. `/v1/builds/103/MIDDLE`. Takes `patch` and `rank` in the query.
    pub const BUILDS: &str = "/v1/builds";
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patch_keeps_major_minor() {
        assert_eq!(Patch::from_ddragon_version("16.23.1").unwrap().as_str(), "16.23");
        assert!(Patch::from_ddragon_version("lolpatch_7.20").is_none());
    }

    #[test]
    fn role_uses_match_v5_names() {
        for role in Role::ALL {
            assert_eq!(serde_json::to_string(&role).unwrap(), format!("\"{}\"", role.as_str()));
        }
    }
}

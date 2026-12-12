//! Both teams at the end of a game, as the game shows every player then: read from the client's
//! end-of-game stats, or from the live game's last scoreboard when those never come.

use crit_types::{RiotId, Role};
use serde::{Deserialize, Serialize};

/// Both sides of a game, blue first.
pub type Teams = [Team; 2];

/// One side of a game, top to support.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Team {
    /// `None` when the game's end was not seen.
    pub won: Option<bool>,
    pub players: Vec<Line>,
}

/// One player's line on the scoreboard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Line {
    /// As the game shows it; `None` for bots.
    pub riot_id: Option<RiotId>,
    /// Data Dragon's champion id.
    pub champion: String,
    pub role: Option<Role>,
    /// Champion level.
    pub level: u8,
    pub kills: u16,
    pub deaths: u16,
    pub assists: u16,
    /// Minions and monsters. The live game counts them in tens.
    pub cs: u32,
    /// Gold earned. `None` from the live game, which shows no one's.
    pub gold: Option<u32>,
    /// Damage dealt to champions. `None` from the live game, which shows no one's.
    pub damage: Option<u32>,
    /// Damage taken. `None` from the live game, which shows no one's.
    #[serde(default)]
    pub damage_taken: Option<u32>,
    /// Damage dealt to turrets. `None` from the live game, and in games recorded before Crit kept it.
    #[serde(default)]
    pub damage_turrets: Option<u32>,
    /// Damage dealt to objectives: turrets, inhibitors and epic monsters. `None` like the turrets'.
    #[serde(default)]
    pub damage_objectives: Option<u32>,
    /// Vision score. `None` in games recorded before Crit kept it.
    #[serde(default)]
    pub vision: Option<u32>,
    /// Wards placed. `None` from the live game, which shows no one's.
    #[serde(default)]
    pub wards_placed: Option<u32>,
    /// Enemy wards destroyed. `None` from the live game, which shows no one's.
    #[serde(default)]
    pub wards_killed: Option<u32>,
    /// Six slots and the trinket, 0 for an empty slot.
    pub items: [u32; 7],
    /// Summoner spells by id. `None` from the live game, which names them otherwise.
    pub spells: Option<[u32; 2]>,
    /// The skin worn, by Data Dragon skin number, as the game names it: a chroma by its own number.
    pub skin: Option<u16>,
    /// The local player.
    pub me: bool,
}

/// A role as the game writes it, in any case: `TOP`, `JUNGLE`, `MIDDLE`, `BOTTOM` or `UTILITY`.
#[must_use]
pub fn role(position: &str) -> Option<Role> {
    Role::ALL.into_iter().find(|r| r.as_str().eq_ignore_ascii_case(position))
}

/// Puts a team's lines in order from top to support, lines without a role last.
pub fn by_role(players: &mut [Line]) {
    players.sort_by_key(|p| p.role.map_or(Role::ALL.len(), |r| r as usize));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_roles_in_any_case_and_nothing_else() {
        assert_eq!(role("MIDDLE"), Some(Role::Middle));
        assert_eq!(role("utility"), Some(Role::Utility));
        assert_eq!([role(""), role("NONE"), role("MID")], [None, None, None]);
    }
}

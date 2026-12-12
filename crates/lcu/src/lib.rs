//! Reading the League client (LCU) on the player's PC: where it listens, and what its events look like.
//! Riot does not support or document this API, so every shape here comes from recorded traffic.

pub mod card;
pub mod champ_select;
pub mod client;
pub mod director;
pub mod duel;
pub mod end_of_game;
pub mod identity;
pub mod import;
pub mod launch;
pub mod live;
pub mod lobby;
pub mod lockfile;
pub mod mastery;
pub mod match_history;
pub mod redact;
pub mod replay;
pub mod scoreboard;
pub mod wamp;

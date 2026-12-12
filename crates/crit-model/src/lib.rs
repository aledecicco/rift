//! The game's own arithmetic, from Riot's data: what a champion's level and items add up to, and
//! how much of one fighter's damage gets through another's armor and magic resist, and what a
//! champion's abilities and attacks deal. Nothing here is fitted or tuned: every constant is one
//! the game itself uses.

pub mod against;
pub mod kit;
pub mod stats;

pub use against::{
    Casting, Change, Effect, Foe, Output, Standing, combo_at, effect, importance, level_six, output, ranks_at,
    standing, taken, through,
};
pub use kit::Kit;
pub use stats::{Base, Stats, item_stats, plain_text};

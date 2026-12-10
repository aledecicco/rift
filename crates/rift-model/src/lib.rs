//! The game's own arithmetic, from Riot's data: what a champion's level and items add up to, and
//! how much of one fighter's damage gets through another's armor and magic resist. Nothing here
//! is fitted or tuned: every constant is one the game itself uses.

pub mod against;
pub mod stats;

pub use against::{Change, Effect, Standing, effect, standing, through};
pub use stats::{Base, Stats, item_stats};

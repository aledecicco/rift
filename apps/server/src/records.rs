//! Global records of full jungle clears. A clear is timed to the tenth of a second by the
//! player's own app, which Riot's record of the game cannot match: its timeline has one frame a
//! minute and no camp kills. So the server checks what it can against that record: the player was
//! in the game, jungling, and the frame closing the claimed minute shows a full clear's CS. A claim
//! a minute or more too fast fails; one within the right minute passes.
//!
//! The thresholds are reasoned, not yet checked against recorded games.

use rift_types::{ClearClaim, PlayerTimeline, Role};

/// Camps in a full clear, and the fastest full clear the server believes, in seconds.
const FULL_CLEAR: usize = 6;
const FASTEST_POSSIBLE: f64 = 150.0;
/// The least CS six camps give, on any champion: five camps' worth, to leave room for a leash.
const FULL_CLEAR_CS: u32 = 20;

/// Why a claim does not go on the board.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Rejected {
    #[error("a full clear is six camps, in order")]
    NotAClear,
    #[error("Riot's record shows another role than jungle in this game")]
    NotJungle,
    #[error("faster than any clear Rift believes")]
    TooFast,
    #[error("Riot's record of the game does not show a full clear by then")]
    DoesNotMatch,
}

/// The full clear time of `claim`, once it fits Riot's record of the game.
///
/// # Errors
/// When it does not.
pub fn verify(claim: &ClearClaim, game: &PlayerTimeline) -> Result<f64, Rejected> {
    let camps = &claim.camps;
    let ordered = camps.windows(2).all(|w| w[0] < w[1]) && camps.first().is_some_and(|&t| t > 0.0);
    let full = *camps.get(FULL_CLEAR - 1).filter(|_| ordered).ok_or(Rejected::NotAClear)?;
    if game.role != Some(Role::Jungle) {
        return Err(Rejected::NotJungle);
    }
    if full < FASTEST_POSSIBLE {
        return Err(Rejected::TooFast);
    }
    // `me[i]` is the frame at i + 1 minutes, so `me[minute]` closes the minute the clear ended in.
    #[expect(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a clear is minutes long")]
    let minute = (full / 60.0).floor() as usize;
    match game.me.get(minute) {
        Some(frame) if frame.cs >= FULL_CLEAR_CS => Ok(full),
        _ => Err(Rejected::DoesNotMatch),
    }
}

#[cfg(test)]
mod tests {
    use rift_types::{ChampionId, Minute, Region};

    use super::*;

    fn claim(full: f64) -> ClearClaim {
        let camps = (0..6).map(|i| full - f64::from(5 - i) * 15.0).collect();
        ClearClaim { region: Region::Euw1, game_id: 1, puuid: "me".into(), camps }
    }

    /// A jungler with `cs` at each minute's frame, from minute 1.
    fn game(cs: &[u32]) -> PlayerTimeline {
        PlayerTimeline {
            match_id: "EUW1_1".into(),
            champion: ChampionId(62),
            role: Some(Role::Jungle),
            win: true,
            duration: 1800,
            runes: vec![],
            me: cs.iter().map(|&cs| Minute { cs, ..Minute::default() }).collect(),
            opponent: vec![],
            gold_lead: vec![],
            events: vec![],
        }
    }

    #[test]
    fn takes_a_clear_that_fits_its_minute() {
        // 0 at 1:00, 4 at 2:00, 16 at 3:00, 24 at 4:00: the clear ended between 3:00 and 4:00.
        let jungler = game(&[0, 4, 16, 24, 30]);
        assert_eq!(verify(&claim(205.3), &jungler), Ok(205.3));
        assert_eq!(verify(&claim(178.0), &jungler), Err(Rejected::DoesNotMatch), "claims the minute before");
        assert_eq!(verify(&claim(1500.0), &jungler), Err(Rejected::DoesNotMatch), "past the record");
    }

    #[test]
    fn turns_down_what_is_not_a_jungle_clear() {
        let jungler = game(&[0, 4, 16, 24]);
        assert_eq!(verify(&ClearClaim { camps: vec![100.0, 120.0], ..claim(0.0) }, &jungler), Err(Rejected::NotAClear));
        let unordered = ClearClaim { camps: vec![100.0, 90.0, 120.0, 140.0, 160.0, 200.0], ..claim(0.0) };
        assert_eq!(verify(&unordered, &jungler), Err(Rejected::NotAClear));
        assert_eq!(verify(&claim(140.0), &jungler), Err(Rejected::TooFast));
        let laner = PlayerTimeline { role: Some(Role::Middle), ..jungler };
        assert_eq!(verify(&claim(205.0), &laner), Err(Rejected::NotJungle));
    }
}

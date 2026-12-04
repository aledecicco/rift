//! What the in-game overlay shows: the build chosen before the game, checked against the player's
//! levels and items. It repeats the build's own plan and adds nothing the game does not show.

use lcu::live::LiveGame;
use rift_types::{Ability, Role};
use serde::Serialize;

use crate::builds::BuildView;
use crate::ddragon::Item;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Overlay {
    /// Data Dragon version, for icons.
    pub version: String,
    pub champion: String,
    pub role: Role,
    pub cs_per_minute: f64,
    pub next_skill: Option<NextSkill>,
    pub items: Vec<BuildItem>,
    /// The player's focus goal, filled in by the caller.
    pub goal: Option<crate::goals::Progress>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct NextSkill {
    pub ability: Ability,
    /// A skill point is waiting for it now, rather than at a later level.
    pub now: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BuildItem {
    pub item: Item,
    pub owned: bool,
}

#[must_use]
pub fn derive(game: &LiveGame, version: &str, champion: &str, build: &BuildView) -> Overlay {
    Overlay {
        version: version.to_owned(),
        champion: champion.to_owned(),
        role: build.role,
        cs_per_minute: game.cs_per_minute(),
        next_skill: next_skill(&build.skill_order, game.ranks, game.level),
        items: build
            .core_items
            .iter()
            .map(|item| BuildItem { item: item.clone(), owned: game.items.contains(&item.id) })
            .collect(),
        goal: None,
    }
}

/// The first point of `order` the player has not spent. A player who strays from the order keeps
/// getting the build's next point for each skill, so one early mistake does not stall the advice.
fn next_skill(order: &[Ability], ranks: [u8; 4], level: u8) -> Option<NextSkill> {
    let mut planned = [0u8; 4];
    order.iter().enumerate().find_map(|(i, &ability)| {
        planned[ability as usize] += 1;
        (planned[ability as usize] > ranks[ability as usize])
            .then(|| NextSkill { ability, now: i < usize::from(level) })
    })
}

#[cfg(test)]
mod tests {
    use rift_types::RankFilter;

    use super::*;
    use crate::{builds, ddragon};

    use Ability::{E, Q, R, W};

    fn game(level: u8, ranks: [u8; 4], items: &[u32]) -> LiveGame {
        LiveGame {
            game_time: 600.0,
            champion: "Ahri".into(),
            position: Some(Role::Middle),
            level,
            ranks,
            creep_score: 75,
            deaths: 0,
            items: items.to_vec(),
            players: vec![],
        }
    }

    async fn build() -> BuildView {
        let data = ddragon::tests::game_data().await;
        let patch = rift_types::Patch::from_ddragon_version("16.23.1").unwrap();
        let build = builds::mock(ddragon::tests::ahri().id, "Mage", Role::Middle, &patch, RankFilter::Emerald, &data);
        builds::resolve(&build.unwrap(), &data).unwrap()
    }

    #[test]
    fn follows_the_skill_order_one_point_at_a_time() {
        let order = [Q, W, E, Q, Q, R];
        assert_eq!(next_skill(&order, [0, 0, 0, 0], 1), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [1, 0, 0, 0], 1), Some(NextSkill { ability: W, now: false }), "for level 2");
        assert_eq!(next_skill(&order, [2, 1, 1, 0], 5), Some(NextSkill { ability: Q, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 0], 6), Some(NextSkill { ability: R, now: true }));
        assert_eq!(next_skill(&order, [3, 1, 1, 1], 6), None, "the order is done");
    }

    #[test]
    fn a_player_off_the_order_gets_the_points_still_missing() {
        let order = [Q, W, E, Q, Q, R];
        // W at level 1 instead of Q: Q is still owed.
        assert_eq!(next_skill(&order, [0, 1, 0, 0], 2), Some(NextSkill { ability: Q, now: true }));
        // Two points in E: the build's points in Q come next, then R.
        assert_eq!(next_skill(&order, [1, 1, 2, 0], 4), Some(NextSkill { ability: Q, now: true }));
    }

    #[tokio::test]
    async fn checks_off_the_core_items_the_player_owns() {
        let build = build().await;
        let first = build.core_items[0].id;

        let overlay = derive(&game(9, [5, 1, 3, 0], &[first, 1055, 3340]), "16.23.1", "Ahri", &build);

        assert_eq!(overlay.items.len(), build.core_items.len());
        assert!(overlay.items[0].owned);
        assert!(overlay.items[1..].iter().all(|i| !i.owned));
        assert_eq!(overlay.role, Role::Middle);
        assert!((overlay.cs_per_minute - 7.5).abs() < 1e-9);
    }

    #[tokio::test]
    async fn the_recorded_game_has_a_skill_to_level_at_every_snapshot_until_the_order_ends() {
        let build = build().await;
        for name in ["early", "mid", "late"] {
            let path = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
            let data = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
            let game = lcu::live::parse(&data).unwrap();
            let overlay = derive(&game, "16.23.1", "Viego", &build);
            if game.level < 18 {
                assert!(overlay.next_skill.is_some(), "{name}");
            }
        }
    }
}

//! Every badge's name and what it takes, for the stats server, which reads them from Riot's record
//! of a game, and the desktop app, which proves some of them from the game itself as it is played.
//!
//! [`Feats`] holds the numbers both sources can tell, so the badges they prove are decided once,
//! here, by [`PROVABLE`].

use crate::Badge;

/// A badge: its id, its title and what it takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Kind {
    pub id: &'static str,
    pub title: &'static str,
    pub description: &'static str,
}

impl Kind {
    #[must_use]
    pub fn badge(&self) -> Badge {
        Badge { id: self.id.into(), title: self.title.into(), description: self.description.into() }
    }
}

const fn kind(id: &'static str, title: &'static str, description: &'static str) -> Kind {
    Kind { id, title, description }
}

pub const PENTA: Kind = kind("penta", "Penta", "A pentakill");
pub const ONE_HP: Kind = kind("one-hp", "1 HP Club", "Lived through a fight on single-digit health");
pub const MAIN_CHARACTER: Kind =
    kind("main-character", "Main Character", "Took damage from the whole enemy team, got a kill, and lived");
pub const UNSTOPPABLE: Kind =
    kind("unstoppable", "Unstoppable", "Lived through three crowd control effects in one fight");
pub const IMMORTAL: Kind = kind("immortal", "Immortal", "Never died in a game of 20 minutes or more");
pub const GRAY_SCREEN: Kind = kind("gray-screen", "Gray Screen Enjoyer", "Spent a quarter of the game dead");
pub const MATRIX: Kind = kind("matrix", "Matrix", "Dodged 10 skillshots at the last moment");
pub const ONE_BUTTON: Kind = kind("one-button", "One Button", "A multikill with a single spell");
pub const FLASH_FORWARD: Kind = kind("flash-forward", "Flash Forward", "A multikill right after an aggressive Flash");
pub const DELIVERY: Kind = kind("delivery", "Delivery Service", "Knocked an enemy into your team, and they died");
pub const ONE_V_X: Kind = kind("one-v-x", "1vX", "Three kills while outnumbered");
pub const LEVEL_1: Kind = kind("level-1", "Level 1 Menace", "A takedown before the jungle camps spawned");
pub const FOUNTAIN: Kind = kind("fountain", "Fountain Diver", "A takedown in the enemy fountain");
pub const SMITELESS: Kind = kind("smiteless", "Smiteless", "Stole an epic monster without Smite");
pub const SOLO_BARON: Kind = kind("solo-baron", "Solo Baron", "Killed Baron alone");
pub const BACKDOOR: Kind = kind("backdoor", "Backdoor", "Killed the Nexus while outnumbered");
pub const OPEN_NEXUS: Kind = kind("open-nexus", "Open Nexus, Still Won", "Won after your Nexus was open");
pub const KILL_DEFICIT: Kind = kind("kill-deficit", "Down 15, Still Won", "Won after trailing by 15 kills");
pub const LOST_INHIBITOR: Kind =
    kind("lost-inhibitor", "Lost an Inhibitor, Still Won", "Won after losing an inhibitor");
pub const FOUR_V_FIVE: Kind = kind("four-v-five", "4v5 Victory", "Won with a teammate away");
pub const DANCE: Kind = kind("dance", "Dance Partner", "Danced with the Rift Herald");
pub const NINJA_RECALL: Kind = kind("ninja-recall", "Ninja Recall", "Recalled unseen five times");
pub const PLANT_YEET: Kind = kind("plant-yeet", "Plant Yeet", "Used a Blast Cone to jump away from an enemy");
pub const WAVE_EATER: Kind = kind("wave-eater", "Wave Eater", "Killed 20 minions in 3 seconds");
pub const TURRET_HUGGER: Kind = kind("turret-hugger", "Turret Hugger", "Three kills under your own turret");
pub const THIEF: Kind = kind("thief", "Thief", "Stole two enemy buffs");
pub const MEJAIS: Kind = kind("mejais", "Full Mejai's", "Fully stacked Mejai's Soulstealer in time");
pub const ASSIST_MACHINE: Kind = kind("assist-machine", "Assist Machine", "12 assists in a row without dying");
pub const SWEEPER: Kind = kind("sweeper", "Sweeper", "Cleared three wards with one Oracle Lens sweep");
pub const PING_SPAMMER: Kind = kind("ping-spammer", "Ping Spammer", "Pinged 150 times");

/// The shortest game, in seconds, that a game without a death earns [`IMMORTAL`] in.
pub const IMMORTAL_SECONDS: u32 = 20 * 60;
/// Kills a team must trail by, then win, for [`KILL_DEFICIT`].
pub const KILLS_DOWN: u32 = 15;
/// Assists in a row for [`ASSIST_MACHINE`].
pub const ASSISTS_IN_A_ROW: u32 = 12;

/// One player's numbers in one game that both Riot's record of it and the game's own scoreboard
/// and kill feed can tell.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Feats {
    pub won: bool,
    pub deaths: u32,
    /// Seconds played.
    pub seconds: u32,
    pub pentas: u32,
    /// The most kills the player's team trailed by.
    pub kill_deficit: u32,
    /// The player's team lost an inhibitor.
    pub lost_inhibitor: bool,
    /// Epic monsters the player stole without Smite.
    pub smiteless_steals: u32,
    /// Barons the player killed with no teammate helping.
    pub solo_barons: u32,
    /// Runs of [`ASSISTS_IN_A_ROW`] assists without dying.
    pub assist_runs: u32,
}

/// When a game's [`Feats`] earn a badge.
pub type Proof = fn(&Feats) -> bool;

/// The badges [`Feats`] prove, in the order badges show, each with when a game earns it.
pub const PROVABLE: &[(Kind, Proof)] = &[
    (PENTA, |f| f.pentas >= 1),
    (IMMORTAL, |f| f.deaths == 0 && f.seconds >= IMMORTAL_SECONDS),
    (SMITELESS, |f| f.smiteless_steals >= 1),
    (SOLO_BARON, |f| f.solo_barons >= 1),
    (KILL_DEFICIT, |f| f.won && f.kill_deficit >= KILLS_DOWN),
    (LOST_INHIBITOR, |f| f.won && f.lost_inhibitor),
    (ASSIST_MACHINE, |f| f.assist_runs >= 1),
];

/// Whether `feats` earn `kind`; `false` for a badge they cannot prove.
#[must_use]
pub fn earns(feats: &Feats, kind: Kind) -> bool {
    PROVABLE.iter().any(|(k, earned)| *k == kind && earned(feats))
}

/// The badges `feats` prove, in the order badges show.
#[must_use]
pub fn proven(feats: &Feats) -> Vec<Badge> {
    PROVABLE.iter().filter(|(_, earned)| earned(feats)).map(|(kind, _)| kind.badge()).collect()
}

/// The badges `feats` prove for good while the game still runs: those no later death and no loss
/// can take away, in the order badges show.
#[must_use]
pub fn secured(feats: &Feats) -> Vec<Badge> {
    proven(&Feats { won: false, deaths: u32::MAX, ..*feats })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(feats: &Feats) -> Vec<String> {
        proven(feats).into_iter().map(|b| b.id).collect()
    }

    #[test]
    fn each_provable_badge_starts_at_its_threshold() {
        let won = Feats { won: true, deaths: 3, seconds: 1800, ..Feats::default() };
        assert_eq!(ids(&won), Vec::<String>::new(), "an ordinary win");
        assert_eq!(ids(&Feats { deaths: 0, seconds: IMMORTAL_SECONDS, ..won }), ["immortal"]);
        assert_eq!(ids(&Feats { deaths: 0, seconds: IMMORTAL_SECONDS - 1, ..won }), Vec::<String>::new());
        assert_eq!(ids(&Feats { kill_deficit: KILLS_DOWN, ..won }), ["kill-deficit"]);
        assert_eq!(ids(&Feats { kill_deficit: KILLS_DOWN - 1, ..won }), Vec::<String>::new());
        assert_eq!(ids(&Feats { lost_inhibitor: true, kill_deficit: 20, won: false, ..won }), Vec::<String>::new());
        assert_eq!(
            ids(&Feats { pentas: 1, smiteless_steals: 1, solo_barons: 1, assist_runs: 1, lost_inhibitor: true, ..won }),
            ["penta", "smiteless", "solo-baron", "lost-inhibitor", "assist-machine"],
            "in the order badges show"
        );
        assert!(earns(&Feats { pentas: 2, ..won }, PENTA));
        assert!(!earns(&Feats { pentas: 2, ..won }, MATRIX), "a badge feats cannot prove");
        assert_eq!(
            PENTA.badge(),
            Badge { id: "penta".into(), title: "Penta".into(), description: "A pentakill".into() }
        );
    }

    #[test]
    fn while_the_game_runs_only_badges_no_death_or_loss_can_undo_are_secured() {
        let running = Feats {
            deaths: 0,
            seconds: IMMORTAL_SECONDS + 60,
            kill_deficit: 20,
            lost_inhibitor: true,
            ..Feats::default()
        };
        let won = Feats { won: true, ..running };
        assert_eq!(ids(&won), ["immortal", "kill-deficit", "lost-inhibitor"], "proven once the game is won");
        let secured = |feats: &Feats| secured(feats).into_iter().map(|b| b.id).collect::<Vec<_>>();
        assert_eq!(secured(&won), Vec::<String>::new(), "a death or a loss could still undo each");
        assert_eq!(
            secured(&Feats { pentas: 1, smiteless_steals: 1, solo_barons: 1, assist_runs: 1, ..won }),
            ["penta", "smiteless", "solo-baron", "assist-machine"]
        );
    }
}

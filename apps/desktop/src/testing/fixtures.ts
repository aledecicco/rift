import type { BuildView, Catalog, ChampSelect, Role } from "../types";

const rune = (id: number, name: string) => ({ id, name, icon: `perk-images/${id}.png`, summary: `${name} summary` });

/** A Sorcery/Inspiration mage build that maxes Q, then E, then W. */
export function ahriBuild(role: Role = "MIDDLE"): BuildView {
  return {
    role,
    rank: "ALL",
    games: 4000,
    wins: 2100,
    page: { primary_style: 8200, sub_style: 8300, perks: [8214, 8226, 8210, 8237, 8345, 8347, 5008, 5008, 5011] },
    primary: {
      id: 8200,
      name: "Sorcery",
      icon: "perk-images/Styles/7202_Sorcery.png",
      runes: [
        rune(8214, "Summon Aery"),
        rune(8226, "Manaflow Band"),
        rune(8210, "Transcendence"),
        rune(8237, "Scorch"),
      ],
    },
    secondary: {
      id: 8300,
      name: "Inspiration",
      icon: "perk-images/Styles/7203_Whimsy.png",
      runes: [rune(8345, "Biscuit Delivery"), rune(8347, "Cosmic Insight")],
    },
    shards: [rune(5008, "Adaptive Force"), rune(5008, "Adaptive Force"), rune(5011, "Health")],
    summoner_spells: [
      { id: 4, name: "Flash", image: "SummonerFlash.png" },
      { id: role === "TOP" ? 12 : 14, name: role === "TOP" ? "Teleport" : "Ignite", image: "SummonerDot.png" },
    ],
    skill_order: ["Q", "E", "W", "Q", "Q", "R", "Q", "E", "Q", "E", "R", "E", "E", "W", "W", "R", "W", "W"],
    starting_items: [
      { id: 1056, name: "Doran's Ring", gold: 400 },
      { id: 2003, name: "Health Potion", gold: 50 },
    ],
    core_items: [
      { id: 6655, name: "Luden's Echo", gold: 2850 },
      { id: 3020, name: "Sorcerer's Shoes", gold: 1100 },
      { id: 3089, name: "Rabadon's Deathcap", gold: 3500 },
      { id: 3135, name: "Void Staff", gold: 3000 },
    ],
  };
}

export const catalog: Catalog = {
  version: "16.23.1",
  patch: "16.23",
  champions: [
    { id: 103, slug: "Ahri", name: "Ahri", title: "the Nine-Tailed Fox" },
    { id: 62, slug: "MonkeyKing", name: "Wukong", title: "the Monkey King" },
  ],
};

const player = (cell_id: number, overrides: Partial<ChampSelect["allies"][number]> = {}) => ({
  cell_id,
  position: null,
  champion: null,
  pick: "none" as const,
  is_me: false,
  acting: false,
  summoner_spells: null,
  ...overrides,
});

/** Mid-draft: the player hovers Ahri, a teammate is picking, one has planned Wukong, one locked a champion the catalog lacks. */
export function midDraft(): ChampSelect {
  return {
    phase: "BAN_PICK",
    queue_id: 420,
    allies: [
      player(5, {
        position: "TOP",
        champion: 103,
        pick: "hovering",
        is_me: true,
        acting: true,
        summoner_spells: [4, 12],
      }),
      player(6, { position: "JUNGLE", acting: true, summoner_spells: [4, 11] }),
      player(7, { position: "MIDDLE", champion: 62, pick: "intent" }),
      player(8, { position: "BOTTOM", champion: 999, pick: "locked" }),
      player(9, { position: "UTILITY" }),
    ],
    enemies: [player(0, { champion: 62, pick: "locked" }), player(1), player(2), player(3), player(4)],
    ally_bans: [62],
    enemy_bans: [103, 999],
  };
}

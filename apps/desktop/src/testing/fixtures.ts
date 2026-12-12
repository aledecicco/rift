import type {
  BuildChoice,
  BuildView,
  Catalog,
  ChampSelect,
  LivePlayer,
  LiveTrack,
  LiveView,
  MatchDetailView,
  PlayerView,
  ProfileView,
  Role,
  StatsSnapshot,
} from "../types";

const rune = (id: number, name: string) => ({ id, name, icon: `perk-images/${id}.png`, summary: `${name} summary` });

/**
 * A Sorcery/Inspiration mage build that maxes Q, then E, then W, with two alternatives: Arcane Comet
 * instead of Summon Aery, and Malignance first instead of Luden's Echo.
 */
export function ahriBuild(role: Role = "MIDDLE"): BuildView {
  const main = ahriMain(role);
  const comet = rune(8229, "Arcane Comet");
  const malignance = { id: 3118, name: "Malignance", gold: 2700 };
  return {
    role,
    rank: "ALL",
    ...main,
    alternatives: [
      {
        ...main,
        games: 1500,
        wins: 690,
        page: { ...main.page, perks: [8229, ...main.page.perks.slice(1)] },
        primary: { ...main.primary, runes: [comet, ...main.primary.runes.slice(1)] },
      },
      { ...main, games: 900, wins: 486, core_items: [malignance, ...main.core_items.slice(1)] },
    ],
  };
}

function ahriMain(role: Role): BuildChoice {
  return {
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
      { id: 4, name: "Flash", image: "SummonerFlash.png", summary: "", cooldown: "" },
      {
        id: role === "TOP" ? 12 : 14,
        name: role === "TOP" ? "Teleport" : "Ignite",
        image: "SummonerDot.png",
        summary: "",
        cooldown: "",
      },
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

/** This patch's numbers for the fixture catalog's champions. */
export const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [[103, 9_000]],
  rows: [
    { champion: 103, role: "MIDDLE", games: 5_000, wins: 2_550 },
    { champion: 62, role: "TOP", games: 3_000, wins: 1_500 },
  ],
};

export const catalog: Catalog = {
  version: "16.23.1",
  patch: "16.23",
  champions: [
    {
      id: 103,
      slug: "Ahri",
      name: "Ahri",
      title: "the Nine-Tailed Fox",
      tags: ["Mage", "Assassin"],
      ratings: { attack: 3, magic: 8, defense: 4 },
    },
    {
      id: 62,
      slug: "MonkeyKing",
      name: "Wukong",
      title: "the Monkey King",
      tags: ["Fighter", "Tank"],
      ratings: { attack: 8, magic: 2, defense: 5 },
    },
  ],
};

const player = (cell_id: number, overrides: Partial<ChampSelect["allies"][number]> = {}) => ({
  cell_id,
  position: null,
  champion: null,
  pick: "none" as const,
  is_me: false,
  acting: null,
  banning: null,
  summoner_spells: null,
  skin: null,
  ...overrides,
});

/**
 * Mid-draft: the player hovers Ahri in skin 14, a teammate is picking, one has planned Wukong, one
 * locked a champion the catalog lacks.
 */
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
        acting: "pick",
        summoner_spells: [4, 12],
        skin: 14,
      }),
      player(6, { position: "JUNGLE", acting: "pick", summoner_spells: [4, 11] }),
      player(7, { position: "MIDDLE", champion: 62, pick: "intent" }),
      player(8, { position: "BOTTOM", champion: 999, pick: "locked", skin: 3 }),
      player(9, { position: "UTILITY" }),
    ],
    enemies: [player(0, { champion: 62, pick: "locked" }), player(1), player(2), player(3), player(4)],
    ally_bans: [62],
    enemy_bans: [103, 999],
  };
}

/** A ranked solo player with one win on Ahri and one loss on Wukong, an hour and a day ago. */
export function caps(now = Date.now()): ProfileView {
  const flash = { id: 4, name: "Flash", image: "SummonerFlash.png", summary: "", cooldown: "" };
  return {
    mocked: false,
    riot_id: { game_name: "Caps", tag_line: "EUW" },
    region: "EUW1",
    level: 412,
    profile_icon: 7,
    ranked: [{ queue: "RANKED_SOLO_5x5", tier: "GOLD", division: 2, league_points: 54, wins: 120, losses: 110 }],
    matches: [
      {
        id: "EUW1_7200000014",
        queue_id: 420,
        started_at: now - 3_600_000,
        duration_seconds: 1694,
        champion: 103,
        role: "MIDDLE",
        win: true,
        remake: false,
        kills: 5,
        deaths: 2,
        assists: 9,
        creep_score: 211,
        items: [{ id: 3089, name: "Rabadon's Deathcap", gold: 3500 }],
        trinket: { id: 3340, name: "Stealth Ward", gold: 0 },
        summoner_spells: [flash, { id: 14, name: "Ignite", image: "SummonerDot.png", summary: "", cooldown: "" }],
      },
      {
        id: "EUW1_7200000007",
        queue_id: 450,
        started_at: now - 26 * 3_600_000,
        duration_seconds: 1200,
        champion: 62,
        role: null,
        win: false,
        remake: false,
        kills: 3,
        deaths: 0,
        assists: 1,
        creep_score: 60,
        items: [],
        trinket: null,
        summoner_spells: [flash],
      },
    ],
  };
}

/**
 * Both teams of Caps's first game: Caps won on Ahri from the red side, against Someone on Wukong
 * and a bot on a champion the catalog lacks.
 */
export function capsGame(): MatchDetailView {
  const flash = { id: 4, name: "Flash", image: "SummonerFlash.png", summary: "", cooldown: "" };
  const line = (overrides: Partial<PlayerView>): PlayerView => ({
    owner: false,
    riot_id: null,
    champion: 999,
    skin: null,
    role: null,
    champion_level: 9,
    kills: 0,
    deaths: 3,
    assists: 1,
    creep_score: 40,
    gold: 4_530,
    damage: 2_150,
    damage_taken: 9_400,
    vision: 12,
    wards_placed: 5,
    wards_killed: 1,
    items: [],
    trinket: null,
    summoner_spells: [flash],
    ...overrides,
  });
  return {
    id: "EUW1_7200000014",
    queue_id: 420,
    started_at: Date.now() - 3_600_000,
    duration_seconds: 1694,
    teams: [
      {
        win: false,
        players: [
          line({
            riot_id: { game_name: "Someone", tag_line: "EUW" },
            champion: 62,
            role: "TOP",
            champion_level: 15,
            kills: 1,
            deaths: 5,
            assists: 2,
            creep_score: 154,
            gold: 9_870,
            damage: 14_210,
            summoner_spells: [
              flash,
              { id: 12, name: "Teleport", image: "SummonerTeleport.png", summary: "", cooldown: "" },
            ],
          }),
          line({}),
        ],
      },
      {
        win: true,
        players: [
          line({
            owner: true,
            riot_id: { game_name: "Caps", tag_line: "EUW" },
            champion: 103,
            role: "MIDDLE",
            champion_level: 16,
            kills: 5,
            deaths: 2,
            assists: 9,
            creep_score: 211,
            gold: 12_000,
            damage: 23_874,
            damage_taken: 18_220,
            vision: 21,
            wards_placed: 11,
            wards_killed: 3,
            items: [{ id: 3089, name: "Rabadon's Deathcap", gold: 3500 }],
            trinket: { id: 3340, name: "Stealth Ward", gold: 0 },
            summoner_spells: [flash, { id: 14, name: "Ignite", image: "SummonerDot.png", summary: "", cooldown: "" }],
          }),
        ],
      },
    ],
  };
}

const track = (you: number[], usual: number[], standing: LiveTrack["standing"]): LiveTrack => {
  const at = (i: number, of: number) => (i === of - 1 ? 610 : (i + 1) * 60);
  return {
    you: you.map((value, i) => ({ at: at(i, you.length), value })),
    usual: usual.map((value, i) => ({ at: at(i, you.length), value })),
    standing,
  };
};

/**
 * Ahri at 10:10 of a game: a kill and a double kill, an assist, a dragon taken and a tower lost, a
 * finished item, two deaths, a penta, and the path's second item next.
 */
export function liveView(overrides: Partial<LiveView> = {}): LiveView {
  return {
    at: 610,
    respawn: null,
    score: { level: 9, kills: 3, deaths: 2, assists: 1, cs: 72, vision: 11, gold: 4630 },
    pace: {
      cs: track([8, 15, 72], [6, 12, 61], "ahead"),
      gold: track([500, 900, 4630], [500, 880, 4800], "even"),
    },
    feed: [
      { kind: "kill", at: 200, victim: "MonkeyKing", streak: 1, ace: false },
      { kind: "assist", at: 260, victim: "MonkeyKing" },
      { kind: "objective", at: 300, objective: "ocean_dragon", ours: true, stolen: true, count: 1 },
      { kind: "objective", at: 420, objective: "voidgrub", ours: false, stolen: false, count: 3 },
      { kind: "kill", at: 500, victim: "MonkeyKing", streak: 2, ace: true },
      { kind: "objective", at: 560, objective: "tower", ours: false, stolen: false, count: 1 },
    ],
    built: [{ at: 480, item: { id: 6655, name: "Luden's Echo", gold: 2850 } }],
    deaths: [
      { at: 330, killer: "MonkeyKing", killer_level: 8, level: 6, enemies: 2, unspent_gold: 1500 },
      { at: 540, killer: null, killer_level: null, level: 8, enemies: 0, unspent_gold: 200 },
    ],
    badges: [{ id: "penta", title: "Penta", description: "A pentakill" }],
    path: [
      { item: { id: 6655, name: "Luden's Echo", gold: 2850 }, owned: true, at: 480 },
      { item: { id: 3020, name: "Sorcerer's Shoes", gold: 1100 }, owned: false, at: null },
      { item: { id: 3089, name: "Rabadon's Deathcap", gold: 3600 }, owned: false, at: null },
    ],
    next: {
      gold: 450,
      parts: [
        { item: { id: 1001, name: "Boots", gold: 300 }, price: 300, affordable: true },
        { item: { id: 1052, name: "Amplifying Tome", gold: 400 }, price: null, affordable: false },
      ],
    },
    runes: null,
    ...overrides,
  };
}

/** The loading screen of a game: Caps on Ahri in skin 14 with a bot ally, against Wukong in skin 5. */
export function loadingScreen(): LivePlayer[] {
  const id = (game_name: string) => ({ game_name, tag_line: "EUW" });
  return [
    { riot_id: id("Caps"), champion: "Ahri", position: "MIDDLE", ally: true, is_me: true, skin: 14 },
    { riot_id: null, champion: "MonkeyKing", position: "TOP", ally: true, is_me: false, skin: 0 },
    { riot_id: id("Rekkles"), champion: "MonkeyKing", position: "BOTTOM", ally: false, is_me: false, skin: 5 },
  ];
}

import type { Death, GameRecord } from "../types";

export const death = (overrides: Partial<Death> = {}): Death => ({
  at: 420,
  killer: "MonkeyKing",
  killer_level: 8,
  level: 8,
  enemies: 1,
  unspent_gold: 300,
  ...overrides,
});

/** A 30-minute Ahri game against Wukong, 7 CS a minute. */
export const game = (overrides: Partial<GameRecord> = {}): GameRecord => ({
  ended_at: 1_700_000_000_000,
  game_id: 42,
  champion: "Ahri",
  skin: null,
  role: "MIDDLE",
  opponent: "MonkeyKing",
  won: true,
  seconds: 1834,
  cs: Array.from({ length: 30 }, (_, i) => (i + 1) * 7),
  deaths: [],
  note: null,
  patch: "16.23",
  clear: [],
  player: { puuid: "puuid-me", region: "EUW1" },
  ...overrides,
});

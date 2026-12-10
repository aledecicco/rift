import { describe, expect, test } from "vitest";
import { likelyOpponent, mainRole, myRole, suggest, unavailable } from "./draft";
import type { ChampSelect, ChampSelectPlayer, Matchups, StatsSnapshot } from "./types";

const player = (cell_id: number, overrides: Partial<ChampSelectPlayer> = {}): ChampSelectPlayer => ({
  cell_id,
  position: null,
  champion: null,
  pick: "none",
  is_me: false,
  acting: null,
  banning: null,
  summoner_spells: null,
  skin: null,
  ...overrides,
});

// Ahri 103, Zed 238, Orianna 61, Syndra 134, Lux 99, Yasuo 157, Wukong 62.
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [],
  rows: [
    { champion: 103, role: "MIDDLE", games: 5000, wins: 2550 },
    { champion: 61, role: "MIDDLE", games: 4000, wins: 2000 },
    { champion: 134, role: "MIDDLE", games: 3000, wins: 1560 },
    { champion: 99, role: "MIDDLE", games: 50, wins: 40 },
    { champion: 99, role: "UTILITY", games: 6000, wins: 3060 },
    { champion: 238, role: "MIDDLE", games: 6000, wins: 3000 },
    { champion: 157, role: "MIDDLE", games: 2000, wins: 980 },
    { champion: 157, role: "TOP", games: 2500, wins: 1250 },
    { champion: 62, role: "TOP", games: 3000, wins: 1500 },
  ],
};

function select(overrides: Partial<ChampSelect> = {}): ChampSelect {
  return {
    phase: "BAN_PICK",
    queue_id: 420,
    allies: [player(0, { position: "TOP" }), player(1, { position: "MIDDLE", is_me: true })],
    enemies: [player(5, { champion: 238, pick: "locked" }), player(6, { champion: 62, pick: "locked" })],
    ally_bans: [],
    enemy_bans: [],
    ...overrides,
  };
}

const matchups = (champion: number, opponents: Matchups["opponents"]): [number, Matchups] => [
  champion,
  { champion, role: "MIDDLE", patch: "16.23", rank: "ALL", opponents },
];

describe("draft help", () => {
  test("finds the player's role, and what is taken", () => {
    expect(myRole(select())).toBe("MIDDLE");
    const taken = unavailable(
      select({
        allies: [player(0, { champion: 134, pick: "hovering" }), player(1, { champion: 103, is_me: true })],
        ally_bans: [99],
        enemy_bans: [61],
      }),
    );
    expect([...taken].sort((a, b) => a - b)).toEqual([61, 62, 99, 134, 238]);
  });

  test("places hidden enemy roles by where each champion is played most", () => {
    expect(mainRole(snapshot, 157)).toBe("TOP");
    expect(mainRole(snapshot, 1)).toBeNull();
    expect(likelyOpponent(select(), "MIDDLE", snapshot)).toBe(238);
    expect(likelyOpponent(select(), "TOP", snapshot)).toBe(62);
    expect(likelyOpponent(select(), "JUNGLE", snapshot)).toBeNull();
    const shown = select({ enemies: [player(5, { champion: 62, position: "MIDDLE" })] });
    expect(likelyOpponent(shown, "MIDDLE", snapshot), "a role the client shows wins").toBe(62);
  });

  test("ranks the pool by its record against the lane opponent, blended with its record overall", () => {
    const table = new Map([
      matchups(103, [{ opponent: 238, games: 400, wins: 180 }]),
      matchups(61, [{ opponent: 238, games: 600, wins: 336 }]),
      matchups(134, [{ opponent: 157, games: 300, wins: 200 }]),
    ]);
    const picks = suggest(select(), [103, 61, 134, 99, 238, 1], snapshot, table);

    expect(picks.map((p) => p.champion)).toEqual([61, 134, 103]);
    expect(picks[0]?.matchup).toEqual({ opponent: 238, games: 600, wins: 336 });
    expect(picks[0]?.estimate).toBeCloseTo((336 + 40 * 0.5) / 640, 6);
    expect(picks[1]?.matchup, "no games into Zed: its overall record stands").toBeNull();
    expect(picks.map((p) => p.recency)).toEqual([1, 2, 0]);
  });

  test("leaves out the taken, the rarely played in this role, and modes without roles", () => {
    const picks = suggest(select({ enemy_bans: [61] }), [103, 61, 99], snapshot, new Map());
    expect(
      picks.map((p) => p.champion),
      "Orianna banned, Lux mid on 50 games",
    ).toEqual([103]);
    expect(suggest(select({ allies: [player(1, { is_me: true })] }), [103], snapshot, new Map())).toEqual([]);
  });

  test("equal estimates keep the most recently played first, and three at most", () => {
    const even: StatsSnapshot = {
      ...snapshot,
      rows: [1, 2, 3, 4].map((champion) => ({ champion, role: "MIDDLE", games: 1000, wins: 500 })),
    };
    expect(suggest(select({ enemies: [] }), [4, 3, 2, 1], even, new Map()).map((p) => p.champion)).toEqual([4, 3, 2]);
  });
});

import { describe, expect, test } from "vitest";
import { mainRoles, poolDoctor } from "./pool";
import { game } from "./testing/games";
import type { Catalog, ChampionSummary, GameRecord, StatsSnapshot } from "./types";

const champion = (id: number, slug: string, tags: string[], magic: number): ChampionSummary => ({
  id,
  slug,
  name: slug,
  title: "",
  tags,
  ratings: { attack: 10 - magic, magic, defense: 3 },
});

const catalog: Catalog = {
  version: "16.23.1",
  patch: "16.23",
  champions: [
    champion(103, "Ahri", ["Mage", "Assassin"], 8),
    champion(134, "Syndra", ["Mage"], 9),
    champion(91, "Talon", ["Assassin"], 1),
    champion(69, "Cassiopeia", ["Mage"], 10),
    champion(84, "Akali", ["Assassin", "Mage"], 2),
    champion(517, "Sylas", ["Mage", "Assassin"], 2),
  ],
};

const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 10_000,
  bans: [[103, 2_000]],
  rows: [
    { champion: 103, role: "MIDDLE", games: 5_000, wins: 2_500 },
    { champion: 69, role: "MIDDLE", games: 2_000, wins: 1_080 },
    { champion: 517, role: "MIDDLE", games: 3_000, wins: 1_560 },
    { champion: 84, role: "MIDDLE", games: 80, wins: 60 },
  ],
};

const games = (slug: string, results: boolean[]): GameRecord[] =>
  results.map((won) => game({ champion: slug, role: "MIDDLE", won }));

describe("poolDoctor", () => {
  test("names a thin, banned, one-damage-type pool and a weak link, and suggests a fix", () => {
    const history = [
      ...games(
        "Ahri",
        Array.from({ length: 12 }, (_, i) => i % 4 === 0),
      ),
      ...games(
        "Syndra",
        Array.from({ length: 12 }, (_, i) => i % 4 !== 0),
      ),
    ];
    const advice = poolDoctor(history, catalog, snapshot);
    expect(advice?.role).toBe("MIDDLE");
    expect(advice?.pool).toEqual(["Ahri", "Syndra"]);
    expect(advice?.notes).toEqual([
      "Two champions in your Mid pool. One ban or counter pick leaves you on something you rarely play.",
      "Ahri is banned in 20.0% of games. Keep a second pick ready.",
      "All your Mid champions deal mostly magic damage. A physical pick helps when your team leans the same way.",
      "You win 25.0% on Ahri, against 75.0% on your other Mid champions.",
    ]);
    expect(advice?.suggestion).toEqual({
      slug: "Sylas",
      reason: "A mage like Ahri, deals physical damage, and wins 52.0% as Mid this patch.",
    });
  });

  test("without a gap, suggests the strongest of the main champion's class", () => {
    const history = [
      ...games("Syndra", Array(6).fill(true)),
      ...games("Talon", Array(5).fill(true)),
      ...games("Akali", Array(4).fill(false)),
    ];
    const advice = poolDoctor(history, catalog, { ...snapshot, bans: [] });
    expect(advice?.notes).toEqual([]);
    expect(advice?.suggestion?.slug).toBe("Cassiopeia");
    const banned = poolDoctor(history, catalog, { ...snapshot, bans: [[69, 3_000]] });
    expect(banned?.suggestion?.slug, "not one banned in 15% or more of games").toBe("Sylas");
  });

  test("says nothing on too few games", () => {
    expect(poolDoctor(games("Ahri", [true, false]), catalog, snapshot)).toBeNull();
  });

  test("handles an empty pool, a physical one, and champions it does not know", () => {
    const scattered = ["Ahri", "Syndra", "Talon", "Akali", "Cassiopeia"].flatMap((slug) => games(slug, [true, false]));
    expect(poolDoctor(scattered, catalog, { ...snapshot, total_matches: 0 })?.notes).toEqual([
      "No champion in your Mid pool. One ban or counter pick leaves you on something you rarely play.",
    ]);

    const physical = [
      ...games("Talon", Array(6).fill(true)),
      ...games("Akali", Array(6).fill(true)),
      ...games("Unknown", Array(4).fill(true)),
    ];
    const advice = poolDoctor(physical, catalog, { ...snapshot, bans: [] });
    expect(advice?.pool).toEqual(["Talon", "Akali", "Unknown"]);
    expect(advice?.notes).toEqual([
      "All your Mid champions deal mostly physical damage. A magic pick helps when your team leans the same way.",
    ]);
    expect(advice?.suggestion).toEqual({
      slug: "Ahri",
      reason: "An assassin like Talon, deals magic damage, and wins 50.0% as Mid this patch.",
    });
  });

  test("falls back to any champion of the missing damage type when the class has none", () => {
    const history = [...games("Syndra", Array(6).fill(true)), ...games("Cassiopeia", Array(6).fill(true))];
    const rows = [
      ...snapshot.rows.filter((r) => r.champion !== 517),
      { champion: 91, role: "MIDDLE" as const, games: 4_000, wins: 2_040 },
    ];
    const advice = poolDoctor(history, catalog, { ...snapshot, bans: [], rows });
    expect(advice?.suggestion).toEqual({
      slug: "Talon",
      reason: "Deals physical damage, and wins 51.0% as Mid this patch.",
    });
  });
});

describe("mainRoles", () => {
  test("names the player's main and second role from their games, the one played last first on a tie", () => {
    const games = [
      game({ role: "TOP" }),
      game({ role: "UTILITY" }),
      game({ role: null }),
      game({ role: null }),
      game({ role: "UTILITY" }),
      game({ role: "TOP" }),
      game({ role: "MIDDLE" }),
    ];
    expect(mainRoles(games)).toEqual(["TOP", "UTILITY"]);
    expect(mainRoles([game({ role: "JUNGLE" }), game({ role: null })])).toEqual(["JUNGLE"]);
    expect(mainRoles([])).toEqual([]);
  });
});

import { describe, expect, test } from "vitest";
import { percent, sortRows, tierRows, titleCase } from "./tier";
import type { Catalog, StatsSnapshot } from "./types";

const catalog: Catalog = {
  version: "16.23.1",
  patch: "16.23",
  champions: [
    { id: 103, slug: "Ahri", name: "Ahri", title: "the Nine-Tailed Fox" },
    { id: 62, slug: "MonkeyKing", name: "Wukong", title: "the Monkey King" },
  ],
};

const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 1000,
  bans: [[103, 50]],
  rows: [
    { champion: 103, role: "MIDDLE", games: 200, wins: 110 },
    { champion: 62, role: "TOP", games: 100, wins: 45 },
    { champion: 62, role: "JUNGLE", games: 300, wins: 156 },
    { champion: 999, role: "TOP", games: 10, wins: 5 },
  ],
};

describe("tierRows", () => {
  test("derives rates from counts", () => {
    const ahri = tierRows(catalog, snapshot).find((r) => r.champion.id === 103);
    expect(ahri).toEqual({
      champion: catalog.champions[0],
      role: "MIDDLE",
      games: 200,
      winRate: 0.55,
      pickRate: 0.2,
      banRate: 0.05,
    });
  });

  test("treats champions with no bans as zero ban rate", () => {
    const wukong = tierRows(catalog, snapshot).filter((r) => r.champion.id === 62);
    expect(wukong.map((r) => r.banRate)).toEqual([0, 0]);
  });

  test("drops rows for champions missing from the catalog", () => {
    expect(tierRows(catalog, snapshot).map((r) => r.champion.id)).not.toContain(999);
  });
});

describe("sortRows", () => {
  const rows = tierRows(catalog, snapshot);

  test("sorts best first by the chosen key", () => {
    const byWin = sortRows(rows, { role: null, query: "", sort: "winRate" });
    expect(byWin.map((r) => [r.champion.name, r.role])).toEqual([
      ["Ahri", "MIDDLE"],
      ["Wukong", "JUNGLE"],
      ["Wukong", "TOP"],
    ]);
    const byGames = sortRows(rows, { role: null, query: "", sort: "games" });
    expect(byGames.map((r) => r.games)).toEqual([300, 200, 100]);
  });

  test("filters by role", () => {
    expect(sortRows(rows, { role: "TOP", query: "", sort: "winRate" }).map((r) => r.champion.name)).toEqual(["Wukong"]);
  });

  test("matches names case-insensitively and ignores surrounding spaces", () => {
    expect(sortRows(rows, { role: null, query: "  wuK ", sort: "winRate" })).toHaveLength(2);
    expect(sortRows(rows, { role: null, query: "zed", sort: "winRate" })).toEqual([]);
  });
});

test("formatters", () => {
  expect(percent(0.5234)).toBe("52.3%");
  expect(titleCase("GRANDMASTER")).toBe("Grandmaster");
});

import { describe, expect, test } from "vitest";
import { percent } from "./format";
import { nextSort, type Sort } from "./sort";
import type { SortKey } from "./tier";
import { sortRows, tierOf, tierRows, titleCase, winInterval } from "./tier";
import type { Catalog, StatsSnapshot } from "./types";

const catalog: Catalog = {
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

const TIER_FIRST: Sort<SortKey> = { key: "tier", direction: "descending" };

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
    expect(ahri).toMatchObject({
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

describe("honest win rates", () => {
  test("the interval narrows as games add up", () => {
    const [low, high] = winInterval(55, 100);
    expect(low).toBeCloseTo(0.452, 3);
    expect(high).toBeCloseTo(0.644, 3);
    const [manyLow, manyHigh] = winInterval(5500, 10_000);
    expect(manyHigh - manyLow).toBeLessThan(0.02);
    expect(winInterval(0, 0)).toEqual([0, 1]);
  });

  test("no wins or only wins pin one end exactly, so it never prints as -0.0% or 100.1%", () => {
    expect(percent(winInterval(0, 10)[0])).toBe("0.0%");
    expect(winInterval(10, 10)[1]).toBeLessThanOrEqual(1);
  });

  test("a high win rate on few games does not outrank a proven one", () => {
    const rows = tierRows(catalog, {
      ...snapshot,
      rows: [
        { champion: 103, role: "MIDDLE", games: 40, wins: 26 },
        { champion: 62, role: "TOP", games: 20_000, wins: 10_600 },
      ],
    });
    const ranked = sortRows(rows, { role: null, query: "", sort: TIER_FIRST });
    expect(ranked.map((r) => [r.champion.name, r.tier])).toEqual([
      ["Wukong", "S"],
      ["Ahri", null],
    ]);
  });

  test("tiers follow the proven win rate", () => {
    expect([0.52, 0.505, 0.49, 0.475, 0.46].map((low) => tierOf(low, low + 0.01))).toEqual(["S", "A", "B", "C", "D"]);
    expect(tierOf(0.45, 0.65), "too wide to place").toBeNull();
  });
});

describe("sortRows", () => {
  const rows = tierRows(catalog, snapshot);
  const by = (sort: Sort<SortKey>) => sortRows(rows, { role: null, query: "", sort });

  test("sorts high to low, or low to high, by the chosen column", () => {
    expect(by({ key: "winRate", direction: "descending" }).map((r) => [r.champion.name, r.role])).toEqual([
      ["Ahri", "MIDDLE"],
      ["Wukong", "JUNGLE"],
      ["Wukong", "TOP"],
    ]);
    expect(by({ key: "pickRate", direction: "descending" }).map((r) => r.games)).toEqual([300, 200, 100]);
    expect(by({ key: "pickRate", direction: "ascending" }).map((r) => r.games)).toEqual([100, 200, 300]);
    expect(by({ key: "banRate", direction: "descending" }).map((r) => r.banRate)).toEqual([0.05, 0, 0]);
  });

  test("keeps rows without a tier last, whichever way the tiers run", () => {
    const placed = tierRows(catalog, {
      ...snapshot,
      rows: [
        { champion: 103, role: "MIDDLE", games: 20_000, wins: 10_600 },
        { champion: 62, role: "TOP", games: 20_000, wins: 9_000 },
        { champion: 62, role: "JUNGLE", games: 30, wins: 10 },
      ],
    });
    const tiers = (direction: Sort["direction"]) =>
      sortRows(placed, { role: null, query: "", sort: { key: "tier", direction } }).map((r) => r.tier);
    expect(tiers("descending")).toEqual(["S", "D", null]);
    expect(tiers("ascending")).toEqual(["D", "S", null]);
  });

  test("filters by role", () => {
    expect(sortRows(rows, { role: "TOP", query: "", sort: TIER_FIRST }).map((r) => r.champion.name)).toEqual([
      "Wukong",
    ]);
  });

  test("matches names case-insensitively and ignores surrounding spaces", () => {
    expect(sortRows(rows, { role: null, query: "  wuK ", sort: TIER_FIRST })).toHaveLength(2);
    expect(sortRows(rows, { role: null, query: "zed", sort: TIER_FIRST })).toEqual([]);
  });
});

test("a new column sorts high to low first, the same column flips", () => {
  expect(nextSort(TIER_FIRST, "pickRate")).toEqual({ key: "pickRate", direction: "descending" });
  expect(nextSort({ key: "pickRate", direction: "descending" }, "pickRate")).toEqual({
    key: "pickRate",
    direction: "ascending",
  });
  expect(nextSort({ key: "pickRate", direction: "ascending" }, "pickRate")).toEqual({
    key: "pickRate",
    direction: "descending",
  });
});

test("formatters", () => {
  expect(percent(0.5234)).toBe("52.3%");
  expect(titleCase("GRANDMASTER")).toBe("Grandmaster");
});

import { describe, expect, test } from "vitest";
import { championSplit, readComp, teamSplit } from "./comp";
import type { ChampionSummary, StatsSnapshot } from "./types";

const c = (slug: string, tags: string[], magic: number): ChampionSummary => ({
  id: slug.length,
  slug,
  name: slug,
  title: "",
  tags,
  ratings: { attack: 10 - magic, magic, defense: 3 },
});

const ahri = c("Ahri", ["Mage", "Assassin"], 8);
const lux = c("Lux", ["Mage", "Support"], 9);
const brand = c("Brand", ["Mage"], 9);
const jinx = c("Jinx", ["Marksman"], 1);
const zed = c("Zed", ["Assassin"], 1);
const talon = c("Talon", ["Assassin"], 1);
const darius = c("Darius", ["Fighter", "Tank"], 1);
const orn = c("Ornn", ["Tank"], 3);

describe("readComp", () => {
  test("names a one-sided team, a missing frontline, and a dive-heavy enemy", () => {
    const read = readComp([ahri, lux, brand], [zed, talon, darius, jinx]);
    expect(read.lines).toEqual([
      "Your team so far deals mostly magic damage.",
      "No tank or fighter on your team yet.",
      "The enemy deals mostly physical damage, so armor pays off.",
      "2 assassins on the enemy team. Ward deeper and move together.",
    ]);
    expect(read.missing).toBe("physical");
  });

  test("says nothing on a balanced team or too few picks", () => {
    expect(readComp([ahri, jinx, orn], [zed])).toEqual({ lines: [], missing: null });
    expect(readComp([ahri, lux], [])).toEqual({ lines: [], missing: null });
  });
});

describe("teamSplit", () => {
  const row = (champion: number, role: "TOP" | "MIDDLE", games: number, damage?: [number, number, number]) => ({
    champion,
    role,
    games,
    wins: games / 2,
    ...(damage ? { damage } : {}),
  });
  const snapshot: StatsSnapshot = {
    patch: "16.23",
    rank: "ALL",
    total_matches: 10_000,
    bans: [],
    rows: [
      row(1, "MIDDLE", 900, [2_000, 18_000, 0]),
      row(1, "TOP", 100, [12_000, 6_000, 2_000]),
      row(2, "TOP", 500, [24_000, 1_000, 5_000]),
      row(3, "MIDDLE", 500, [4_000, 6_000, 0]),
      row(4, "TOP", 500),
    ],
  };
  const pick = (champion: number, role: "TOP" | "MIDDLE" | null = null) => ({ champion, role });

  test("adds up what each champion deals, so the one that deals more counts for more", () => {
    // 2,000 + 24,000 + 4,000 physical of 60,000 dealt: the champion without damage on record adds nothing.
    expect(teamSplit([pick(1), pick(2), pick(3), pick(4)], snapshot)).toEqual({
      physical: 0.5,
      magic: 25_000 / 60_000,
      pure: 5_000 / 60_000,
    });
  });

  test("reads a champion in the lane the draft names, else where it is played most", () => {
    expect(championSplit(pick(1), snapshot)).toEqual({ physical: 0.1, magic: 0.9, pure: 0 });
    expect(championSplit(pick(1, "TOP"), snapshot)).toEqual({ physical: 0.6, magic: 0.3, pure: 0.1 });
    expect(championSplit(pick(4), snapshot)).toBeNull();
  });

  test("says nothing until three champions have damage on record", () => {
    expect(teamSplit([pick(1), pick(2), pick(4)], snapshot)).toBeNull();
    expect(teamSplit([], snapshot)).toBeNull();
  });

  test("tells a lopsided team by its share of damage, in place of each champion's type", () => {
    const read = readComp([ahri, lux, brand], [zed, talon, darius], {
      mine: { physical: 0.22, magic: 0.71, pure: 0.07 },
      theirs: { physical: 0.5, magic: 0.45, pure: 0.05 },
    });
    expect(read.lines).toEqual([
      "Your team so far deals 71% magic damage.",
      "No tank or fighter on your team yet.",
      "2 assassins on the enemy team. Ward deeper and move together.",
    ]);
    expect(read.missing).toBe("physical");
  });
});

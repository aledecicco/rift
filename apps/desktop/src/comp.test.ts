import { describe, expect, test } from "vitest";
import { readComp } from "./comp";
import type { ChampionSummary } from "./types";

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
      "Your team so far deals mostly magic damage. A physical pick keeps the enemy from building against one type.",
      "No tank or fighter on your team yet. Someone will need to stand in front.",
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

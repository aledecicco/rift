import { describe, expect, test } from "vitest";
import { patchEffect, told } from "./patcheffect";
import { game } from "./testing/games";
import type { ChampionNotes } from "./types";

const ahri: ChampionNotes = { id: 103, slug: "Ahri", name: "Ahri", new: false, changes: [] };

describe("patchEffect", () => {
  test("compares the player's games on a changed champion either side of the patch", () => {
    const games = [
      game({ patch: "16.22", won: true }),
      game({ patch: "16.22", won: false, cs: [1, 2] }),
      game({ patch: "16.23", won: true }),
      game({ patch: "16.23", won: null }),
      game({ patch: "16.21", won: false }),
    ];
    const [effect] = patchEffect(games, "16.22", "16.23", [ahri]);
    expect(effect?.before).toEqual({ games: 2, wins: 1, csAtTen: 70 });
    expect(effect?.after).toEqual({ games: 1, wins: 1, csAtTen: 70 });
    expect(effect && told(effect)).toBe(false);
  });

  test("needs games on both sides", () => {
    expect(patchEffect([game({ patch: "16.23" })], "16.22", "16.23", [ahri])).toEqual([]);
  });
});

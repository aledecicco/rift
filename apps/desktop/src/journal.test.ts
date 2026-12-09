import { describe, expect, test } from "vitest";
import { against } from "./journal";
import { game } from "./testing/games";

describe("against", () => {
  test("counts results and keeps the newest notes against one opponent", () => {
    const games = [
      game({ ended_at: 1, won: true, note: "oldest" }),
      game({ ended_at: 2, won: false, note: null }),
      game({ ended_at: 3, won: false, note: "middle" }),
      game({ ended_at: 4, won: null, note: "newer", champion: "Syndra" }),
      game({ ended_at: 5, won: true, note: "newest" }),
      game({ ended_at: 6, won: true, note: "another lane", opponent: "Zed" }),
    ];
    expect(against(games, "MonkeyKing")).toEqual({
      wins: 2,
      losses: 2,
      notes: [
        { champion: "Ahri", note: "newest", ended_at: 5 },
        { champion: "Syndra", note: "newer", ended_at: 4 },
        { champion: "Ahri", note: "middle", ended_at: 3 },
      ],
    });
    expect(against(games, "Lux")).toEqual({ wins: 0, losses: 0, notes: [] });
  });
});

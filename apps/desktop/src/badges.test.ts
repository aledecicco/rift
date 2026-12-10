import { describe, expect, test } from "vitest";
import { badgesByGame, tally } from "./badges";
import { own } from "./testing/timelines";
import type { Badge } from "./types";

const badge = (id: string): Badge => ({ id, title: id.toUpperCase(), description: `did ${id}` });
const game = (ended_at: number, ids: string[] | null) =>
  own(ended_at, { badges: ids === null ? null : ids.map(badge) });

describe("badges", () => {
  test("counts each badge and its runs of games in a row", () => {
    const games = [
      game(1, ["penta", "dance"]),
      game(2, ["penta"]),
      game(3, []),
      game(4, ["penta", "dance"]),
      game(5, null),
      game(6, ["dance"]),
    ];
    const found = tally(games).map((t) => [t.badge.id, t.games, t.streak, t.best]);
    expect(found).toEqual([
      ["penta", 3, 0, 2],
      ["dance", 3, 1, 1],
    ]);
    expect(
      badgesByGame(games)
        .get(4)
        ?.map((b) => b.id),
    ).toEqual(["penta", "dance"]);
    expect(badgesByGame(games).get(5)).toEqual([]);
    expect(tally([])).toEqual([]);
  });

  test("ranks a longer best run first among equal counts, and keeps a run going to the latest game", () => {
    const games = [game(1, ["a"]), game(2, ["b"]), game(3, ["b"]), game(4, ["a"])];
    expect(tally(games).map((t) => [t.badge.id, t.streak, t.best])).toEqual([
      ["b", 0, 2],
      ["a", 1, 1],
    ]);
  });
});

import { describe, expect, test } from "vitest";
import { badgesByGame, FEWEST_GAMES, rarities, tally } from "./badges";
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

describe("rarities", () => {
  const ranked = (games: number, of = 10_000) => {
    const found = rarities([{ badge: badge("x"), games, of }]).get("x");
    return found && [found.tier, found.text];
  };

  test("names a tier from the number shown, in plain words", () => {
    expect(ranked(6_000)).toEqual(["common", "60% of games"]);
    expect(ranked(3_500)).toEqual(["common", "1 in 3 games"]);
    expect(ranked(1_000)).toEqual(["common", "1 in 10 games"]);
    expect(ranked(960)).toEqual(["common", "1 in 10 games"]);
    expect(ranked(900)).toEqual(["rare", "1 in 11 games"]);
    expect(ranked(200)).toEqual(["rare", "1 in 50 games"]);
    expect(ranked(196)).toEqual(["epic", "1 in 51 games"]);
    expect(ranked(20)).toEqual(["epic", "1 in 500 games"]);
    expect(ranked(19)).toEqual(["legendary", "1 in 530 games"]);
    expect(ranked(7, 100_000)).toEqual(["legendary", "1 in 14,000 games"]);
    expect(ranked(0)).toEqual(["legendary", "None in 10,000 games"]);
  });

  test("shows no rarity from too few games, and keeps the share to order by", () => {
    expect(ranked(1, FEWEST_GAMES - 1)).toBeUndefined();
    expect(ranked(1, FEWEST_GAMES)).toEqual(["legendary", "1 in 1,000 games"]);
    expect(rarities([{ badge: badge("x"), games: 25, of: 1_000 }]).get("x")?.share).toBe(0.025);
  });
});

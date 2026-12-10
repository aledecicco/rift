import { describe, expect, test } from "vitest";
import { death, game } from "./testing/games";
import { wrapped } from "./wrapped";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 12);
const on = (month: number, day: number) => Date.UTC(2026, month, day, 12);

describe("wrapped", () => {
  test("looks back on the year's games", () => {
    const games = [
      // Twelve Ahri games in March, eight won in a row, against Zed three times, lost each time.
      ...Array.from({ length: 12 }, (_, i) =>
        game({
          ended_at: on(2, 1 + i),
          champion: "Ahri",
          won: i < 8,
          seconds: 1800,
          opponent: i >= 9 ? "Zed" : "Syndra",
          deaths:
            i >= 9 ? [death({ killer: "Zed" }), death({ killer: "Zed" })] : i < 3 ? [death({ killer: "Lux" })] : [],
        }),
      ),
      // Six Wukong games in June, five won, one with a full clear.
      ...Array.from({ length: 6 }, (_, i) =>
        game({
          ended_at: on(5, 1 + i),
          champion: "MonkeyKing",
          won: i !== 2,
          seconds: 1200,
          first_clear: i === 4 ? [90, 110, 130, 150, 170, 190.5] : i === 5 ? [90, 110, 130, 150, 170, 201] : [],
        }),
      ),
      game({ ended_at: on(7, 1), champion: "Lux", won: false, seconds: 1800, opponent: null, deaths: [] }),
      game({ ended_at: on(7, 2), champion: "Lux", won: false, seconds: 1800, opponent: null, deaths: [] }),
      // Last year's games do not count.
      game({ ended_at: Date.UTC(2025, 5, 1), champion: "Teemo" }),
    ];
    expect(wrapped(games, NOW)).toEqual({
      year: 2026,
      games: 20,
      hours: (12 * 1800 + 6 * 1200 + 2 * 1800) / 3600,
      wins: 13,
      mostPlayed: { champion: "Ahri", games: 12, wins: 8 },
      best: { champion: "MonkeyKing", games: 6, wins: 5 },
      longestStreak: 8,
      busiestMonth: { month: 2, games: 12 },
      nemesis: { champion: "Zed", games: 3, wins: 0 },
      killer: { champion: "Zed", deaths: 6 },
      fastestClear: { champion: "MonkeyKing", seconds: 190.5 },
    });
  });

  test("waits for twenty games, and names only what stands out", () => {
    const even = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        game({
          ended_at: NOW - i * DAY,
          won: i % 2 === 0,
          opponent: "Zed",
          deaths: [death({ killer: null })],
          first_clear: [],
        }),
      );
    expect(wrapped(even(19), NOW)).toBeNull();
    expect(wrapped(even(20), NOW)).toMatchObject({ best: null, nemesis: null, killer: null, fastestClear: null });
  });
});

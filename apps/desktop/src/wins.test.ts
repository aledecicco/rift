import { describe, expect, test } from "vitest";
import { events, minute, timeline } from "./testing/timelines";
import { METRICS, whatWins } from "./wins";

describe("whatWins", () => {
  test("finds the early metric that goes with wins, against the player's own median", () => {
    // Wins farm 80 at 10, losses 60, and experience follows farm; wards and deaths say nothing.
    const games = Array.from({ length: 40 }, (_, i) => {
      const win = i % 2 === 0;
      const me = Array.from({ length: 30 }, (_, m) => minute(m === 9 ? (win ? 80 : 60) : (m + 1) * 7));
      return timeline({ win, me, events: [...events("ward", 3), ...events("death", 8)] });
    });
    const found = whatWins(games);
    expect(found.map((f) => f.metric.id)).toEqual(["cs_10", "cs_diff_10", "xp_diff_10"]);
    const [cs] = found;
    expect(cs).toMatchObject({
      median: 70,
      above: { games: 20, wins: 20 },
      below: { games: 20, wins: 0 },
      gap: 1,
      clear: true,
    });
  });

  test("says nothing on too few games, or where the game cannot tell", () => {
    expect(whatWins(Array.from({ length: 29 }, () => timeline()))).toEqual([]);
    const short = timeline({ duration: 600, opponent: [] });
    expect(METRICS.map((m) => m.read(short))).toEqual([70, null, null, null, null, null, null]);
  });

  test("splits an odd count at its middle value, and skips a metric all on one side or without a gap", () => {
    const odd = Array.from({ length: 31 }, (_, i) =>
      timeline({ win: i > 15, me: Array.from({ length: 30 }, (_, m) => minute(m === 9 ? i : 7)) }),
    );
    expect(whatWins(odd).find((f) => f.metric.id === "cs_10")).toMatchObject({ median: 15, below: { games: 16 } });
    const flat = Array.from({ length: 30 }, (_, i) => timeline({ win: i % 2 === 0 }));
    expect(whatWins(flat)).toEqual([]);
  });
});

import { describe, expect, test } from "vitest";
import { oneThing } from "./onething";
import { death, game } from "./testing/games";
import type { Benchmark } from "./types";

const spread = (mid: number) => ({ low: mid * 0.88, mid, high: mid * 1.12 });
/** Players on Ahri usually take 7 CS a minute. */
const benchmark: Benchmark = {
  champion: 103,
  role: "MIDDLE",
  patch: "16.23",
  rank: "ALL",
  games: 4000,
  cs: Array.from({ length: 30 }, (_, i) => spread((i + 1) * 7)),
  gold: [],
  core_item_times: [],
};
const farming = (perMinute: (minute: number) => number) => Array.from({ length: 30 }, (_, i) => perMinute(i + 1));

describe("oneThing", () => {
  test("names a slow lane and offers the usual CS at ten as the goal", () => {
    const slow = game({ cs: farming((m) => m * 5) });
    expect(oneThing(slow, benchmark, "Ahri")).toEqual({
      text: "You had 50 CS at 10:00. Players on Ahri usually have 62–78.",
      goal: { kind: "cs_at_ten", target: 70 },
    });
  });

  test("names a mid game that stopped farming", () => {
    const stalled = game({ cs: farming((m) => (m <= 10 ? m * 7 : 70 + (m - 10) * 3)) });
    expect(oneThing(stalled, benchmark, "Ahri")).toEqual({
      text: "From 10 to 20 minutes you took 30 CS. Players on Ahri usually take 70.",
      goal: { kind: "cs_per_minute", target: 7 },
    });
  });

  test("early deaths outweigh a small farming gap, and many deaths need no benchmark", () => {
    const early = game({
      cs: farming((m) => m * 6.5),
      deaths: [death({ at: 190 }), death({ at: 405 }), death({ at: 560 })],
    });
    expect(oneThing(early, benchmark, "Ahri")).toEqual({
      text: "You died 3 times before 10:00, at 3:10, 6:45, 9:20.",
      goal: { kind: "deaths_before_ten", max: 1 },
    });
    const reckless = game({ deaths: Array.from({ length: 9 }, (_, i) => death({ at: 700 + i * 100 })) });
    expect(oneThing(reckless, null, "Ahri")?.goal).toEqual({ kind: "deaths", max: 6 });
  });

  test("supports are not judged on farm, and a clean game has nothing to fix", () => {
    expect(oneThing(game({ role: "UTILITY", cs: farming((m) => m) }), benchmark, "Lux")).toBeNull();
    expect(oneThing(game(), benchmark, "Ahri")).toBeNull();
  });
});

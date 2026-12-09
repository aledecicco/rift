import { describe, expect, test } from "vitest";
import { game } from "./testing/games";
import { current, records, warnings } from "./tilt";
import type { GameRecord } from "./types";

const HALF_HOUR = 30 * 60_000;

/** Back-to-back half-hour games starting at a local time, returned newest first. */
function session(day: number, hour: number, results: (boolean | null)[]): GameRecord[] {
  const start = new Date(2026, 0, day, hour).getTime();
  return results.map((won, i) => game({ ended_at: start + (i + 1) * HALF_HOUR, seconds: 1800, won })).reverse();
}

const tally = (games: GameRecord[], situation: string) => records(games).find((r) => r.situation === situation);

describe("records", () => {
  test("knows the situation each game started in", () => {
    const games = [...session(2, 1, [true]), ...session(1, 18, [true, false, false, false])];
    expect(tally(games, "losing_streak")).toMatchObject({ games: 1, wins: 0, otherGames: 4, otherWins: 2 });
    expect(tally(games, "long_session")).toMatchObject({ games: 1, wins: 0 });
    expect(tally(games, "late_night")).toMatchObject({ games: 1, wins: 1, otherGames: 4, otherWins: 1 });
  });

  test("a break ends the streak and the session, and unknown results neither count nor break a streak", () => {
    const games = [...session(1, 21, [false]), ...session(1, 18, [false, null, false])];
    expect(tally(games, "losing_streak")).toMatchObject({ games: 0 });
    expect(tally(games, "long_session")).toMatchObject({ games: 0, otherGames: 3 });
  });
});

describe("current", () => {
  const lastNight = session(1, 18, [true, false, false]);
  const end = lastNight[0]?.ended_at ?? 0;

  test("reads the streak and the session length from the games just played", () => {
    expect([...current(lastNight, end + 10 * 60_000)].sort()).toEqual(["long_session", "losing_streak"]);
  });

  test("a break clears both, and the hour alone can be late", () => {
    expect(current(lastNight, end + 2 * 60 * 60_000).size).toBe(0);
    expect([...current(lastNight, new Date(2026, 0, 2, 1).getTime())]).toEqual(["late_night"]);
  });
});

describe("warnings", () => {
  test("speak only for situations the player is in and does worse in, on enough games", () => {
    const history = Array.from({ length: 10 }, (_, d) => session(10 - d, 18, [true, false, false, false])).flat();
    const now = (history[0]?.ended_at ?? 0) + 60 * 60_000;
    const tonight = [...session(20, 18, [true, false, false]), ...history];
    const end = tonight[0]?.ended_at ?? 0;

    expect(warnings(tonight, end + 5 * 60_000).map((w) => w.situation)).toEqual(["losing_streak", "long_session"]);
    expect(warnings(history, now)).toEqual([]);
    expect(warnings(tonight.slice(0, 20), end + 5 * 60_000), "too few games to say").toEqual([]);
  });
});

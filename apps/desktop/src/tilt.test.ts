import { describe, expect, test } from "vitest";
import { game } from "./testing/games";
import { byDayPart, current, line, patterns, records, sessionForm, warnings } from "./tilt";
import type { GameRecord } from "./types";
import { whole } from "./verdict";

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
    expect([...current(lastNight, end + 2 * 60 * 60_000)]).toEqual(["cold_start"]);
    expect([...current(lastNight, new Date(2026, 0, 2, 1).getTime())].sort()).toEqual(["cold_start", "late_night"]);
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

describe("cold starts", () => {
  test("the first game of each session is its own situation, for the warm-up effect", () => {
    const games = [...session(2, 18, [false, true]), ...session(1, 18, [false, true, true])];
    expect(tally(games, "cold_start")).toMatchObject({ games: 2, wins: 0, otherGames: 3, otherWins: 3 });
  });
});

describe("sessionForm", () => {
  const history = Array.from({ length: 10 }, (_, d) => session(10 - d, 18, [true, false, false, false])).flat();

  test("is fresh before a session, steady inside one, and tired where the player's record is worse", () => {
    const end = history[0]?.ended_at ?? 0;
    expect(sessionForm(history, end + 3 * 60 * 60_000)).toMatchObject({ form: "fresh", played: 0, warnings: [] });

    const tonight = [...session(20, 18, [true]), ...history];
    const afterOne = (tonight[0]?.ended_at ?? 0) + 60_000;
    expect(sessionForm(tonight, afterOne)).toMatchObject({ form: "steady", played: 1, losses: 0 });

    const rough = [...session(20, 18, [true, false, false]), ...history];
    const form = sessionForm(rough, (rough[0]?.ended_at ?? 0) + 60_000);
    expect(form).toMatchObject({ form: "tired", played: 3, losses: 2 });
    expect(form.warnings.map(line)).toEqual([
      "After 2 or more losses in a row you win 0.0%, against 33.3% otherwise.",
      "From game 4 of a session you win 0.0%, against 33.3% otherwise.",
    ]);
  });
});

describe("byDayPart", () => {
  test("splits games by when they started, local time", () => {
    const games = [...session(3, 1, [true]), ...session(2, 9, [false, true]), ...session(1, 20, [true, null])];
    expect(byDayPart(games)).toEqual([
      { part: "morning", games: 2, wins: 1, otherGames: 2, otherWins: 2 },
      { part: "afternoon", games: 0, wins: 0, otherGames: 4, otherWins: 3 },
      { part: "evening", games: 1, wins: 1, otherGames: 3, otherWins: 2 },
      { part: "night", games: 1, wins: 1, otherGames: 3, otherWins: 2 },
    ]);
  });
});

describe("patterns", () => {
  test("calls each slice with enough games against the rest, the widest gap first", () => {
    // Twenty sessions of a win then three losses: ten in the evening, ten in the morning.
    const games = Array.from({ length: 20 }, (_, i) => session(20 - i, i < 10 ? 9 : 18, [true, false, false, false]));
    expect(
      patterns(games.flat()).map((p) => [
        p.label,
        whole(p.rate),
        p.verdict,
        `${whole(p.other)} ${p.against}`,
        p.meaning,
      ]),
    ).toEqual([
      ["First game of a session", "100%", "better", "0% otherwise", "You start sessions strong."],
      ["After 2 losses in a row", "0%", "worse", "33% otherwise", "Losses tend to bring more losses."],
      ["Game 4 and later", "0%", "worse", "33% otherwise", "Long sessions cost you games."],
      ["Mornings (5–12)", "25%", "same", "25% other times", "Your mornings go like the rest."],
      ["Evenings (18–24)", "25%", "same", "25% other times", "Your evenings go like the rest."],
    ]);
    expect(patterns(games.slice(0, 2).flat()), "too few games to say").toEqual([]);
  });

  test("calls a time of day better or worse than the rest", () => {
    // Mornings win twice then lose twice; evenings win once then lose three times.
    const games = Array.from({ length: 20 }, (_, i) =>
      session(20 - i, i < 10 ? 9 : 18, i < 10 ? [true, true, false, false] : [true, false, false, false]),
    );
    expect(
      patterns(games.flat()).map((p) => [
        p.label,
        whole(p.rate),
        p.verdict,
        `${whole(p.other)} ${p.against}`,
        p.meaning,
      ]),
    ).toEqual([
      ["First game of a session", "100%", "better", "17% otherwise", "You start sessions strong."],
      ["Game 4 and later", "0%", "worse", "50% otherwise", "Long sessions cost you games."],
      ["After 2 losses in a row", "0%", "worse", "43% otherwise", "Losses tend to bring more losses."],
      ["Mornings (5–12)", "50%", "better", "25% other times", "Your mornings go better than the rest."],
      ["Evenings (18–24)", "25%", "worse", "50% other times", "Your evenings go worse than the rest."],
    ]);
  });
});

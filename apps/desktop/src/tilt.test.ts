import { describe, expect, test } from "vitest";
import { wholePercent } from "./format";
import { game } from "./testing/games";
import { byDayPart, current, patterns, records, sessionForm, warnings } from "./tilt";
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

/** Ten evenings with the same results, newest first. */
const evenings = (results: boolean[]) => Array.from({ length: 10 }, (_, d) => session(10 - d, 18, results)).flat();
const soonAfter = (games: GameRecord[]) => (games[0]?.ended_at ?? 0) + 60_000;

describe("limits", () => {
  const label = (games: GameRecord[], situation: string) => tally(games, situation)?.label;

  test("a streak and a long session start where the player's own win rate drops the furthest", () => {
    const tiltsAtOnce = evenings([true, false, false, false]);
    expect(label(tiltsAtOnce, "losing_streak")).toBe("After a loss");
    expect(label(tiltsAtOnce, "long_session")).toBe("Game 3 and later");

    const fadesLate = evenings([true, true, true, true, true, false]);
    expect(label(fadesLate, "long_session")).toBe("Game 6 and later");
  });

  test("stand at two losses and game four until the games say", () => {
    const even = evenings([true, false, true, false]);
    expect(label(even, "losing_streak")).toBe("After 2 losses in a row");
    expect(label(even, "long_session")).toBe("Game 4 and later");
  });
});

describe("sessionForm", () => {
  test("is fresh before a session and steady inside one", () => {
    const history = Array.from({ length: 10 }, (_, d) =>
      session(10 - d, 18, d % 2 ? [true, false] : [false, true]),
    ).flat();
    expect(sessionForm(history, soonAfter(history) + 3 * 60 * 60_000)).toEqual({
      form: "fresh",
      played: 0,
      losses: 0,
      lines: [],
    });
    const tonight = [...session(20, 18, [true]), ...history];
    expect(sessionForm(tonight, soonAfter(tonight))).toEqual({ form: "steady", played: 1, losses: 0, lines: [] });
  });

  test("says so when the player's first games go better", () => {
    const history = evenings([true, false, false, false]);
    expect(sessionForm(history, soonAfter(history) + 3 * 60 * 60_000)).toMatchObject({
      form: "fresh",
      lines: ["You win more in your first game: 100% against 0%."],
    });
  });

  test("is cold before the first game and warm after it when the player's first games go worse", () => {
    const history = evenings([false, true, true]);
    expect(sessionForm(history, soonAfter(history) + 3 * 60 * 60_000)).toMatchObject({
      form: "cold",
      lines: ["You win less in your first game: 0% against 100%."],
    });
    const tonight = [...session(20, 18, [false]), ...history];
    expect(sessionForm(tonight, soonAfter(tonight))).toMatchObject({
      form: "warm",
      played: 1,
      lines: ["You win more after your first game: 100% against 0%."],
    });
  });

  test("stays cold through as many opening games as go worse for the player, then warms up", () => {
    const history = evenings([false, false, true, true]);
    expect(tally(history, "cold_start")?.label).toBe("First 2 games of a session");
    const one = [...session(20, 18, [true]), ...history];
    expect(sessionForm(one, soonAfter(one))).toMatchObject({
      form: "cold",
      played: 1,
      lines: ["You win less in your first 2 games: 5% against 100%."],
    });
    const two = [...session(20, 18, [true, true]), ...history];
    expect(sessionForm(two, soonAfter(two))).toMatchObject({
      form: "warm",
      lines: ["You win more after your first 2 games: 100% against 9%."],
    });
  });

  test("is tilted on a losing streak that costs the player, with every reason that holds", () => {
    const rough = [...session(20, 18, [true, false, false]), ...evenings([true, false, false, false])];
    expect(sessionForm(rough, soonAfter(rough))).toEqual({
      form: "tilted",
      played: 3,
      losses: 2,
      lines: ["You win less after a loss: 0% against 50%.", "You win less from game 3 on: 0% against 50%."],
    });
  });

  test("is tired from the game where a long session costs the player", () => {
    const history = evenings([true, true, true, true, false, false]);
    const three = [...session(20, 18, [true, true, true]), ...history];
    expect(sessionForm(three, soonAfter(three))).toMatchObject({ form: "steady", lines: [] });
    const four = [...session(20, 18, [true, true, true, true]), ...history];
    expect(sessionForm(four, soonAfter(four))).toMatchObject({
      form: "tired",
      lines: ["You win less from game 5 on: 0% against 100%."],
    });
  });

  test("is tired late at night when those games go worse", () => {
    const late = Array.from({ length: 10 }, (_, d) => session(10 - d, 1, [false])).flat();
    const history = [...late, ...evenings([true])];
    expect(sessionForm(history, new Date(2026, 0, 21, 1).getTime())).toMatchObject({
      form: "tired",
      lines: ["You win less between midnight and 5 a.m.: 0% against 100%."],
    });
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
        wholePercent(p.rate),
        p.verdict,
        `${wholePercent(p.other)} ${p.against}`,
      ]),
    ).toEqual([
      ["First game of a session", "100%", "better", "0% otherwise"],
      ["After a loss", "0%", "worse", "50% otherwise"],
      ["Game 3 and later", "0%", "worse", "50% otherwise"],
      ["Mornings (5–12)", "25%", "same", "25% other times"],
      ["Evenings (18–24)", "25%", "same", "25% other times"],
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
        wholePercent(p.rate),
        p.verdict,
        `${wholePercent(p.other)} ${p.against}`,
      ]),
    ).toEqual([
      ["First game of a session", "100%", "better", "17% otherwise"],
      ["Game 3 and later", "0%", "worse", "75% otherwise"],
      ["After a loss", "0%", "worse", "60% otherwise"],
      ["Mornings (5–12)", "50%", "better", "25% other times"],
      ["Evenings (18–24)", "25%", "worse", "50% other times"],
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { forecast, headline, phaseAt, phaseLabel } from "./forecast";
import type { LengthStats, Role, StatsSnapshot } from "./types";

/** A champion with 1,000 games at each length, winning these shares of them. */
const lengths = (champion: number, role: Role, rates: number[]): LengthStats => ({
  champion,
  role,
  games: rates.map(() => 1_000),
  wins: rates.map((r) => Math.round(r * 1_000)),
});

const snapshot = (all: LengthStats[]): StatsSnapshot => ({
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [],
  rows: all.map((l) => ({ champion: l.champion, role: l.role, games: 5_000, wins: l.wins.reduce((a, b) => a + b, 0) })),
  lengths: all,
});

const EARLY = [0.56, 0.54, 0.5, 0.47, 0.45];
const LATE = [0.44, 0.47, 0.5, 0.53, 0.56];
const FLAT = [0.5, 0.5, 0.5, 0.5, 0.5];
const picks = (ids: number[], role: Role | null = "MIDDLE") => ids.map((champion) => ({ champion, role }));

describe("forecast", () => {
  it("averages each team's win rates at each game length and finds the minute the game turns", () => {
    const s = snapshot(
      [1, 2, 3].map((c) => lengths(c, "MIDDLE", EARLY)).concat([4, 5, 6].map((c) => lengths(c, "MIDDLE", LATE))),
    );
    const f = forecast(picks([1, 2, 3]), picks([4, 5, 6]), s);
    expect(f?.phases.map((p) => p.lean)).toEqual(["yours", "yours", null, "theirs", "theirs"]);
    expect(f?.phases[0]).toMatchObject({ from: 0, to: 20, yours: 0.56, theirs: 0.44 });
    expect(f?.turns).toEqual([{ minute: 30, to: "theirs" }]);
    expect(f && headline(f)).toBe("Your five win more of the games that end before 30:00. Past it, their five do.");
  });

  it("names the champion on each team whose win rate moves most with the game's length", () => {
    const s = snapshot([
      lengths(1, "MIDDLE", FLAT),
      lengths(2, "MIDDLE", FLAT),
      lengths(3, "MIDDLE", EARLY),
      lengths(4, "MIDDLE", FLAT),
      lengths(5, "MIDDLE", [0.5, 0.5, 0.5, 0.51, 0.52]),
      lengths(6, "MIDDLE", LATE),
    ]);
    const f = forecast(picks([1, 2, 3]), picks([4, 5, 6]), s);
    expect(f?.swings).toEqual([
      { champion: 6, side: "theirs", best: { phase: 4, rate: 0.56 }, worst: { phase: 0, rate: 0.44 } },
      { champion: 3, side: "yours", best: { phase: 0, rate: 0.56 }, worst: { phase: 4, rate: 0.45 } },
    ]);
  });

  it("says nothing until both teams have three champions with games behind them", () => {
    const s = snapshot([1, 2, 3, 4, 5].map((c) => lengths(c, "MIDDLE", FLAT)));
    expect(forecast(picks([1, 2, 3]), picks([4, 5]), s)).toBeNull();
    expect(forecast(picks([1, 2, 3]), picks([4, 5, 99]), s)).toBeNull();
    expect(forecast(picks([1, 2, 3]), picks([4, 5, 1]), { ...s, lengths: undefined })).toBeNull();
  });

  it("reads a pick without a role in the champion's most played one, and a thin length at the champion's overall rate", () => {
    const thin = {
      ...lengths(3, "TOP", EARLY),
      games: [50, 1_000, 1_000, 1_000, 1_000],
      wins: [50, 500, 500, 500, 500],
    };
    const s = snapshot([
      lengths(1, "TOP", FLAT),
      lengths(2, "TOP", FLAT),
      thin,
      ...[4, 5, 6].map((c) => lengths(c, "TOP", FLAT)),
    ]);
    const f = forecast(picks([1, 2, 3], null), picks([4, 5, 6], null), s);
    // 2,050 wins of 4,050 games, not the 50 of 50 the shortest games show.
    expect(f?.phases[0]?.yours).toBeCloseTo((0.5 + 0.5 + 2_050 / 4_050) / 3);
  });

  it("says who wins more when the game never turns, and when neither does", () => {
    const ahead = snapshot(
      [1, 2, 3]
        .map((c) => lengths(c, "MIDDLE", [0.52, 0.53, 0.55, 0.53, 0.52]))
        .concat([4, 5, 6].map((c) => lengths(c, "MIDDLE", FLAT))),
    );
    const f = forecast(picks([1, 2, 3]), picks([4, 5, 6]), ahead);
    expect(f && headline(f)).toBe("Your five win more at every game length, most in games of 25:00 to 30:00.");
    const even = snapshot([1, 2, 3, 4, 5, 6].map((c) => lengths(c, "MIDDLE", FLAT)));
    const g = forecast(picks([1, 2, 3]), picks([4, 5, 6]), even);
    expect(g && headline(g)).toBe("Neither five wins more at any game length.");
  });

  it("places a moment of the game in its length", () => {
    expect([0, 1_199, 1_200, 1_799, 2_100, 3_000].map(phaseAt)).toEqual([0, 0, 1, 2, 4, 4]);
    expect(
      [
        { from: 0, to: 20 },
        { from: 25, to: 30 },
        { from: 35, to: null },
      ].map(phaseLabel),
    ).toEqual(["Before 20:00", "25:00 to 30:00", "35:00 on"]);
  });
});

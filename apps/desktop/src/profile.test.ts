import { describe, expect, test } from "vitest";
import { clock } from "./format";
import { ago, kda, queueLabel, rankLabel, rankStep, winRate } from "./profile";

describe("profile labels", () => {
  test("ranks show divisions below Master only", () => {
    const entry = { queue: "RANKED_SOLO_5x5", wins: 1, losses: 1 } as const;
    expect(rankLabel({ ...entry, tier: "GOLD", division: 2, league_points: 54 })).toBe("Gold II · 54 LP");
    expect(rankLabel({ ...entry, tier: "IRON", division: 4, league_points: 0 })).toBe("Iron IV · 0 LP");
    expect(rankLabel({ ...entry, tier: "GRANDMASTER", division: 1, league_points: 612 })).toBe("Grandmaster · 612 LP");
  });

  test("a rank names the next step up and the LP left to it, up to Master", () => {
    expect(rankStep({ tier: "GOLD", division: 2, league_points: 54 })).toEqual({
      tier: "Gold II",
      lp: 54,
      next: { label: "Gold I", left: 46, share: 0.54 },
    });
    expect(rankStep({ tier: "IRON", division: 4, league_points: 0 }).next).toEqual({
      label: "Iron III",
      left: 100,
      share: 0,
    });
    expect(rankStep({ tier: "GOLD", division: 1, league_points: 20 }).next?.label, "the next tier").toBe("Platinum IV");
    expect(rankStep({ tier: "DIAMOND", division: 1, league_points: 100 }).next, "Master has no division").toEqual({
      label: "Master",
      left: 0,
      share: 1,
    });
    expect(rankStep({ tier: "MASTER", division: 1, league_points: 240 })).toEqual({
      tier: "Master",
      lp: 240,
      next: null,
    });
    expect(rankStep({ tier: "CHALLENGER", division: 1, league_points: 1312 }).next).toBeNull();
  });

  test("queues, KDA, durations and win rates", () => {
    expect([queueLabel(420), queueLabel(450), queueLabel(0)]).toEqual(["Ranked Solo/Duo", "ARAM", "Other"]);
    expect(kda({ kills: 5, deaths: 2, assists: 9 })).toBe("7.0");
    expect(kda({ kills: 3, deaths: 0, assists: 1 })).toBe("Perfect");
    expect([clock(1694), clock(900)]).toEqual(["28:14", "15:00"]);
    expect([winRate(3, 1), winRate(0, 0)]).toEqual([0.75, 0]);
  });

  test("times read relative to now", () => {
    const now = 1_796_400_000_000;
    expect(ago(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(ago(now - 3 * 3_600_000 - 1, now)).toBe("3 h ago");
    expect(ago(now - 50 * 3_600_000, now)).toBe("2 d ago");
    expect(ago(now + 60_000, now)).toBe("0 min ago");
  });
});

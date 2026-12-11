import { describe, expect, it } from "vitest";
import { aloneText, bestPicks, groupTitle, recordText, streakText, wonShare } from "./groups";
import type { Group } from "./types";

const member = (name: string, me = false): Group["members"][number] => ({ name, me, role: null, champions: [] });
const group = (name: string | null, others: string[]): Group => ({
  key: "k",
  name,
  members: [member("Me", true), ...others.map((o) => member(o))],
  record: { games: 14, wins: 9 },
  lineups: [],
  last_played: 0,
  streak: 3,
});

describe("groups", () => {
  it("calls a group by its name, or else by who is in it", () => {
    expect(groupTitle(group("Thursdays", ["Mako"]))).toBe("Thursdays");
    expect(groupTitle(group(null, ["Mako"]))).toBe("With Mako");
    expect(groupTitle(group(null, ["Mako", "Juniper", "Pidge"]))).toBe("With Mako, Juniper and Pidge");
  });

  it("tells a record in games, wins, losses and a share", () => {
    expect(recordText({ games: 14, wins: 9 })).toBe("14 games together: 9 won, 5 lost (64%)");
    expect(recordText({ games: 1, wins: 0 })).toBe("1 game together: 0 won, 1 lost (0%)");
    expect(wonShare({ games: 0, wins: 0 })).toBeNull();
  });

  it("tells a run from two games up", () => {
    expect(streakText(3)).toBe("3 wins in a row");
    expect(streakText(-2)).toBe("2 losses in a row");
    expect(streakText(1)).toBeNull();
  });

  it("tells the games played alone, when there are any", () => {
    expect(aloneText({ games: 31, wins: 15 })).toBe("On your own: 31 games, 48% won.");
    expect(aloneText({ games: 0, wins: 0 })).toBeNull();
  });

  it("picks each member's best champion from three games on it", () => {
    const g: Group = {
      ...group(null, []),
      members: [
        {
          ...member("Me", true),
          champions: [
            { champion: 1, games: 10, wins: 5 },
            { champion: 2, games: 4, wins: 3 },
            { champion: 3, games: 2, wins: 2 },
          ],
        },
        { ...member("Mako"), champions: [{ champion: 4, games: 2, wins: 2 }] },
      ],
    };
    expect(bestPicks(g)).toEqual([{ champion: 2, games: 4, wins: 3 }, null]);
  });
});

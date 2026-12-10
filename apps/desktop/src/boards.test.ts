import { describe, expect, test } from "vitest";
import { boardValue, SUBMITTED_TEXT } from "./boards";
import type { Board } from "./types";

const board = (over: Partial<Board>): Board => ({
  id: "jungle-cs-10",
  role: "JUNGLE",
  title: "Jungle CS by 10 minutes",
  unit: "count",
  better: "higher",
  players: 12,
  top: [],
  yours: null,
  ...over,
});

describe("boards", () => {
  test("reads each unit as a player would say it", () => {
    expect(boardValue("count", 7)).toBe("7");
    expect(boardValue("count", 71.5)).toBe("71.5");
    expect(boardValue("per_minute", 2.414)).toBe("2.41");
    expect(boardValue("per_minute", 1234.4)).toBe("1,234");
    expect(boardValue("share", 0.62)).toBe("62.0%");
    expect(boardValue("seconds", 341.2)).toBe("5:41.2");
  });

  test("says where a game put the player, best place first", () => {
    const placed = SUBMITTED_TEXT({
      kind: "placed",
      boards: [
        board({ yours: { rank: 4, value: 70, champion: 64, name: null } }),
        board({ title: "Kill participation", players: 3, yours: { rank: 1, value: 0.7, champion: 64, name: null } }),
        board({ title: "Epic monsters stolen" }),
      ],
    });
    expect(placed).toBe(
      "On the boards: #1 of 3 for kill participation, #4 of 12 for jungle cs by 10 minutes. Every number is Riot's own record of the game.",
    );
    expect(SUBMITTED_TEXT({ kind: "placed", boards: [board({})] })).toMatch(/has none of the numbers/);
    expect(SUBMITTED_TEXT({ kind: "not_yet" })).toMatch(/has not published/);
    expect(SUBMITTED_TEXT({ kind: "rejected", reason: "the game ended in a remake" })).toBe(
      "Not taken: the game ended in a remake.",
    );
    expect(SUBMITTED_TEXT({ kind: "no_server" })).toBe("The boards are not open yet.");
  });
});

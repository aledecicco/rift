import { describe, expect, test } from "vitest";
import { own } from "./testing/timelines";
import { gameIdOf, throws } from "./throws";

describe("throws", () => {
  test("finds where a lost lead fell the most, with what happened then", () => {
    const lead = [0, 500, 1200, 2100, 2600, 2400, 1000, -300, -900, -1000, -2000];
    const lost = own(5, {
      win: false,
      gold_lead: lead,
      events: [
        { kind: "death", at: 6.5 * 60_000, x: 0, y: 0, killer: null },
        { kind: "monster", at: 7 * 60_000, monster: "BARON_NASHOR", ours: false },
        { kind: "building", at: 7.5 * 60_000, ours: true },
        { kind: "death", at: 2 * 60_000, x: 0, y: 0, killer: null },
      ],
    });
    expect(
      throws([lost, own(6, { gold_lead: lead }), own(7, { win: false, gold_lead: [100, 900, -200, -400, -800] })]),
    ).toEqual([
      {
        game: lost,
        gameId: 7400000001,
        peak: 2600,
        peakMinute: 5,
        from: 6,
        to: 9,
        drop: 3300,
        deaths: 1,
        objectivesLost: 1,
      },
    ]);
  });

  test("reads the game id out of a match id", () => {
    expect(gameIdOf("EUW1_7400000001")).toBe(7400000001);
    expect(gameIdOf("nonsense")).toBeNull();
  });
});

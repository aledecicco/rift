import { describe, expect, test } from "vitest";
import { describeGoal, GOAL_KINDS, goalNumber, makeGoal, progressParts } from "./goals";

describe("goals", () => {
  test("every kind makes a goal that reads as a sentence", () => {
    expect(GOAL_KINDS.map((k) => describeGoal(makeGoal(k.kind, k.start)))).toEqual([
      "70 CS by 10 minutes",
      "7 CS per minute",
      "No deaths before 10 minutes",
      "At most 4 deaths in the game",
    ]);
    expect(describeGoal({ kind: "deaths", max: 1 })).toBe("At most 1 death in the game");
    expect(goalNumber({ kind: "cs_per_minute", target: 7.5 })).toBe(7.5);
    expect(goalNumber({ kind: "deaths_before_ten", max: 1 })).toBe(1);
  });

  test("progress shows where the number stands and, early on, where it is heading", () => {
    const at10 = { kind: "cs_at_ten", target: 70 } as const;
    expect(progressParts({ goal: at10, value: 38, pace: 75.6, state: "on_track" })).toEqual({
      value: "76 / 70 CS",
      detail: "by 10:00",
    });
    expect(progressParts({ goal: at10, value: 72, pace: null, state: "met" })).toEqual({
      value: "72 / 70 CS",
      detail: null,
    });
    expect(
      progressParts({ goal: { kind: "cs_per_minute", target: 7 }, value: 6.84, pace: null, state: "behind" }).value,
    ).toBe("6.8 / 7 CS/min");
    expect(
      progressParts({ goal: { kind: "deaths_before_ten", max: 0 }, value: 0, pace: null, state: "on_track" }).value,
    ).toBe("0 / 0 deaths");
  });
});

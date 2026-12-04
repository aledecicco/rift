import { describe, expect, test } from "vitest";
import { describeGoal, GOAL_KINDS, goalNumber, makeGoal, progressText } from "./goals";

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
    expect(progressText({ goal: at10, value: 12, pace: null, state: "on_track" })).toBe("12 / 70 CS");
    expect(progressText({ goal: at10, value: 72, pace: null, state: "met" })).toBe("72 / 70 CS");
    expect(progressText({ goal: { kind: "cs_per_minute", target: 7 }, value: 6.84, pace: null, state: "behind" })).toBe(
      "6.8 / 7 CS per minute",
    );
    expect(progressText({ goal: { kind: "deaths_before_ten", max: 0 }, value: 0, pace: null, state: "on_track" })).toBe(
      "0 / 0 deaths",
    );
  });
});

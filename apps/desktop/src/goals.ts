import type { Goal, GoalProgress, GoalResult } from "./types";

export type GoalKind = Goal["kind"];

/** Each kind of goal with a sensible first target and the step its control moves by. */
export const GOAL_KINDS: { kind: GoalKind; label: string; start: number; step: number; min: number }[] = [
  { kind: "cs_at_ten", label: "CS at 10 minutes", start: 70, step: 5, min: 10 },
  { kind: "cs_per_minute", label: "CS per minute", start: 7, step: 0.5, min: 1 },
  { kind: "deaths_before_ten", label: "Deaths before 10 minutes", start: 0, step: 1, min: 0 },
  { kind: "deaths", label: "Deaths per game", start: 4, step: 1, min: 0 },
];

export const goalNumber = (goal: Goal) => ("target" in goal ? goal.target : goal.max);

export function makeGoal(kind: GoalKind, n: number): Goal {
  switch (kind) {
    case "cs_at_ten":
    case "cs_per_minute":
      return { kind, target: n };
    case "deaths_before_ten":
    case "deaths":
      return { kind, max: n };
  }
}

const deaths = (n: number) => (n === 0 ? "No deaths" : `At most ${n} ${n === 1 ? "death" : "deaths"}`);

/** The goal as a sentence, such as "70 CS by 10 minutes". */
export function describeGoal(goal: Goal): string {
  switch (goal.kind) {
    case "cs_at_ten":
      return `${goal.target} CS by 10 minutes`;
    case "cs_per_minute":
      return `${goal.target} CS per minute`;
    case "deaths_before_ten":
      return `${deaths(goal.max)} before 10 minutes`;
    case "deaths":
      return `${deaths(goal.max)} in the game`;
  }
}

export const STATE_LABEL = { on_track: "On track", behind: "Behind", met: "Done", missed: "Missed" } as const;

/** The overlay's line: where the number stands against the goal, or for CS by ten, where it is heading. */
export function progressParts(progress: GoalProgress): { value: string; detail: string | null } {
  const { goal, value, pace } = progress;
  switch (goal.kind) {
    case "cs_at_ten":
      return pace === null
        ? { value: `${value} / ${goal.target} CS`, detail: null }
        : { value: `${Math.round(pace)} / ${goal.target} CS`, detail: "by 10:00" };
    case "cs_per_minute":
      return { value: `${value.toFixed(1)} / ${goal.target} CS/min`, detail: null };
    case "deaths_before_ten":
    case "deaths":
      return { value: `${value} / ${goal.max} deaths`, detail: null };
  }
}

/** The number a game reached on its goal, as the goal counts it: 74 CS, 7.3 a minute, 2 deaths. */
export const reached = (result: GoalResult) =>
  result.goal.kind === "cs_per_minute" ? result.value.toFixed(1) : String(Math.round(result.value));

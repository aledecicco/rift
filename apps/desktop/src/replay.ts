import { watchMoment } from "./api";
import { clock } from "./format";
import { failure } from "./States";
import type { ReplayStep } from "./types";

export const UNAVAILABLE = "Replay not available for this game";
/** Seconds of play the replay shows before the moment asked for, as the app plays it. */
export const LEAD = 15;

/** One step of a click on a replay, as a short line. */
export function stepText(step: ReplayStep): string {
  if (step.step === "downloading") return "Downloading replay…";
  if (step.step === "opening") return "Opening…";
  return `${step.made.length} of ${step.total} clips made…`;
}

/** Opens the replay of `gameId` just before `at` seconds, and tells `show` each step, then how it ended. */
export async function watchFrom(gameId: number, at: number, show: (text: string) => void) {
  show("Opening…");
  try {
    const opened = await watchMoment(gameId, at, (step) => show(stepText(step)));
    show(opened === "watching" ? `Playing from ${clock(Math.max(0, at - LEAD))}` : UNAVAILABLE);
  } catch (e) {
    show(failure("Could not jump.", e));
  }
}

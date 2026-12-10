import type { PatchCall } from "./types";

const points = (n: number) => `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(1)}`;
export const rateText = (rate: number) => `${rate.toFixed(1)}%`;

/** The call as the table writes it: the win rate called with the change, or only the way it goes. */
export function callText(call: PatchCall): string {
  if (call.predicted !== null) return `${rateText(call.before.rate + call.predicted)} (${points(call.predicted)})`;
  if (call.direction === null) return "Either way";
  return call.direction === "up" ? "Up" : "Down";
}

export type Outcome = { kind: "off"; text: string } | { kind: "right" | "wrong"; text: string } | null;

/**
 * How the call stands against the patch's own games: a sized call by how far the win rate is from
 * it, in points; a call with only a direction by whether the win rate went that way. Null before
 * the patch has the games, and for a call that went neither way.
 */
export function outcome(call: PatchCall): Outcome {
  if (!call.now) return null;
  if (call.predicted !== null) {
    return { kind: "off", text: points(call.now.rate - (call.before.rate + call.predicted)) };
  }
  if (call.direction === null) return null;
  const moved = call.now.rate - call.before.rate;
  const right = call.direction === "up" ? moved > 0 : moved < 0;
  return right ? { kind: "right", text: "As called" } : { kind: "wrong", text: "Not as called" };
}

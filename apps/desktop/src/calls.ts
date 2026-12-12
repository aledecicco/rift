import type { PatchCall } from "./types";

export const rateText = (rate: number) => `${rate.toFixed(1)}%`;

/** Which way the call goes and by how much, as its chip says it. */
export function callChip(call: PatchCall): { kind: "up" | "down" | "either"; text: string } {
  const way = call.predicted ? (call.predicted > 0 ? "up" : "down") : call.direction;
  if (way === null) return { kind: "either", text: "Either way" };
  const size = call.predicted ? ` ${Math.abs(call.predicted).toFixed(1)}` : "";
  return { kind: way, text: `${way === "up" ? "Up" : "Down"}${size}` };
}

export interface Result {
  /** Whether the win rate went the way called; close when it moved too little to tell; null for a call that went neither way. */
  kind: "right" | "wrong" | "close" | null;
  /** How far the win rate is from the one called, in points; null for a call without a size. */
  off: string | null;
}

/** How the call stands against the patch's own games; null before the patch has them. */
export function result(call: PatchCall): Result | null {
  if (!call.now) return null;
  const way = callChip(call).kind;
  const moved = call.now.rate - call.before.rate;
  const called = calledRate(call);
  return {
    kind:
      way === "either"
        ? null
        : Math.abs(moved) <= (call.margin ?? 0)
          ? "close"
          : (way === "up" ? moved > 0 : moved < 0)
            ? "right"
            : "wrong",
    off: called === null ? null : `${Math.abs(call.now.rate - called).toFixed(1)} off`,
  };
}

/** The win rate the call names; null for a call with only a direction. */
export const calledRate = (call: PatchCall) => (call.predicted === null ? null : call.before.rate + call.predicted);

/**
 * A call's days as a small chart `width` by `height`: the real win rate from the first day it
 * had the games to the last, against the called win rate and the one before the patch. Null with
 * fewer than two days to join.
 */
/** A call's day-by-day chart in words; null with under two days to draw. */
export function trackLabel(call: PatchCall): string | null {
  const [first, last] = [call.track[0], call.track.at(-1)];
  if (!first || !last || call.track.length < 2) return null;
  const called = calledRate(call);
  return (
    `Day ${first.day}: ${rateText(first.rate)}. Day ${last.day}: ${rateText(last.rate)}.` +
    (called === null ? "" : ` Predicted ${rateText(called)}.`)
  );
}

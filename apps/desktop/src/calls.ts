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

/** The win rate the call names; null for a call with only a direction. */
export const calledRate = (call: PatchCall) => (call.predicted === null ? null : call.before.rate + call.predicted);

export interface TrackChart {
  /** The patch's win rate day by day, as points of an SVG polyline. */
  line: string;
  /** Where the called win rate sits; null for a call with only a direction. */
  called: number | null;
  /** Where the win rate on the patch before sits. */
  before: number;
  /** What the chart shows, in words. */
  label: string;
}

/**
 * A call's days as a small chart `width` by `height`: the real win rate from the first day it
 * had the games to the last, against the called win rate and the one before the patch. Null with
 * fewer than two days to join.
 */
export function trackChart(call: PatchCall, width: number, height: number): TrackChart | null {
  const days = call.track;
  const [first, last] = [days[0], days.at(-1)];
  if (!first || !last || days.length < 2) return null;
  const called = calledRate(call);
  const rates = [...days.map((d) => d.rate), call.before.rate, ...(called === null ? [] : [called])];
  const [low, high] = [Math.min(...rates), Math.max(...rates)];
  // A point of room above and below, so no line sits on the edge.
  const y = (rate: number) => +(height - 1 - ((rate - low) / (high - low || 1)) * (height - 2)).toFixed(1);
  const x = (day: number) => +(((day - first.day) / (last.day - first.day)) * width).toFixed(1);
  return {
    line: days.map((d) => `${x(d.day)},${y(d.rate)}`).join(" "),
    called: called === null ? null : y(called),
    before: y(call.before.rate),
    label:
      `Day ${first.day}: ${rateText(first.rate)}. Day ${last.day}: ${rateText(last.rate)}.` +
      (called === null ? "" : ` Called ${rateText(called)}.`),
  };
}

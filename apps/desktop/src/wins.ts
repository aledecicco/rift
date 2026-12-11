import { winInterval } from "./tier";
import type { PlayerTimeline, TimelineEvent } from "./types";

/** Games a metric needs before its effect is told. */
export const MIN_GAMES = 30;
/** Win-rate gap between the two halves that is worth a line. */
export const MIN_GAP = 0.08;

const MINUTE = 60_000;

/** Events of one kind before `minutes` into the game. */
export const before = (t: PlayerTimeline, kind: TimelineEvent["kind"], minutes: number) =>
  t.events.filter((e) => e.kind === kind && e.at < minutes * MINUTE).length;

/**
 * Something early in a game that the player controls, read from their timeline. Every metric is
 * measured before 15 minutes, so it can come before the result instead of from it.
 */
export interface Metric {
  id: string;
  /** The metric as a label: "CS lead at 10". */
  title: string;
  /** Reads naturally after "With" and before "above 70": "With CS at 10 above 70". */
  label: string;
  /** `null` when the game cannot tell, as without a lane opponent. */
  read: (t: PlayerTimeline) => number | null;
  /** Whether more is the player's doing at their best: fewer deaths is good. */
  higherIsBetter: boolean;
}

const at = (t: PlayerTimeline, minute: number) => t.me[minute - 1] ?? null;
const theirs = (t: PlayerTimeline, minute: number) => t.opponent[minute - 1] ?? null;
const diff = (t: PlayerTimeline, minute: number, field: "cs" | "gold" | "xp") => {
  const [a, b] = [at(t, minute), theirs(t, minute)];
  return a && b ? a[field] - b[field] : null;
};

/** The metrics Rift studies, curated for being early and in the player's hands. */
export const METRICS: Metric[] = [
  { id: "cs_10", title: "CS at 10:00", label: "CS at 10:00", read: (t) => at(t, 10)?.cs ?? null, higherIsBetter: true },
  {
    id: "cs_diff_10",
    title: "CS lead at 10:00",
    label: "a CS lead over your lane opponent at 10:00",
    read: (t) => diff(t, 10, "cs"),
    higherIsBetter: true,
  },
  {
    id: "xp_diff_10",
    title: "XP lead at 10:00",
    label: "an XP lead over your lane opponent at 10:00",
    read: (t) => diff(t, 10, "xp"),
    higherIsBetter: true,
  },
  {
    id: "gold_diff_15",
    title: "Gold lead at 15:00",
    label: "a gold lead over your lane opponent at 15:00",
    read: (t) => diff(t, 15, "gold"),
    higherIsBetter: true,
  },
  {
    id: "deaths_15",
    title: "Deaths before 15:00",
    label: "deaths before 15:00",
    read: (t) => (t.duration >= 15 * 60 ? before(t, "death", 15) : null),
    higherIsBetter: false,
  },
  {
    id: "wards_15",
    title: "Wards before 15:00",
    label: "wards placed before 15:00",
    read: (t) => (t.duration >= 15 * 60 ? before(t, "ward", 15) : null),
    higherIsBetter: true,
  },
  {
    id: "takedowns_15",
    title: "Takedowns before 15:00",
    label: "kills and assists before 15:00",
    read: (t) => (t.duration >= 15 * 60 ? before(t, "kill", 15) + before(t, "assist", 15) : null),
    higherIsBetter: true,
  },
];

export interface Finding {
  metric: Metric;
  /** The player's own median, which splits their games in two. */
  median: number;
  /** Games above the median, and at or below it. */
  above: { games: number; wins: number };
  below: { games: number; wins: number };
  /** Win rate above the median minus below it. */
  gap: number;
  /** Whether the two halves' 95% intervals do not overlap. */
  clear: boolean;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/**
 * Which early metrics go with the player's wins: for each, their win rate above their own median
 * against at or below it, largest gap first. Only metrics with enough games and a real gap.
 */
export function whatWins(games: PlayerTimeline[]): Finding[] {
  return METRICS.flatMap((metric) => {
    const read = games.flatMap((t) => {
      const value = metric.read(t);
      return value === null ? [] : [{ value, win: t.win }];
    });
    if (read.length < MIN_GAMES) return [];
    const m = median(read.map((r) => r.value));
    const half = (pick: (v: number) => boolean) => {
      const games = read.filter((r) => pick(r.value));
      return { games: games.length, wins: games.filter((r) => r.win).length };
    };
    const above = half((v) => v > m);
    const below = half((v) => v <= m);
    if (above.games === 0 || below.games === 0) return [];
    const gap = above.wins / above.games - below.wins / below.games;
    if (Math.abs(gap) < MIN_GAP) return [];
    const [aLow, aHigh] = winInterval(above.wins, above.games);
    const [bLow, bHigh] = winInterval(below.wins, below.games);
    return [{ metric, median: m, above, below, gap, clear: aLow > bHigh || bLow > aHigh }];
  }).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
}

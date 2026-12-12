import { mean as average } from "./math";
import type { PlayerTimeline } from "./types";
import { before } from "./wins";

/** Games before the fingerprint is drawn. */
export const MIN_GAMES = 10;

/**
 * One side of how the player plays, scored 0 to 1 against a fixed scale, not against other
 * players, so it moves only when the player changes.
 */
export interface Axis {
  id: string;
  label: string;
  /** What the full scale means. */
  scale: string;
  read: (games: PlayerTimeline[]) => number;
}

/** The mean, 0 of no games. */
const mean = (xs: number[]) => (xs.length ? average(xs) : 0);
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const long = (games: PlayerTimeline[]) => games.filter((t) => t.duration >= 15 * 60);

export const AXES: Axis[] = [
  {
    id: "farming",
    label: "Farming",
    scale: "10 CS a minute to 15:00",
    read: (games) => clamp(mean(long(games).map((t) => (t.me[14]?.cs ?? 0) / 15)) / 10),
  },
  {
    id: "aggression",
    label: "Aggression",
    scale: "6 kills and deaths before 15:00",
    read: (games) => clamp(mean(long(games).map((t) => before(t, "kill", 15) + before(t, "death", 15))) / 6),
  },
  {
    id: "teamplay",
    label: "Teamplay",
    scale: "every takedown an assist",
    read: (games) => {
      const [kills, assists] = [games.map((t) => before(t, "kill", 999)), games.map((t) => before(t, "assist", 999))];
      const total = mean(kills) + mean(assists);
      return total === 0 ? 0 : clamp(mean(assists) / total);
    },
  },
  {
    id: "vision",
    label: "Vision",
    scale: "a ward a minute",
    read: (games) => clamp(mean(games.map((t) => before(t, "ward", 999) / Math.max(1, t.duration / 60)))),
  },
  {
    id: "safety",
    label: "Safety",
    scale: "no death before 15:00",
    read: (games) => clamp(1 - mean(long(games).map((t) => before(t, "death", 15))) / 4),
  },
  {
    id: "consistency",
    label: "Consistency",
    scale: "the same CS at 10:00 every game",
    read: (games) => {
      const cs = games.flatMap((t) => (t.me[9] ? [t.me[9].cs] : []));
      const m = mean(cs);
      if (cs.length < 2 || m === 0) return 0;
      const spread = Math.sqrt(mean(cs.map((c) => (c - m) ** 2))) / m;
      return clamp(1 - spread * 2);
    },
  },
];

/** The player's fingerprint: each axis scored, or null on too few games. */
export function fingerprint(games: PlayerTimeline[]): { axis: Axis; score: number }[] | null {
  if (games.length < MIN_GAMES) return null;
  return AXES.map((axis) => ({ axis, score: axis.read(games) }));
}

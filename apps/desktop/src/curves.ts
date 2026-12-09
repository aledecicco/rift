import type { GameRecord, Role } from "./types";

/** Games averaged together, so one great or awful game does not bend the curve. */
export const WINDOW = 5;
/** Games on a champion before its curve says anything. */
export const MIN_CURVE_GAMES = 10;
/** How close to the settled level counts as there. */
export const SETTLED_SHARE = 0.9;
/** How much better the settled level must be than the start for there to be a curve at all. */
export const LEARNING_GAIN = 1.1;

export type Progress = { kind: "clicked"; at: number } | { kind: "climbing" } | { kind: "steady" } | { kind: "early" };

export interface Curve {
  champion: string;
  role: Role | null;
  games: number;
  wins: number;
  /** CS at 10 minutes, averaged over the last `WINDOW` games, from the `WINDOW`th game on. */
  rolling: number[];
  progress: Progress;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** When a champion clicked: the game from which the player's farm stayed near where it settled. */
export function progressOf(csAtTen: number[]): Progress {
  if (csAtTen.length < MIN_CURVE_GAMES) return { kind: "early" };
  const rolling = rollingMeans(csAtTen);
  const settled = mean(csAtTen.slice(-WINDOW));
  if (settled < (rolling[0] ?? 0) * LEARNING_GAIN) return { kind: "steady" };
  const from = rolling.findIndex((_, i) => rolling.slice(i).every((r) => r >= settled * SETTLED_SHARE));
  // The curve has to stay up for a whole window before it counts as clicked.
  if (from < 0 || from > rolling.length - WINDOW) return { kind: "climbing" };
  return { kind: "clicked", at: from + WINDOW };
}

function rollingMeans(values: number[]): number[] {
  return values.slice(WINDOW - 1).map((_, i) => mean(values.slice(i, i + WINDOW)));
}

const mostPlayed = <T>(values: T[]): T | null => {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/**
 * Each champion's learning curve, from the player's own games, most played first. Supports are
 * judged on results alone, since their CS says nothing.
 */
export function curves(newestFirst: GameRecord[]): Curve[] {
  const byChampion = new Map<string, GameRecord[]>();
  for (const g of [...newestFirst].reverse()) byChampion.set(g.champion, [...(byChampion.get(g.champion) ?? []), g]);
  return [...byChampion]
    .map(([champion, games]) => {
      const role = mostPlayed(games.flatMap((g) => (g.role ? [g.role] : [])));
      const csAtTen = games.flatMap((g) => (g.cs[9] === undefined ? [] : [g.cs[9]]));
      const farms = role !== "UTILITY";
      return {
        champion,
        role,
        games: games.length,
        wins: games.filter((g) => g.won).length,
        rolling: farms ? rollingMeans(csAtTen) : [],
        progress: farms ? progressOf(csAtTen) : ({ kind: "early" } as Progress),
      };
    })
    .sort((a, b) => b.games - a.games);
}

/** The game around which the player's champions usually click, once two or more have. */
export function typicalClick(all: Curve[]): number | null {
  const clicked = all.flatMap((c) => (c.progress.kind === "clicked" ? [c.progress.at] : [])).sort((a, b) => a - b);
  return clicked.length >= 2 ? (clicked[Math.floor((clicked.length - 1) / 2)] ?? null) : null;
}

import { fullClear } from "./clear";
import type { GameRecord } from "./types";

/** Fewest games of a year worth looking back on, and of a champion or opponent worth naming. */
export const WRAPPED_GAMES = 20;
const NAMED_GAMES = 5;
const NEMESIS_GAMES = 3;

type Tally = { games: number; wins: number };

/** The player's year in League, from the games Rift recorded. */
export type Wrapped = {
  year: number;
  games: number;
  hours: number;
  wins: number;
  mostPlayed: { champion: string } & Tally;
  /** The best win rate on a champion played at least five times, when it beats the overall. */
  best: ({ champion: string } & Tally) | null;
  longestStreak: number;
  /** 0 for January. */
  busiestMonth: { month: number; games: number };
  /** The lane opponent beaten least often, met at least three times and beaten under half. */
  nemesis: ({ champion: string } & Tally) | null;
  /** The champion that killed the player most. */
  killer: { champion: string; deaths: number } | null;
  fastestClear: { champion: string; seconds: number } | null;
};

function tally<K>(games: GameRecord[], key: (g: GameRecord) => K | null): Map<K, Tally> {
  const out = new Map<K, Tally>();
  for (const g of games) {
    const k = key(g);
    if (k === null) continue;
    const t = out.get(k) ?? { games: 0, wins: 0 };
    out.set(k, { games: t.games + 1, wins: t.wins + (g.won ? 1 : 0) });
  }
  return out;
}

const rate = (t: Tally) => t.wins / t.games;

/** The year that holds `now`, looked back on; null before twenty games. */
export function wrapped(games: GameRecord[], now: number): Wrapped | null {
  const year = new Date(now).getFullYear();
  const mine = games.filter((g) => new Date(g.ended_at).getFullYear() === year).sort((a, b) => a.ended_at - b.ended_at);
  if (mine.length < WRAPPED_GAMES) return null;
  const wins = mine.filter((g) => g.won).length;

  const champions = [...tally(mine, (g) => g.champion)];
  // Sorted by games then wins, `champions` has at least one entry.
  const [topName, top] = champions.sort(([, a], [, b]) => b.games - a.games || b.wins - a.wins)[0] as [string, Tally];
  const [bestName, best] =
    champions.filter(([, t]) => t.games >= NAMED_GAMES).sort(([, a], [, b]) => rate(b) - rate(a))[0] ?? [];

  let streak = 0;
  let longestStreak = 0;
  for (const g of mine) {
    streak = g.won ? streak + 1 : 0;
    longestStreak = Math.max(longestStreak, streak);
  }

  const months = Array.from({ length: 12 }, (_, month) => ({
    month,
    games: mine.filter((g) => new Date(g.ended_at).getMonth() === month).length,
  }));
  const busiestMonth = months.reduce((a, b) => (b.games > a.games ? b : a));

  const [nemesisName, nemesis] =
    [...tally(mine, (g) => g.opponent)]
      .filter(([, t]) => t.games >= NEMESIS_GAMES && rate(t) < 0.5)
      .sort(([, a], [, b]) => rate(a) - rate(b) || b.games - a.games)[0] ?? [];

  const killedBy = new Map<string, number>();
  for (const d of mine.flatMap((g) => g.deaths)) {
    if (d.killer) killedBy.set(d.killer, (killedBy.get(d.killer) ?? 0) + 1);
  }
  const [killerName, deaths] = [...killedBy].sort(([, a], [, b]) => b - a)[0] ?? [];

  const clears = mine.flatMap((g) => {
    const seconds = fullClear(g.first_clear);
    return seconds === null ? [] : [{ champion: g.champion, seconds }];
  });

  return {
    year,
    games: mine.length,
    hours: mine.reduce((sum, g) => sum + g.seconds, 0) / 3600,
    wins,
    mostPlayed: { champion: topName, ...top },
    best: bestName && best && rate(best) > wins / mine.length ? { champion: bestName, ...best } : null,
    longestStreak,
    busiestMonth,
    nemesis: nemesisName && nemesis ? { champion: nemesisName, ...nemesis } : null,
    killer: killerName && deaths ? { champion: killerName, deaths } : null,
    fastestClear: clears.sort((a, b) => a.seconds - b.seconds)[0] ?? null,
  };
}

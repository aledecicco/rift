import type { GameRecord } from "./types";

/** Notes shown for an opponent, newest first. */
export const NOTES_SHOWN = 3;

export interface Against {
  wins: number;
  losses: number;
  notes: { champion: string; note: string; ended_at: number }[];
}

/** The player's record and notes against `opponent`, a Data Dragon id, from their own games. */
export function against(games: GameRecord[], opponent: string): Against {
  const met = games.filter((g) => g.opponent === opponent);
  return {
    wins: met.filter((g) => g.won === true).length,
    losses: met.filter((g) => g.won === false).length,
    notes: met
      .flatMap((g) => (g.note ? [{ champion: g.champion, note: g.note, ended_at: g.ended_at }] : []))
      .sort((a, b) => b.ended_at - a.ended_at)
      .slice(0, NOTES_SHOWN),
  };
}

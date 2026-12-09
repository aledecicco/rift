import type { Badge, OwnGame } from "./types";

/** How often the player earned one badge, and their runs of games in a row with it. */
export type Tally = {
  badge: Badge;
  games: number;
  /** Games in a row up to the latest one. */
  streak: number;
  best: number;
};

/** Each game's badges, by when it ended. */
export const badgesByGame = (games: OwnGame[]) => new Map(games.map((g) => [g.ended_at, g.timeline.badges ?? []]));

/** Every badge the player earned, most often first. `games` is oldest first. */
export function tally(games: OwnGame[]): Tally[] {
  const found = new Map<string, Tally>();
  for (const game of games) {
    const earned = new Set((game.timeline.badges ?? []).map((b) => b.id));
    for (const badge of game.timeline.badges ?? []) {
      if (!found.has(badge.id)) found.set(badge.id, { badge, games: 0, streak: 0, best: 0 });
    }
    for (const t of found.values()) {
      if (earned.has(t.badge.id)) {
        t.games += 1;
        t.streak += 1;
        t.best = Math.max(t.best, t.streak);
      } else {
        t.streak = 0;
      }
    }
  }
  return [...found.values()].sort((a, b) => b.games - a.games || b.best - a.best);
}

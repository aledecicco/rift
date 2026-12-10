import type { GameRecord } from "./types";

/** A skin number by champion slug. */
export type Favourites = ReadonlyMap<string, number>;

/** Each champion's skin the player wore in the most of their recorded games, the latest on a tie. */
export function favouriteSkins(games: GameRecord[]): Favourites {
  const worn = new Map<string, { champion: string; skin: number; games: number; last: number }>();
  for (const g of games) {
    if (g.skin === null) continue;
    const key = `${g.champion} ${g.skin}`;
    const seen = worn.get(key) ?? { champion: g.champion, skin: g.skin, games: 0, last: 0 };
    worn.set(key, { ...seen, games: seen.games + 1, last: Math.max(seen.last, g.ended_at) });
  }
  const favourites = new Map<string, number>();
  for (const w of [...worn.values()].sort((a, b) => b.games - a.games || b.last - a.last)) {
    if (!favourites.has(w.champion)) favourites.set(w.champion, w.skin);
  }
  return favourites;
}

/**
 * The skin to show for the player's own champion: the one they wear, or their favourite in place
 * of the default; null for the default.
 */
export const ownSkin = (favourites: Favourites, slug: string, worn: number | null = null): number | null =>
  worn !== null && worn > 0 ? worn : (favourites.get(slug) ?? null);

import type { ChampionNotes, GameRecord } from "./types";

/** Games on a champion, in each of the two patches, before the effect is told. */
export const EFFECT_GAMES = 5;

export interface Side {
  games: number;
  wins: number;
  /** Mean CS at 10 minutes; null with no game long enough. */
  csAtTen: number | null;
}

export interface Effect {
  champion: ChampionNotes;
  before: Side;
  after: Side;
}

const side = (games: GameRecord[]): Side => {
  const atTen = games.flatMap((g) => (g.cs[9] === undefined ? [] : [g.cs[9]]));
  return {
    games: games.length,
    wins: games.filter((g) => g.won).length,
    csAtTen: atTen.length > 0 ? atTen.reduce((a, b) => a + b, 0) / atTen.length : null,
  };
};

/**
 * What the patch did to the player on each changed champion they played on both sides of it: their
 * own games on the old patch against the new one.
 */
export function patchEffect(games: GameRecord[], from: string, to: string, changed: ChampionNotes[]): Effect[] {
  return changed.flatMap((champion) => {
    const on = (patch: string) =>
      games.filter((g) => g.champion === champion.slug && g.patch === patch && g.won !== null);
    const before = side(on(from));
    const after = side(on(to));
    return before.games > 0 && after.games > 0 ? [{ champion, before, after }] : [];
  });
}

/** Whether both sides have enough games for the difference to mean something. */
export const told = (e: Effect) => e.before.games >= EFFECT_GAMES && e.after.games >= EFFECT_GAMES;

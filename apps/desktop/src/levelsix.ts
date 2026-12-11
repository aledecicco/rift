import type { ChampionId, LevelSix } from "./types";

/** Champions told a team, the largest gain first. */
export const MAX_A_SIDE = 2;

export interface Spike {
  champion: ChampionId;
  side: "yours" | "theirs";
  before: number;
  after: number;
}

/**
 * Who gains the most the level their ultimate comes: for each team, the champions whose one of
 * each ability and an attack grows the most from level 5 to level 6, the largest gain first, the
 * player's team before the other at the same gain.
 */
export function spikes(found: LevelSix[], allies: ChampionId[], enemies: ChampionId[]): Spike[] {
  const side = (ids: ChampionId[], name: Spike["side"]) =>
    found
      .filter((f) => ids.includes(f.champion))
      .map((f): Spike => ({ champion: f.champion, side: name, before: f.combo.before, after: f.combo.after }))
      .sort((a, b) => b.after - b.before - (a.after - a.before))
      .slice(0, MAX_A_SIDE);
  return [...side(allies, "yours"), ...side(enemies, "theirs")].sort(
    (a, b) => b.after - b.before - (a.after - a.before),
  );
}

const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/** "388 at level 5, 633 at level 6 (+63%)". */
export const spikeText = (s: Spike) =>
  `${whole(s.before)} at level 5, ${whole(s.after)} at level 6 (+${Math.round((s.after / s.before - 1) * 100)}%)`;

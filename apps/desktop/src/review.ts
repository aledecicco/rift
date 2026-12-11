import type { Death } from "./types";

/** Gold that buys a component or more, carried into a fight instead of onto the champion. */
export const UNSPENT_GOLD = 1300;
/** Levels behind the killer that make a fight hard to win. */
export const LEVEL_GAP = 2;

export type Cause = "outnumbered" | "unspent" | "levels" | "duel" | "structure";

/**
 * What surrounded a death, most telling first. Each is a fact the scoreboard showed at the time,
 * not a guess at what the player should have done.
 */
export function causes(death: Death, name: (slug: string) => string): { cause: Cause; text: string }[] {
  const found: { cause: Cause; text: string }[] = [];
  if (death.enemies >= 2) found.push({ cause: "outnumbered", text: `${death.enemies} enemies on you` });
  if (death.killer_level !== null && death.killer && death.killer_level - death.level >= LEVEL_GAP) {
    found.push({
      cause: "levels",
      text: `${name(death.killer)} was ${death.killer_level - death.level} levels up`,
    });
  }
  if (death.unspent_gold >= UNSPENT_GOLD) {
    found.push({ cause: "unspent", text: `${death.unspent_gold.toLocaleString("en-US")} gold unspent` });
  }
  if (death.enemies === 1 && death.killer) found.push({ cause: "duel", text: `Lost a duel to ${name(death.killer)}` });
  if (!death.killer && death.enemies === 0) found.push({ cause: "structure", text: "Killed by a turret or monster" });
  return found;
}

/** The cause behind most of a game's deaths, when it is behind at least two. */
export function pattern(deaths: Death[]): { cause: Cause; count: number } | null {
  const counts = new Map<Cause, number>();
  for (const death of deaths) {
    for (const { cause } of causes(death, (slug) => slug)) counts.set(cause, (counts.get(cause) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top && top[1] >= 2 ? { cause: top[0], count: top[1] } : null;
}

export const PATTERN_TEXT: Record<Cause, (count: number) => string> = {
  outnumbered: (n) => `${n} deaths came against two or more enemies. Check the map before you commit.`,
  unspent: (n) =>
    `${n} deaths came with ${UNSPENT_GOLD.toLocaleString("en-US")}+ gold in your pocket. Back and spend it.`,
  levels: (n) => `${n} deaths came against a killer ${LEVEL_GAP}+ levels up. Avoid fights while behind in levels.`,
  duel: (n) => `${n} deaths were lost duels. Learn when your champion wins one.`,
  structure: (n) => `${n} deaths came from turrets or monsters.`,
};

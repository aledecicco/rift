import type { ChampionId, ChampionSummary } from "./types";

/** Picks a team needs before its shape says anything. */
export const MIN_PICKS = 3;
/** Share of picks of one damage type that makes a team lopsided. */
export const LOPSIDED = 0.75;

export type Damage = "magic" | "physical";

export const damageOf = (c: ChampionSummary): Damage => (c.ratings.magic > c.ratings.attack ? "magic" : "physical");

export interface CompRead {
  /** Sentences about both teams, the player's first. */
  lines: string[];
  /** The damage type the player's team lacks, so a pick of it balances the team. */
  missing: Damage | null;
}

const share = (champions: ChampionSummary[], kind: Damage) =>
  champions.filter((c) => damageOf(c) === kind).length / champions.length;

const lopsided = (champions: ChampionSummary[]): Damage | null => {
  if (champions.length < MIN_PICKS) return null;
  if (share(champions, "magic") >= LOPSIDED) return "magic";
  if (share(champions, "physical") >= LOPSIDED) return "physical";
  return null;
};

const frontline = (c: ChampionSummary) => c.tags[0] === "Tank" || c.tags[0] === "Fighter" || c.tags.includes("Tank");

/**
 * What the shape of both teams says during the draft, from each champion's classes and damage
 * type: damage that leans one way, a missing frontline, a dive-heavy enemy.
 */
export function readComp(allies: ChampionSummary[], enemies: ChampionSummary[]): CompRead {
  const lines: string[] = [];
  const mine = lopsided(allies);
  const other: Record<Damage, Damage> = { magic: "physical", physical: "magic" };
  if (mine) {
    lines.push(
      `Your team so far deals mostly ${mine} damage. A ${other[mine]} pick keeps the enemy from building against one type.`,
    );
  }
  if (allies.length >= MIN_PICKS && !allies.some(frontline)) {
    lines.push("No tank or fighter on your team yet. Someone will need to stand in front.");
  }
  const theirs = lopsided(enemies);
  if (theirs) {
    lines.push(
      `The enemy deals mostly ${theirs} damage, so ${theirs === "magic" ? "magic resist" : "armor"} pays off.`,
    );
  }
  const divers = enemies.filter((c) => c.tags[0] === "Assassin").length;
  if (divers >= 2) lines.push(`${divers} assassins on the enemy team. Ward deeper and move together.`);
  return { lines, missing: mine ? other[mine] : null };
}

/** The champions behind these ids, skipping empty picks. */
export const champions = (ids: (ChampionId | null)[], all: ChampionSummary[]) =>
  ids.flatMap((id) => all.find((c) => c.id === id) ?? []);

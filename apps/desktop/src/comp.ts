import { mainRole } from "./draft";
import { wholePercent } from "./format";
import type { Drafted } from "./lengths";
import type { ChampionId, ChampionRoleStats, ChampionSummary, StatsSnapshot } from "./types";

/** Picks a team needs before its shape says anything. */
export const MIN_PICKS = 3;
/** Share of picks of one damage type that makes a team lopsided. */
export const LOPSIDED = 0.75;
/** Share of a team's damage of one type that makes it lopsided, once the damage itself is known. */
export const LOPSIDED_DAMAGE = 0.65;

export type Damage = "magic" | "physical";

export const damageOf = (c: ChampionSummary): Damage => (c.ratings.magic > c.ratings.attack ? "magic" : "physical");

/** How damage to champions splits by type, as shares of the whole. */
export interface Split {
  physical: number;
  magic: number;
  /** True damage, which no resist takes off. */
  pure: number;
}

const split = (damage: readonly number[]): Split | null => {
  const [physical = 0, magic = 0, pure = 0] = damage;
  const all = physical + magic + pure;
  return all > 0 ? { physical: physical / all, magic: magic / all, pure: pure / all } : null;
};

/** A drafted champion's numbers: in the lane the draft names, else in the one it is played most. */
const rowOf = (pick: Drafted, snapshot: StatsSnapshot): ChampionRoleStats | undefined => {
  const role = pick.role ?? mainRole(snapshot, pick.champion);
  return snapshot.rows.find((r) => r.champion === pick.champion && r.role === role);
};

/** How one champion's damage to champions splits in ranked games this patch; null when it is not known. */
export const championSplit = (pick: Drafted, snapshot: StatsSnapshot): Split | null =>
  split(rowOf(pick, snapshot)?.damage ?? []);

/**
 * How a team's damage to champions splits by type: each champion's average damage of each type in
 * ranked games this patch, added up, so a champion that deals more counts for more. Null until
 * `MIN_PICKS` of its champions have damage on record.
 */
export function teamSplit(team: Drafted[], snapshot: StatsSnapshot): Split | null {
  const known = team.flatMap((pick) => {
    const damage = rowOf(pick, snapshot)?.damage;
    return damage?.some((d) => d > 0) ? [damage] : [];
  });
  if (known.length < MIN_PICKS) return null;
  return split([0, 1, 2].map((kind) => known.reduce((sum, damage) => sum + (damage[kind] ?? 0), 0)));
}

/** The type a split leans to, when it does by `LOPSIDED_DAMAGE`, with its share. */
const leaning = (s: Split | null | undefined): { kind: Damage; share: number } | null => {
  if (!s) return null;
  if (s.magic >= LOPSIDED_DAMAGE) return { kind: "magic", share: s.magic };
  if (s.physical >= LOPSIDED_DAMAGE) return { kind: "physical", share: s.physical };
  return null;
};

/** The type most of a split is. */
export const mostly = (s: Split): Damage => (s.magic > s.physical ? "magic" : "physical");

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
 * What the shape of both teams says during the draft: damage that leans one way, a missing
 * frontline, a dive-heavy enemy. Damage is told from `splits`, what each team's champions deal in
 * ranked games, with its share; for a team without one, from each champion's damage type.
 */
export function readComp(
  allies: ChampionSummary[],
  enemies: ChampionSummary[],
  splits: { mine?: Split | null; theirs?: Split | null } = {},
): CompRead {
  const lines: string[] = [];
  const other: Record<Damage, Damage> = { magic: "physical", physical: "magic" };
  const dealt = leaning(splits.mine);
  const mine = splits.mine ? (dealt?.kind ?? null) : lopsided(allies);
  if (mine) {
    lines.push(`Your team so far deals ${dealt ? wholePercent(dealt.share) : "mostly"} ${mine} damage.`);
  }
  if (allies.length >= MIN_PICKS && !allies.some(frontline)) {
    lines.push("No tank or fighter on your team yet.");
  }
  const taken = leaning(splits.theirs);
  const theirs = splits.theirs ? (taken?.kind ?? null) : lopsided(enemies);
  if (theirs) {
    lines.push(
      `The enemy deals ${taken ? wholePercent(taken.share) : "mostly"} ${theirs} damage, so ${theirs === "magic" ? "magic resist" : "armor"} pays off.`,
    );
  }
  const divers = enemies.filter((c) => c.tags[0] === "Assassin").length;
  if (divers >= 2) lines.push(`${divers} assassins on the enemy team. Ward deeper and move together.`);
  return { lines, missing: mine ? other[mine] : null };
}

/** The champions behind these ids, skipping empty picks. */
export const champions = (ids: (ChampionId | null)[], all: ChampionSummary[]) =>
  ids.flatMap((id) => all.find((c) => c.id === id) ?? []);

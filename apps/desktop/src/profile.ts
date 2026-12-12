import { titleCase } from "./tier";
import type { MatchView, RankedEntry, RiotId, Tier } from "./types";

const QUEUE_LABEL: Record<number, string> = {
  400: "Normal Draft",
  420: "Ranked Solo/Duo",
  430: "Normal Blind",
  440: "Ranked Flex",
  450: "ARAM",
  490: "Quickplay",
  900: "ARURF",
  1700: "Arena",
  1900: "URF",
};

export const queueLabel = (id: number) => QUEUE_LABEL[id] ?? "Other";

/** "Caps#EUW". */
export const riotIdText = (id: RiotId) => `${id.game_name}#${id.tag_line}`;

/** The tiers, lowest first. */
const LADDER: readonly Tier[] = [
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
];
/** From Master up a tier has no divisions, and its LP no ceiling. */
const APEX = LADDER.indexOf("MASTER");
const DIVISIONS = ["I", "II", "III", "IV"];

type Ranked = Pick<RankedEntry, "tier" | "division" | "league_points">;

/** Where a player stands on the ladder, and how far the next step up is. */
export interface RankStep {
  /** "Gold II", or "Master" from Master up. */
  tier: string;
  lp: number;
  /** The next step, the LP still to win and the share of the division won; none from Master up. */
  next: { label: string; left: number; share: number } | null;
}

/** A tier by its place on the ladder, with its division below Master. */
const stepName = (at: number, tier: Tier, division: number) =>
  at >= APEX ? titleCase(tier) : `${titleCase(tier)} ${DIVISIONS[division - 1]}`;

export function rankStep(entry: Ranked): RankStep {
  const at = LADDER.indexOf(entry.tier);
  const lp = entry.league_points;
  const tier = stepName(at, entry.tier, entry.division);
  if (at >= APEX) return { tier, lp, next: null };
  const up = LADDER[at + 1] ?? entry.tier;
  const label =
    entry.division > 1 ? stepName(at, entry.tier, entry.division - 1) : stepName(at + 1, up, DIVISIONS.length);
  return { tier, lp, next: { label, left: Math.max(0, 100 - lp), share: Math.min(1, Math.max(0, lp / 100)) } };
}

/** "Gold II · 54 LP", or "Master · 240 LP" from Master up, which has no divisions. */
export function rankLabel(entry: Ranked) {
  const { tier, lp } = rankStep(entry);
  return `${tier} · ${lp} LP`;
}

export const winRate = (wins: number, losses: number) => (wins + losses === 0 ? 0 : wins / (wins + losses));

/** (Kills + assists) / deaths. "Perfect" with no deaths. */
export const kda = (m: Pick<MatchView, "kills" | "deaths" | "assists">) =>
  m.deaths === 0 ? "Perfect" : ((m.kills + m.assists) / m.deaths).toFixed(1);

/** "5 min ago", "3 h ago", "2 d ago". */
export function ago(then: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - then) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}

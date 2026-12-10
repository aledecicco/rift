import { titleCase } from "./tier";
import type { MatchView, RankedEntry, RiotId } from "./types";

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

const DIVISIONS = ["I", "II", "III", "IV"];

/** "Gold II · 54 LP", or "Master · 240 LP" from Master up, which has no divisions. */
export function rankLabel(entry: Pick<RankedEntry, "tier" | "division" | "league_points">) {
  const apex = ["MASTER", "GRANDMASTER", "CHALLENGER"].includes(entry.tier);
  const division = apex ? "" : ` ${DIVISIONS[entry.division - 1]}`;
  return `${titleCase(entry.tier)}${division} · ${entry.league_points} LP`;
}

export const winRate = (wins: number, losses: number) => (wins + losses === 0 ? 0 : wins / (wins + losses));

/** (Kills + assists) / deaths. "Perfect" with no deaths. */
export const kda = (m: Pick<MatchView, "kills" | "deaths" | "assists">) =>
  m.deaths === 0 ? "Perfect" : ((m.kills + m.assists) / m.deaths).toFixed(1);

export const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** "5 min ago", "3 h ago", "2 d ago". */
export function ago(then: number, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - then) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}

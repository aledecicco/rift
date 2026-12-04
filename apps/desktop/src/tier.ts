import type { Catalog, ChampionSummary, Role, StatsSnapshot } from "./types";

export type SortKey = "winRate" | "pickRate" | "banRate" | "games";

export interface TierRow {
  champion: ChampionSummary;
  role: Role;
  games: number;
  winRate: number;
  pickRate: number;
  banRate: number;
}

export const ROLE_LABEL: Record<Role, string> = {
  TOP: "Top",
  JUNGLE: "Jungle",
  MIDDLE: "Mid",
  BOTTOM: "Bot",
  UTILITY: "Support",
};

export const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
export const percent = (x: number) => `${(x * 100).toFixed(1)}%`;

export function tierRows(catalog: Catalog, snapshot: StatsSnapshot): TierRow[] {
  const byId = new Map(catalog.champions.map((c) => [c.id, c]));
  const bans = new Map(snapshot.bans);
  return snapshot.rows.flatMap((row) => {
    const champion = byId.get(row.champion);
    if (!champion) return [];
    return [
      {
        champion,
        role: row.role,
        games: row.games,
        winRate: row.wins / row.games,
        pickRate: row.games / snapshot.total_matches,
        banRate: (bans.get(row.champion) ?? 0) / snapshot.total_matches,
      },
    ];
  });
}

export interface RowFilter {
  role: Role | null;
  query: string;
  sort: SortKey;
}

/** Keeps rows matching the role and name query, best first by the sort key. */
export function sortRows(rows: TierRow[], filter: RowFilter): TierRow[] {
  const q = filter.query.trim().toLowerCase();
  return rows
    .filter((row) => (filter.role === null || row.role === filter.role) && row.champion.name.toLowerCase().includes(q))
    .sort((a, b) => b[filter.sort] - a[filter.sort]);
}

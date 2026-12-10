import type { Catalog, ChampionSummary, Role, StatsSnapshot } from "./types";

/** A column the tier list sorts by. `tier` ranks by `winLow`, which is what places a tier. */
export type SortKey = "tier" | "winRate" | "pickRate" | "banRate" | "games";

/** The direction is named as `aria-sort` names it, so a header can carry it as is. */
export interface Sort {
  key: SortKey;
  direction: "descending" | "ascending";
}

/** A header click: a new column sorts high to low first, the active one flips. */
export const nextSort = (current: Sort, key: SortKey): Sort =>
  current.key === key
    ? { key, direction: current.direction === "descending" ? "ascending" : "descending" }
    : { key, direction: "descending" };

export type Tier = "S" | "A" | "B" | "C" | "D";

export interface TierRow {
  champion: ChampionSummary;
  role: Role;
  games: number;
  winRate: number;
  /** The 95% interval around `winRate`: the true win rate is very likely between the two. */
  winLow: number;
  winHigh: number;
  /** `null` when too few games were played to place it. */
  tier: Tier | null;
  pickRate: number;
  banRate: number;
}

/** A row whose interval reaches further than this either side has too few games to place. */
export const MAX_MARGIN = 0.03;

/** The lowest proven win rate for each tier, best first. */
const TIER_FLOORS: [Tier, number][] = [
  ["S", 0.515],
  ["A", 0.5],
  ["B", 0.485],
  ["C", 0.47],
];

/** Wilson score interval at 95%, which stays inside 0 to 1 and behaves on small samples. */
export function winInterval(wins: number, games: number): [number, number] {
  if (games === 0) return [0, 1];
  const z = 1.96;
  const p = wins / games;
  const denominator = 1 + (z * z) / games;
  const centre = p + (z * z) / (2 * games);
  const spread = z * Math.sqrt((p * (1 - p)) / games + (z * z) / (4 * games * games));
  // At 0 or all wins one end is exactly 0 or 1; rounding error must not push it past.
  return [Math.max(0, (centre - spread) / denominator), Math.min(1, (centre + spread) / denominator)];
}

/** Places a row by the win rate its games prove, its interval's low end. */
export function tierOf(low: number, high: number): Tier | null {
  if ((high - low) / 2 > MAX_MARGIN) return null;
  return TIER_FLOORS.find(([, floor]) => low >= floor)?.[0] ?? "D";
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
    const [winLow, winHigh] = winInterval(row.wins, row.games);
    return [
      {
        champion,
        role: row.role,
        games: row.games,
        winRate: row.wins / row.games,
        winLow,
        winHigh,
        tier: tierOf(winLow, winHigh),
        pickRate: row.games / snapshot.total_matches,
        banRate: (bans.get(row.champion) ?? 0) / snapshot.total_matches,
      },
    ];
  });
}

export interface RowFilter {
  role: Role | null;
  query: string;
  sort: Sort;
}

/** Keeps rows matching the role and name query, ordered by the sort. */
export function sortRows(rows: TierRow[], filter: RowFilter): TierRow[] {
  const q = filter.query.trim().toLowerCase();
  const { key, direction } = filter.sort;
  const value = (row: TierRow) => (key === "tier" ? row.winLow : row[key]);
  const sign = direction === "descending" ? 1 : -1;
  return rows
    .filter((row) => (filter.role === null || row.role === filter.role) && row.champion.name.toLowerCase().includes(q))
    .sort((a, b) => {
      // Rows without a tier stay below the placed ones whichever way the tiers run.
      if (key === "tier" && (a.tier === null) !== (b.tier === null)) return a.tier === null ? 1 : -1;
      return sign * (value(b) - value(a));
    });
}

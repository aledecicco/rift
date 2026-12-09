import type { Catalog, ChampionSummary, Role, StatsSnapshot } from "./types";

/** `winLow` ranks by the win rate the games prove, which is what the tier shows. */
export type SortKey = "winLow" | "winRate" | "pickRate" | "banRate" | "games";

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

export const TIER_RULE =
  "Tiers rank by the win rate the games prove: the low end of a 95% interval. S proves 51.5% or more, A 50%, B 48.5%, C 47%. Rows with too few games get no tier.";

/** "52.4% ±1.1": the rate, then half the interval's width in points. */
export const withMargin = (row: Pick<TierRow, "winRate" | "winLow" | "winHigh">) =>
  `${percent(row.winRate)} ±${(((row.winHigh - row.winLow) / 2) * 100).toFixed(1)}`;

/** A sentence a player can read without statistics. */
export function intervalText(row: Pick<TierRow, "winLow" | "winHigh" | "games">) {
  return `From ${row.games.toLocaleString("en-US")} games, the true win rate is very likely between ${percent(row.winLow)} and ${percent(row.winHigh)}.`;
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
  sort: SortKey;
}

/** Keeps rows matching the role and name query, best first by the sort key. */
export function sortRows(rows: TierRow[], filter: RowFilter): TierRow[] {
  const q = filter.query.trim().toLowerCase();
  return rows
    .filter((row) => (filter.role === null || row.role === filter.role) && row.champion.name.toLowerCase().includes(q))
    .sort((a, b) => b[filter.sort] - a[filter.sort]);
}

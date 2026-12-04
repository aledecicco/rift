// Mirrors crates/rift-types and the desktop commands in src-tauri/src/main.rs.

export type ChampionId = number;

export const ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;
export type Role = (typeof ROLES)[number];

export const RANKS = [
  "ALL",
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
] as const;
export type RankFilter = (typeof RANKS)[number];

export interface ChampionSummary {
  id: ChampionId;
  slug: string;
  name: string;
  title: string;
}

export interface Catalog {
  version: string;
  patch: string;
  champions: ChampionSummary[];
}

export interface ChampionRoleStats {
  champion: ChampionId;
  role: Role;
  games: number;
  wins: number;
}

export interface StatsSnapshot {
  patch: string;
  rank: RankFilter;
  total_matches: number;
  bans: [ChampionId, number][];
  rows: ChampionRoleStats[];
}

export interface StatsResponse {
  mocked: boolean;
  snapshot: StatsSnapshot;
}

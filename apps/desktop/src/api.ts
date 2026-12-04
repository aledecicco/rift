import { invoke } from "@tauri-apps/api/core";
import type { Catalog, RankFilter, StatsResponse } from "./types";

export const fetchCatalog = () => invoke<Catalog>("catalog");
export const fetchStats = (rank: RankFilter) => invoke<StatsResponse>("stats", { rank });

export const championIcon = (version: string, slug: string) =>
  `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${slug}.png`;

export const checkUpdate = () => invoke<string | null>("check_update");
export const installUpdate = () => invoke<void>("install_update");

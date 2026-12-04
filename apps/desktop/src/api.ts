import { invoke } from "@tauri-apps/api/core";
import type { BuildView, Catalog, ChampionDetail, RankFilter, Role, StatsResponse } from "./types";

const DDRAGON = "https://ddragon.leagueoflegends.com/cdn";

export const fetchCatalog = () => invoke<Catalog>("catalog");
export const fetchChampion = (slug: string) => invoke<ChampionDetail>("champion", { slug });
export const fetchStats = (rank: RankFilter) => invoke<StatsResponse>("stats", { rank });
export const fetchBuild = (slug: string, role: Role, rank: RankFilter) =>
  invoke<BuildView>("build", { slug, role, rank });

export const checkUpdate = () => invoke<string | null>("check_update");
export const installUpdate = () => invoke<void>("install_update");

export const championIcon = (version: string, slug: string) => `${DDRAGON}/${version}/img/champion/${slug}.png`;
export const spellIcon = (version: string, file: string) => `${DDRAGON}/${version}/img/spell/${file}`;
export const passiveIcon = (version: string, file: string) => `${DDRAGON}/${version}/img/passive/${file}`;
export const itemIcon = (version: string, id: number) => `${DDRAGON}/${version}/img/item/${id}.png`;
export const runeIcon = (path: string) => `${DDRAGON}/img/${path}`;

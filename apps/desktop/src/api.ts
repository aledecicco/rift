import { invoke } from "@tauri-apps/api/core";
import type { Catalog, ChampionDetail, RankFilter, StatsResponse } from "./types";

const DDRAGON = "https://ddragon.leagueoflegends.com/cdn";

export const fetchCatalog = () => invoke<Catalog>("catalog");
export const fetchChampion = (slug: string) => invoke<ChampionDetail>("champion", { slug });
export const fetchStats = (rank: RankFilter) => invoke<StatsResponse>("stats", { rank });

export const checkUpdate = () => invoke<string | null>("check_update");
export const installUpdate = () => invoke<void>("install_update");

export const championIcon = (version: string, slug: string) => `${DDRAGON}/${version}/img/champion/${slug}.png`;
export const spellIcon = (version: string, file: string) => `${DDRAGON}/${version}/img/spell/${file}`;
export const passiveIcon = (version: string, file: string) => `${DDRAGON}/${version}/img/passive/${file}`;

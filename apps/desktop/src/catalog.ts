import type { Catalog } from "./types";

export const championById = (catalog: Catalog, id: number | null | undefined) =>
  catalog.champions.find((c) => c.id === id);

export const championBySlug = (catalog: Catalog, slug: string | null | undefined) =>
  catalog.champions.find((c) => c.slug === slug);

/** A champion's name by its slug; the slug itself for one this patch lacks. */
export const championName = (catalog: Catalog, slug: string) => championBySlug(catalog, slug)?.name ?? slug;

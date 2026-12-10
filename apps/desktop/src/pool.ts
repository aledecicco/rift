import { percent, ROLE_LABEL, winInterval } from "./tier";
import type { Catalog, ChampionSummary, GameRecord, Role, StatsSnapshot } from "./types";

/** Games in the main role before the doctor says anything. */
export const MIN_ROLE_GAMES = 10;
/** Games on a champion, in the main role, that make it part of the pool. */
export const POOL_GAMES = 3;
/** A pool smaller than this is one ban away from trouble. */
export const DEPTH = 3;
/** Ban rate from which a pool champion needs a backup. */
export const BAN_RATE = 0.15;
/** Games on a champion before its result is compared with the rest of the pool. */
export const WEAK_GAMES = 10;
/** How far below the pool's other champions a champion must win to be called out. */
export const WEAK_GAP = 0.1;
/** Games a suggestion needs in the snapshot, in the role, to be trusted. */
export const SUGGEST_GAMES = 100;

export interface PoolAdvice {
  role: Role;
  /** Data Dragon ids, most played first. */
  pool: string[];
  notes: string[];
  suggestion: { slug: string; reason: string } | null;
}

const magical = (c: ChampionSummary) => c.ratings.magic > c.ratings.attack;

/**
 * The player's main role and second role, from the roles of their recorded games: the most played
 * first. Fewer when they played fewer roles.
 */
export function mainRoles(newestFirst: GameRecord[]): Role[] {
  const count = new Map<Role, number>();
  for (const g of newestFirst) if (g.role) count.set(g.role, (count.get(g.role) ?? 0) + 1);
  // Counted newest first, so of two roles played as often the one played last stays ahead.
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([role]) => role);
}

/**
 * What the player's champion pool lacks in their main role, from their own games and this patch's
 * numbers, and one champion that would fill the gap.
 */
export function poolDoctor(newestFirst: GameRecord[], catalog: Catalog, snapshot: StatsSnapshot): PoolAdvice | null {
  const role = mainRoles(newestFirst)[0];
  const games = newestFirst.filter((g) => g.role === role);
  if (!role || games.length < MIN_ROLE_GAMES) return null;

  const bySlug = new Map(catalog.champions.map((c) => [c.slug, c]));
  const played = new Map<string, GameRecord[]>();
  for (const g of games) played.set(g.champion, [...(played.get(g.champion) ?? []), g]);
  const pool = [...played]
    .filter(([, gs]) => gs.length >= POOL_GAMES)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([slug]) => slug);
  const champions = pool.flatMap((slug) => bySlug.get(slug) ?? []);
  const label = ROLE_LABEL[role];
  const notes: string[] = [];

  if (pool.length < DEPTH) {
    notes.push(
      `${pool.length === 0 ? "No champion" : pool.length === 1 ? "One champion" : "Two champions"} in your ${label} pool. One ban or counter pick leaves you on something you rarely play.`,
    );
  }
  for (const c of champions) {
    const banned = snapshot.bans.find(([id]) => id === c.id)?.[1] ?? 0;
    const rate = snapshot.total_matches > 0 ? banned / snapshot.total_matches : 0;
    if (rate >= BAN_RATE) notes.push(`${c.name} is banned in ${percent(rate)} of games. Keep a second pick ready.`);
  }
  const allMagic = champions.length >= 2 && champions.every(magical);
  const allPhysical = champions.length >= 2 && champions.every((c) => !magical(c));
  if (allMagic || allPhysical) {
    notes.push(
      `All your ${label} champions deal mostly ${allMagic ? "magic" : "physical"} damage. A ${allMagic ? "physical" : "magic"} pick helps when your team leans the same way.`,
    );
  }
  for (const c of champions) {
    const mine = played.get(c.slug) ?? [];
    const rest = games.filter((g) => g.champion !== c.slug && g.won !== null);
    const known = mine.filter((g) => g.won !== null);
    if (known.length < WEAK_GAMES || rest.length < WEAK_GAMES) continue;
    const rate = known.filter((g) => g.won).length / known.length;
    const others = rest.filter((g) => g.won).length / rest.length;
    if (rate <= others - WEAK_GAP) {
      notes.push(`You win ${percent(rate)} on ${c.name}, against ${percent(others)} on your other ${label} champions.`);
    }
  }

  return { role, pool, notes, suggestion: suggest(champions, role, snapshot, catalog, allMagic || allPhysical) };
}

/** A champion of the same class as the player's main one, of the other damage type when the pool lacks it. */
function suggest(
  champions: ChampionSummary[],
  role: Role,
  snapshot: StatsSnapshot,
  catalog: Catalog,
  oneDamageType: boolean,
): { slug: string; reason: string } | null {
  const main = champions[0];
  const kind = main?.tags[0];
  if (!main || !kind) return null;
  const inPool = new Set(champions.map((c) => c.id));
  // A suggestion banned as often as the problem it solves solves nothing.
  const banRate = (id: number) =>
    snapshot.total_matches > 0 ? (snapshot.bans.find(([b]) => b === id)?.[1] ?? 0) / snapshot.total_matches : 0;
  const ranked = (sameClass: boolean) =>
    snapshot.rows
      .filter(
        (r) => r.role === role && r.games >= SUGGEST_GAMES && !inPool.has(r.champion) && banRate(r.champion) < BAN_RATE,
      )
      .flatMap((r) => {
        const c = catalog.champions.find((x) => x.id === r.champion);
        if (!c || (sameClass && !c.tags.includes(kind)) || (oneDamageType && magical(c) === magical(main))) return [];
        return [{ c, row: r, low: winInterval(r.wins, r.games)[0], sameClass }];
      })
      .sort((a, b) => b.low - a.low);
  // Without one of the same class that fills the gap, the gap matters more than the class.
  const candidates = ranked(true).length > 0 || !oneDamageType ? ranked(true) : ranked(false);
  const best = candidates[0];
  if (!best) return null;
  const fills = oneDamageType ? `, deals ${magical(best.c) ? "magic" : "physical"} damage` : "";
  const like = best.sameClass
    ? `${/^[aeiou]/i.test(kind) ? "An" : "A"} ${kind.toLowerCase()} like ${main.name}${fills}`
    : `Deals ${magical(best.c) ? "magic" : "physical"} damage`;
  return {
    slug: best.c.slug,
    reason: `${like}, and wins ${percent(best.row.wins / best.row.games)} as ${ROLE_LABEL[role]} this patch.`,
  };
}

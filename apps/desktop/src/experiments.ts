import { readOwn, writeOwn } from "./own";
import type { Ability, BuildView, ChampionId, OwnGame, PlayerTimeline, Role } from "./types";

const STORE_KEY = "crit.experiments";
/** Points that max a basic ability. */
const MAXED = 5;
const ABILITY: Record<number, Ability> = { 1: "Q", 2: "W", 3: "E", 4: "R" };

/**
 * A change the player commits to on one champion, followed game by game: which items in which
 * order, which basic ability to max first and second, and which keystone.
 */
export interface Experiment {
  id: string;
  champion: ChampionId;
  role: Role;
  /** Unix milliseconds; games from then on count. */
  started: number;
  /** In the order they are to be bought. */
  items: { id: number; name: string }[];
  /** The basic abilities in the order they are to be maxed, e.g. ["Q", "E", "W"]. */
  maxOrder: Ability[];
  keystone: { id: number; name: string } | null;
}

export type Deviation =
  | { kind: "missing"; item: string }
  | { kind: "order"; item: string; before: string }
  | { kind: "skills"; got: Ability[] }
  | { kind: "keystone"; got: number | null };

export const DEVIATION_TEXT = (d: Deviation, keystone: string): string => {
  switch (d.kind) {
    case "missing":
      return `never bought ${d.item}`;
    case "order":
      return `bought ${d.item} before ${d.before}`;
    case "skills":
      return `maxed ${d.got.join(" then ")}`;
    case "keystone":
      return `ran a keystone other than ${keystone}`;
  }
};

/** The basic abilities in the order the game's skill points maxed them. */
export function maxOrderOf(t: PlayerTimeline): Ability[] {
  const points = new Map<number, number>();
  const order: Ability[] = [];
  for (const e of t.events) {
    if (e.kind !== "skill" || e.slot === 4) continue;
    const n = (points.get(e.slot) ?? 0) + 1;
    points.set(e.slot, n);
    const ability = ABILITY[e.slot];
    if (n === MAXED && ability) order.push(ability);
  }
  return order;
}

/** How a game strayed from the plan; empty when it followed it. Only what the game got to counts. */
export function deviations(exp: Experiment, t: PlayerTimeline): Deviation[] {
  const found: Deviation[] = [];
  const firstBought = new Map<number, number>();
  for (const e of t.events) if (e.kind === "bought" && !firstBought.has(e.item)) firstBought.set(e.item, e.at);
  for (const item of exp.items) if (!firstBought.has(item.id)) found.push({ kind: "missing", item: item.name });
  exp.items.forEach((item, i) => {
    const later = exp.items[i + 1];
    const [a, b] = [firstBought.get(item.id), later ? firstBought.get(later.id) : undefined];
    if (later && a !== undefined && b !== undefined && b < a)
      found.push({ kind: "order", item: later.name, before: item.name });
  });
  const maxed = maxOrderOf(t);
  const planned = exp.maxOrder.slice(0, maxed.length);
  if (maxed.some((a, i) => a !== planned[i])) found.push({ kind: "skills", got: maxed });
  if (exp.keystone && t.runes[0] !== exp.keystone.id) found.push({ kind: "keystone", got: t.runes[0] ?? null });
  return found;
}

export interface Tally {
  games: number;
  wins: number;
}

export interface ExperimentReport {
  /** Games since the start that followed the plan. */
  followed: Tally;
  /** Games since the start that strayed, each with how. */
  strayed: { game: OwnGame; how: Deviation[] }[];
  /** Games on the champion in the role before the experiment: what it is measured against. */
  baseline: Tally;
}

const tally = (games: OwnGame[]): Tally => ({ games: games.length, wins: games.filter((g) => g.timeline.win).length });

export function report(exp: Experiment, games: OwnGame[]): ExperimentReport {
  const mine = games.filter((g) => g.timeline.champion === exp.champion && g.timeline.role === exp.role);
  const during = mine
    .filter((g) => g.ended_at >= exp.started)
    .map((game) => ({ game, how: deviations(exp, game.timeline) }));
  return {
    followed: tally(during.filter((d) => d.how.length === 0).map((d) => d.game)),
    strayed: during.filter((d) => d.how.length > 0),
    baseline: tally(mine.filter((g) => g.ended_at < exp.started)),
  };
}

/** An experiment from this patch's build for the champion: its core items, skill order and keystone. */
export function fromBuild(champion: ChampionId, build: BuildView, now: number): Experiment {
  const counts = new Map<Ability, number>();
  const maxOrder: Ability[] = [];
  for (const ability of build.skill_order) {
    if (ability === "R") continue;
    const n = (counts.get(ability) ?? 0) + 1;
    counts.set(ability, n);
    if (n === MAXED) maxOrder.push(ability);
  }
  const keystoneId = build.page.perks[0];
  const keystone = build.primary.runes.find((r) => r.id === keystoneId);
  return {
    id: `${champion}-${build.role}-${now}`,
    champion,
    role: build.role,
    started: now,
    items: build.core_items.slice(0, 3).map((i) => ({ id: i.id, name: i.name })),
    maxOrder,
    keystone: keystone ? { id: keystone.id, name: keystone.name } : null,
  };
}

export function loadExperiments(): Experiment[] {
  try {
    const saved = JSON.parse(readOwn(STORE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export const saveExperiments = (all: Experiment[]) => writeOwn(STORE_KEY, JSON.stringify(all));

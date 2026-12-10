import type { Item, LiveTrack, LiveView, Moment, Objective } from "./types";

/** Whose moment a line of the timeline is: the player's side, the enemy's, or an item. */
export type Tone = "ours" | "theirs" | "item";

/** What a line of the timeline shows beside its words. */
export type Mark =
  | { kind: "champion"; slug: string }
  | { kind: "item"; item: Item }
  | { kind: "objective"; objective: Objective }
  | { kind: "executed" };

/** One line of the live timeline. */
export interface Entry {
  /** Stable while the game runs, so a line stays put as newer ones come in above it. */
  key: string;
  at: number;
  tone: Tone;
  mark: Mark;
  text: string;
  /** Short calls beside the words: a multikill, an ace, a steal. */
  calls: string[];
}

const MULTIKILL: Record<number, string> = { 2: "Double kill", 3: "Triple kill", 4: "Quadra kill", 5: "Penta kill" };

/** What was taken, as the timeline names it after Took or Lost. */
const TAKEN: Record<Objective, (count: number) => string> = {
  tower: () => "a tower",
  inhibitor: () => "an inhibitor",
  voidgrub: (count) => (count > 1 ? `${count} voidgrubs` : "a voidgrub"),
  herald: () => "the Herald",
  baron: () => "Baron",
  cloud_dragon: () => "Cloud Dragon",
  infernal_dragon: () => "Infernal Dragon",
  ocean_dragon: () => "Ocean Dragon",
  mountain_dragon: () => "Mountain Dragon",
  hextech_dragon: () => "Hextech Dragon",
  chemtech_dragon: () => "Chemtech Dragon",
  elder_dragon: () => "Elder Dragon",
  dragon: () => "a dragon",
};

/** The glyph each objective takes: structures their own, every epic monster one. */
export const OBJECTIVE_ICON: Record<Objective, "tower" | "inhibitor" | "monster"> = {
  tower: "tower",
  inhibitor: "inhibitor",
  voidgrub: "monster",
  herald: "monster",
  baron: "monster",
  cloud_dragon: "monster",
  infernal_dragon: "monster",
  ocean_dragon: "monster",
  mountain_dragon: "monster",
  hextech_dragon: "monster",
  chemtech_dragon: "monster",
  elder_dragon: "monster",
  dragon: "monster",
};

/** One line of the kill feed as a line of the timeline. */
function fromFeed(m: Moment, name: (slug: string) => string): Entry {
  if (m.kind === "objective") {
    return {
      key: `${m.objective} ${m.at} ${m.ours}`,
      at: m.at,
      tone: m.ours ? "ours" : "theirs",
      mark: { kind: "objective", objective: m.objective },
      text: `${m.ours ? "Took" : "Lost"} ${TAKEN[m.objective](m.count)}`,
      calls: m.stolen ? ["Stolen"] : [],
    };
  }
  const multikill = m.kind === "kill" ? MULTIKILL[m.streak] : undefined;
  return {
    key: `${m.kind} ${m.at} ${m.victim}`,
    at: m.at,
    tone: "ours",
    mark: { kind: "champion", slug: m.victim },
    text: m.kind === "kill" ? `Killed ${name(m.victim)}` : `Assist on ${name(m.victim)}`,
    calls: [...(multikill ? [multikill] : []), ...(m.kind === "kill" && m.ace ? ["Ace"] : [])],
  };
}

/**
 * The game so far as one timeline, newest first: the player's kills, assists and deaths, every
 * objective with the side that took it, and each item they finished. Lines of the same second come
 * latest first too.
 */
export function timeline(view: LiveView, name: (slug: string) => string): Entry[] {
  const feed = view.feed.map((m) => fromFeed(m, name));
  const deaths = view.deaths.map(
    (d): Entry => ({
      key: `death ${d.at}`,
      at: d.at,
      tone: "theirs",
      mark: d.killer ? { kind: "champion", slug: d.killer } : { kind: "executed" },
      text: d.killer ? `Killed by ${name(d.killer)}` : "Executed",
      calls: d.enemies >= 2 ? [`${d.enemies} on you`] : [],
    }),
  );
  const built = view.built.map(
    (b): Entry => ({
      key: `built ${b.at} ${b.item.id}`,
      at: b.at,
      tone: "item",
      mark: { kind: "item", item: b.item },
      text: `Built ${b.item.name}`,
      calls: [],
    }),
  );
  return [...feed, ...deaths, ...built]
    .map((e, order) => ({ e, order }))
    .toSorted((a, b) => b.e.at - a.e.at || b.order - a.order)
    .map(({ e }) => e);
}

/** A number now against the middle of players now, when the benchmark reaches this moment. */
export interface Against {
  you: number;
  usual: number | null;
  standing: LiveTrack["standing"];
}

/** Where a track stands now; null before its first minute. */
export function against(track: LiveTrack): Against | null {
  const now = track.you.at(-1);
  if (!now) return null;
  const usual = track.usual.at(-1);
  return { you: now.value, usual: usual?.at === now.at ? usual.value : null, standing: track.standing };
}

/**
 * Both lines of a track as SVG polyline points in a `width` by `height` box, time along and the
 * number up from zero, both on one scale so they compare.
 */
export function lines(track: LiveTrack, width: number, height: number): { you: string; usual: string } {
  const end = Math.max(1, track.you.at(-1)?.at ?? 1);
  const top = Math.max(1, ...track.you.map((p) => p.value), ...track.usual.map((p) => p.value));
  const points = (line: LiveTrack["you"]) =>
    line.map((p) => `${((p.at / end) * width).toFixed(1)},${(height - (p.value / top) * height).toFixed(1)}`).join(" ");
  return { you: points(track.you), usual: points(track.usual) };
}

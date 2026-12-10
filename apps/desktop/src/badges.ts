import type { Badge, BadgeRarity, OwnGame } from "./types";

/** How often the player earned one badge, and their runs of games in a row with it. */
export type Tally = {
  badge: Badge;
  games: number;
  /** Games in a row up to the latest one. */
  streak: number;
  best: number;
};

/** Each game's badges, by when it ended. */
export const badgesByGame = (games: OwnGame[]) => new Map(games.map((g) => [g.ended_at, g.timeline.badges ?? []]));

/** Every badge the player earned, most often first. `games` is oldest first. */
export function tally(games: OwnGame[]): Tally[] {
  const found = new Map<string, Tally>();
  for (const game of games) {
    const earned = new Set((game.timeline.badges ?? []).map((b) => b.id));
    for (const badge of game.timeline.badges ?? []) {
      if (!found.has(badge.id)) found.set(badge.id, { badge, games: 0, streak: 0, best: 0 });
    }
    for (const t of found.values()) {
      if (earned.has(t.badge.id)) {
        t.games += 1;
        t.streak += 1;
        t.best = Math.max(t.best, t.streak);
      } else {
        t.streak = 0;
      }
    }
  }
  return [...found.values()].sort((a, b) => b.games - a.games || b.best - a.best);
}

/** How rare a badge is in ranked games, from the most often earned to the least. */
export type Tier = "common" | "rare" | "epic" | "legendary";

/** A badge's rarity: its tier, the share of games that earn it, and how often in words. */
export type Rarity = { badge: Badge; tier: Tier; share: number; text: string };

/**
 * The most games each tier takes to earn its badge once, read against how much a player plays:
 * about 10 games is a week, 50 a month, 500 a season. Legendary is rarer than once a season.
 */
const TIERS = [
  ["common", 10],
  ["rare", 50],
  ["epic", 500],
] as const;

/** With fewer games read than this, a badge's count is mostly chance, so it shows no rarity. */
export const FEWEST_GAMES = 1_000;

const count = (n: number) => n.toLocaleString("en-US");

/** One badge's rarity. The tier follows the number shown, so "1 in 50 games" is rare and "1 in 51" epic. */
function rarity({ badge, games, of }: BadgeRarity): Rarity {
  const share = games / of;
  if (games === 0) return { badge, tier: "legendary", share, text: `None in ${count(of)} games` };
  // One in this many games, to two figures: 1 in 1,300 rather than 1 in 1,337.
  const every = Number(Math.round(of / games).toPrecision(2));
  const tier = TIERS.find(([, most]) => every <= most)?.[0] ?? "legendary";
  // "1 in 2" would stand for anything from 40% to 67%, so most games read as a percentage.
  const text = every < 3 ? `${Math.round(share * 100)}% of games` : `1 in ${count(every)} games`;
  return { badge, tier, share, text };
}

/** Each badge's rarity by id; none for badges the server read too few games to rank. */
export const rarities = (found: BadgeRarity[]) =>
  new Map(found.filter((r) => r.of >= FEWEST_GAMES).map((r) => [r.badge.id, rarity(r)]));

/** The badges the player has yet to earn, by tier, the most often earned first. */
export function toEarn(ranked: Map<string, Rarity>, earned: Tally[]): [Tier, Rarity[]][] {
  const owned = new Set(earned.map((t) => t.badge.id));
  const left = [...ranked.values()].filter((r) => !owned.has(r.badge.id)).toSorted((a, b) => b.share - a.share);
  return [...Map.groupBy(left, (r) => r.tier)];
}

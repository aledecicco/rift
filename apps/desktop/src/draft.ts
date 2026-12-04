import type { ChampionId, ChampSelect, Matchup, Matchups, Role, StatsSnapshot } from "./types";

/** Suggestions shown at once: a choice, never a single forced pick. */
export const SUGGESTIONS = 3;
/** A champion needs this many games in the role to be suggested for it. */
export const MIN_ROLE_GAMES = 100;
/**
 * How many games of the champion's overall win rate a matchup is blended with, so a matchup
 * seen a few dozen times moves the estimate a little and one seen thousands of times decides it.
 */
export const MATCHUP_WEIGHT = 40;

export interface Suggestion {
  champion: ChampionId;
  /** The win rate expected in this game, which ranks the suggestions. */
  estimate: number;
  /** The champion's record in the role this patch. */
  games: number;
  wins: number;
  /** The record against the likely lane opponent, when there is one. */
  matchup: Matchup | null;
  /** 0 for the champion the player played most recently. */
  recency: number;
}

/** The role the player was assigned. `null` in modes without roles. */
export const myRole = (select: ChampSelect): Role | null => select.allies.find((p) => p.is_me)?.position ?? null;

/** Champions nobody else can be suggested: banned, or picked by anyone but the player. */
export function unavailable(select: ChampSelect): Set<ChampionId> {
  const picked = [...select.allies.filter((p) => !p.is_me), ...select.enemies].flatMap((p) =>
    p.champion === null ? [] : [p.champion],
  );
  return new Set([...select.ally_bans, ...select.enemy_bans, ...picked]);
}

/** The role a champion is played in most this patch. */
export function mainRole(snapshot: StatsSnapshot, champion: ChampionId): Role | null {
  const rows = snapshot.rows.filter((r) => r.champion === champion);
  return (
    rows.reduce<(typeof rows)[number] | null>((best, r) => (best && best.games >= r.games ? best : r), null)?.role ??
    null
  );
}

/**
 * The enemy most likely to lane against the player. Ranked hides enemy roles, so each enemy
 * pick is placed in the role it is played in most, and among several in the player's role the
 * most played there wins.
 */
export function likelyOpponent(select: ChampSelect, role: Role, snapshot: StatsSnapshot): ChampionId | null {
  const games = (champion: ChampionId) =>
    snapshot.rows.find((r) => r.champion === champion && r.role === role)?.games ?? 0;
  const candidates = select.enemies.flatMap((p) => {
    if (p.champion === null) return [];
    const position = p.position ?? mainRole(snapshot, p.champion);
    return position === role ? [p.champion] : [];
  });
  return candidates.sort((a, b) => games(b) - games(a))[0] ?? null;
}

/** Up to three picks from the player's own pool, best expected result first. */
export function suggest(
  select: ChampSelect,
  pool: ChampionId[],
  snapshot: StatsSnapshot,
  matchups: Map<ChampionId, Matchups>,
): Suggestion[] {
  const role = myRole(select);
  if (role === null) return [];
  const blocked = unavailable(select);
  const opponent = likelyOpponent(select, role, snapshot);
  return pool
    .flatMap((champion, recency) => {
      const row = snapshot.rows.find((r) => r.champion === champion && r.role === role);
      if (blocked.has(champion) || !row || row.games < MIN_ROLE_GAMES) return [];
      const overall = row.wins / row.games;
      const matchup = matchups.get(champion)?.opponents.find((m) => m.opponent === opponent) ?? null;
      const estimate = matchup ? (matchup.wins + MATCHUP_WEIGHT * overall) / (matchup.games + MATCHUP_WEIGHT) : overall;
      return [{ champion, estimate, games: row.games, wins: row.wins, matchup, recency }];
    })
    .sort((a, b) => b.estimate - a.estimate || a.recency - b.recency)
    .slice(0, SUGGESTIONS);
}

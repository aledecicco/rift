import { winInterval } from "./tier";
import type { ChampionId, ChampSelect, Matchup, Matchups, Role, StatsSnapshot } from "./types";

/** Suggestions shown at once: a choice, never a single forced pick. */
export const SUGGESTIONS = 3;
/** A champion's win rate in a role is shown, and ranks it, once it rests on this many games there. */
export const MIN_ROLE_GAMES = 100;
/**
 * How many games of the champion's overall win rate a matchup is blended with, so a matchup
 * seen a few dozen times moves the estimate a little and one seen thousands of times decides it.
 */
export const MATCHUP_WEIGHT = 40;

export interface Suggestion {
  champion: ChampionId;
  /**
   * The win rate expected in this game, which ranks the suggestions. `null` when the patch has too
   * few games of the champion in the role to give one: the pick is still suggested, without a number.
   */
  estimate: number | null;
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

/**
 * Up to three picks from the player's own pool, best expected result first. A champion without
 * enough games this patch for a win rate still counts when the role is its main one or the player
 * has played it there (`played`), after the ones with a number, most recently played first.
 */
export function suggest(
  select: ChampSelect,
  pool: ChampionId[],
  snapshot: StatsSnapshot,
  matchups: Map<ChampionId, Matchups>,
  played: ReadonlySet<ChampionId> = new Set(),
): Suggestion[] {
  const role = myRole(select);
  if (role === null) return [];
  const blocked = unavailable(select);
  const opponent = likelyOpponent(select, role, snapshot);
  return pool
    .flatMap((champion, recency): Suggestion[] => {
      if (blocked.has(champion)) return [];
      const row = snapshot.rows.find((r) => r.champion === champion && r.role === role);
      if (!row || row.games < MIN_ROLE_GAMES) {
        const here = played.has(champion) || (row !== undefined && mainRole(snapshot, champion) === role);
        return here ? [{ champion, estimate: null, games: 0, wins: 0, matchup: null, recency }] : [];
      }
      const overall = row.wins / row.games;
      const matchup = matchups.get(champion)?.opponents.find((m) => m.opponent === opponent) ?? null;
      const estimate = matchup ? (matchup.wins + MATCHUP_WEIGHT * overall) / (matchup.games + MATCHUP_WEIGHT) : overall;
      return [{ champion, estimate, games: row.games, wins: row.wins, matchup, recency }];
    })
    .sort((a, b) => (b.estimate ?? -1) - (a.estimate ?? -1) || a.recency - b.recency)
    .slice(0, SUGGESTIONS);
}

/** A champion seen in fewer than this share of games is rarely worth a ban, however strong. */
export const BAN_MIN_PICK_RATE = 0.01;

/**
 * Up to three bans for the player's lane: the champions with the best proven win rate there this
 * patch (the low end of the interval, so a small sample does not win), among those played often
 * enough to meet. When the patch has too few games to prove three, the lane's most banned champions
 * fill the rest. Leaves out what is banned, picked or hovered, and what teammates plan to play.
 */
export function banSuggestions(select: ChampSelect, snapshot: StatsSnapshot): ChampionId[] {
  const role = myRole(select);
  if (role === null) return [];
  const taken = new Set([
    ...unavailable(select),
    ...select.allies.flatMap((p) => [p.champion, p.banning]),
    ...select.enemies.map((p) => p.banning),
  ]);
  const lane = snapshot.rows.filter((r) => r.role === role && !taken.has(r.champion));
  const proven = lane
    .filter((r) => r.games >= MIN_ROLE_GAMES && r.games / snapshot.total_matches >= BAN_MIN_PICK_RATE)
    .map((r) => ({ champion: r.champion, low: winInterval(r.wins, r.games)[0] }))
    .sort((a, b) => b.low - a.low)
    .map((r) => r.champion);
  const banned = new Map(snapshot.bans);
  const times = (champion: ChampionId) => banned.get(champion) ?? 0;
  const popular = lane
    .map((r) => r.champion)
    .filter((c) => !proven.includes(c) && times(c) > 0 && mainRole(snapshot, c) === role)
    .sort((a, b) => times(b) - times(a));
  return [...proven, ...popular].slice(0, SUGGESTIONS);
}

/** The champion the player has selected but not locked, and the one a ban last took from them. */
export interface Selection {
  selected: ChampionId | null;
  banned: ChampionId | null;
}

/**
 * Follows the player's selection through champion select, one update after the other: when a ban
 * lands on the champion they had planned or hovered, it becomes `banned` until they select another.
 */
export function followSelection(before: Selection | undefined, select: ChampSelect): Selection {
  const bans = [...select.ally_bans, ...select.enemy_bans];
  const me = select.allies.find((p) => p.is_me);
  const now = me && me.pick !== "locked" ? me.champion : null;
  const taken = before?.selected != null && bans.includes(before.selected) ? before.selected : null;
  const banned = taken ?? before?.banned ?? null;
  // The client may keep showing the banned champion as the player's; only a new one replaces it.
  if (banned !== null && (now === null || now === banned) && me?.pick !== "locked") return { selected: null, banned };
  return { selected: now !== null && !bans.includes(now) ? now : null, banned: null };
}

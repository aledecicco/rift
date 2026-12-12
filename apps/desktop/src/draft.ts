import { winInterval } from "./tier";
import type { ChampionId, ChampSelect, Matchups, Role, StatsSnapshot } from "./types";

/** Suggestions shown at once: a choice, never a single forced pick. */
export const SUGGESTIONS = 3;
/** A champion's win rate in a role is shown, and ranks it, once it rests on this many games there. */
export const MIN_ROLE_GAMES = 100;
/**
 * How many games of the champion's overall win rate a matchup is blended with, so a matchup
 * seen a few dozen times moves the estimate a little and one seen thousands of times decides it.
 */
export const MATCHUP_WEIGHT = 40;
/**
 * The same for a champion on the team or an enemy in another lane: they change less of a game
 * than the lane opponent does, so it takes more games before they move the estimate.
 */
export const PAIR_WEIGHT = 200;
/** A record with a teammate or against an enemy is told as a reason once it rests on this many games. */
export const MIN_PAIR_GAMES = 100;
/** How far above the champion's usual win rate a record must lift the estimate to be the reason for a pick. */
export const REASON_EDGE = 0.01;

/** A record in games with or against one other champion. */
export interface Versus {
  champion: ChampionId;
  games: number;
  wins: number;
}

/**
 * Why a pick is suggested, with the record behind it: against the likely lane opponent, against
 * an enemy in another lane, with a teammate, or the champion's own record in the role.
 */
export type PickReason =
  | ({ kind: "lane" | "counter" | "synergy" } & Versus)
  | { kind: "role"; games: number; wins: number };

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
  /**
   * What lifts the pick the most in this draft, when a record does by `REASON_EDGE`; else the
   * record against the likely lane opponent, else in the role. `null` without a number.
   */
  reason: PickReason | null;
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
 * Up to three picks from the player's own pool, best expected result first. A pick starts from
 * the champion's win rate in the role, and each record the draft gives moves it: against the likely
 * lane opponent, against each other enemy, and with each teammate, a record on few games moving it
 * less. A champion without enough games this patch for a win rate still counts when the role is its
 * main one or the player has played it there (`played`), after the ones with a number, most
 * recently played first.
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
        return here ? [{ champion, estimate: null, games: 0, wins: 0, reason: null, recency }] : [];
      }
      const overall = row.wins / row.games;
      const records = matchups.get(champion);
      /** How far a record moves the estimate, blended with `weight` games of the usual win rate. */
      const lift = (r: { games: number; wins: number }, weight: number) =>
        (r.wins + weight * overall) / (r.games + weight) - overall;
      const lane = records?.opponents.find((m) => m.opponent === opponent);
      const inLane: PickReason | null = lane
        ? { kind: "lane", champion: lane.opponent, games: lane.games, wins: lane.wins }
        : null;
      const found: { reason: PickReason; lift: number; told: boolean }[] = [];
      if (lane && inLane) found.push({ reason: inLane, lift: lift(lane, MATCHUP_WEIGHT), told: true });
      const pairs = (kind: "counter" | "synergy", all: Versus[] | undefined, shown: (ChampionId | null)[]) => {
        for (const id of shown) {
          const pair = id === null ? undefined : all?.find((p) => p.champion === id);
          if (!pair || pair.games === 0) continue;
          found.push({ reason: { kind, ...pair }, lift: lift(pair, PAIR_WEIGHT), told: pair.games >= MIN_PAIR_GAMES });
        }
      };
      pairs(
        "counter",
        records?.enemies,
        // The lane opponent counts once, by the record in lane.
        select.enemies.map((p) => (lane && p.champion === opponent ? null : p.champion)),
      );
      pairs(
        "synergy",
        records?.allies,
        select.allies.filter((p) => !p.is_me).map((p) => p.champion),
      );
      const estimate = overall + found.reduce((sum, f) => sum + f.lift, 0);
      const best = found.filter((f) => f.told && f.lift >= REASON_EDGE).sort((a, b) => b.lift - a.lift)[0];
      const reason = best?.reason ?? inLane ?? { kind: "role", games: row.games, wins: row.wins };
      return [{ champion, estimate, games: row.games, wins: row.wins, reason, recency }];
    })
    .sort((a, b) => (b.estimate ?? -1) - (a.estimate ?? -1) || a.recency - b.recency)
    .slice(0, SUGGESTIONS);
}

/** A champion seen in fewer than this share of games is rarely worth a ban, however strong. */
export const BAN_MIN_PICK_RATE = 0.01;

/** A champion is the player's usual ban once they banned it this many times lately. */
export const USUAL_BAN_TIMES = 2;
/** A lane opponent is worth a ban once the player lost to it this many times, and more often than they beat it. */
export const LOSING_GAMES = 2;

/** A lane opponent is worth a ban when the champion the player plans wins this much less against it than usual. */
export const COUNTER_GAP = 0.02;
/** Counters to the planned champion named at once, so the lane's own numbers keep a place. */
export const COUNTERS = 2;

/**
 * Why a ban is suggested: the player's own habit, their own record against it, the record of the
 * champion they plan to play against it in lane, or the lane's numbers.
 */
export type BanReason =
  | { kind: "usual"; times: number }
  | { kind: "record"; wins: number; losses: number }
  | { kind: "counter"; mine: ChampionId; games: number; wins: number }
  | { kind: "lane" };

export interface Ban {
  champion: ChampionId;
  reason: BanReason;
}

/** What the player's own games say about bans. */
export interface OwnBans {
  /** The champions they banned lately, oldest first. */
  banned: ChampionId[];
  /** Their finished games in this lane, by the lane opponent's champion. */
  against: { champion: ChampionId; won: boolean }[];
}

/**
 * Up to three bans, the player's own first: the champions they ban most lately, then the lane
 * opponents they lose to more than they beat, most lost to first. Then, once they show the champion
 * they plan to play, up to two lane opponents it wins the least against this patch (`planned`, its
 * records in lane), each on `MIN_PAIR_GAMES` and `COUNTER_GAP` under its usual win rate. The lane's numbers fill the rest:
 * the champions with the best proven win rate there this patch (the low end of the interval, so a
 * small sample does not win), among those played often enough to meet, then the lane's most banned
 * champions while the patch has too few games to prove three. Leaves out what is banned or picked,
 * what teammates hover to ban, and what the team plans to play. The ban the player hovers themself
 * stays: it is most often their usual one, and hovering it is no reason to stop naming it.
 */
export function banSuggestions(
  select: ChampSelect,
  snapshot: StatsSnapshot,
  own: OwnBans = { banned: [], against: [] },
  planned: Matchups | null = null,
): Ban[] {
  const role = myRole(select);
  if (role === null) return [];
  const taken = new Set([
    ...unavailable(select),
    ...select.allies.flatMap((p) => [p.champion, p.is_me ? null : p.banning]),
    ...select.enemies.map((p) => p.banning),
  ]);
  const times = new Map<ChampionId, number>();
  for (const champion of own.banned) times.set(champion, (times.get(champion) ?? 0) + 1);
  const usual: Ban[] = [...times]
    .filter(([, n]) => n >= USUAL_BAN_TIMES)
    // The most banned first, and of two banned as often, the one banned last.
    .sort(([a, n], [b, m]) => m - n || own.banned.lastIndexOf(b) - own.banned.lastIndexOf(a))
    .map(([champion, n]): Ban => ({ champion, reason: { kind: "usual", times: n } }));
  const records = new Map<ChampionId, { wins: number; losses: number }>();
  for (const game of own.against) {
    const record = records.get(game.champion) ?? { wins: 0, losses: 0 };
    records.set(game.champion, {
      wins: record.wins + Number(game.won),
      losses: record.losses + Number(!game.won),
    });
  }
  const losing: Ban[] = [...records]
    .filter(([, r]) => r.losses >= LOSING_GAMES && r.losses > r.wins)
    .sort(([, a], [, b]) => b.losses - b.wins - (a.losses - a.wins) || b.losses - a.losses)
    .map(([champion, r]): Ban => ({ champion, reason: { kind: "record", ...r } }));
  const mine = select.allies.find((p) => p.is_me)?.champion ?? null;
  const usualRate = snapshot.rows.find((r) => r.champion === mine && r.role === role);
  const counters: Ban[] =
    planned && mine !== null && planned.champion === mine && usualRate && usualRate.games >= MIN_ROLE_GAMES
      ? planned.opponents
          .filter(
            (m) => m.games >= MIN_PAIR_GAMES && m.wins / m.games <= usualRate.wins / usualRate.games - COUNTER_GAP,
          )
          .sort((a, b) => a.wins / a.games - b.wins / b.games)
          .slice(0, COUNTERS)
          .map((m): Ban => ({ champion: m.opponent, reason: { kind: "counter", mine, games: m.games, wins: m.wins } }))
      : [];
  const lane = snapshot.rows.filter((r) => r.role === role && !taken.has(r.champion));
  const proven = lane
    .filter((r) => r.games >= MIN_ROLE_GAMES && r.games / snapshot.total_matches >= BAN_MIN_PICK_RATE)
    .map((r) => ({ champion: r.champion, low: winInterval(r.wins, r.games)[0] }))
    .sort((a, b) => b.low - a.low)
    .map((r) => r.champion);
  const banned = new Map(snapshot.bans);
  const bans = (champion: ChampionId) => banned.get(champion) ?? 0;
  const popular = lane
    .map((r) => r.champion)
    .filter((c) => !proven.includes(c) && bans(c) > 0 && mainRole(snapshot, c) === role)
    .sort((a, b) => bans(b) - bans(a));
  const fill: Ban[] = [...proven, ...popular].map((champion): Ban => ({ champion, reason: { kind: "lane" } }));
  const seen = new Set<ChampionId>();
  return [...usual, ...losing, ...counters, ...fill]
    .filter((b) => !taken.has(b.champion) && !seen.has(b.champion) && seen.add(b.champion).size > 0)
    .slice(0, SUGGESTIONS);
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

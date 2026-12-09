import type { GameRecord } from "./types";

/** A longer gap between games starts a new session. */
export const SESSION_BREAK_MS = 45 * 60_000;
/** Fewer games than this in a situation say nothing about it. */
export const MIN_GAMES = 10;
/** How far below the player's usual win rate a situation must sit to be worth a word. */
export const MIN_DROP = 0.05;
/** Losses in a row that count as a losing streak. */
export const STREAK = 2;
/** Games in one session from which it counts as long. */
export const LONG_SESSION = 4;
/** Local hours, from midnight up to this one, that count as late. */
export const LATE_UNTIL_HOUR = 5;

export type Situation = "losing_streak" | "long_session" | "late_night";

export const SITUATION_TEXT: Record<Situation, string> = {
  losing_streak: `After ${STREAK} or more losses in a row`,
  long_session: `From game ${LONG_SESSION} of a session`,
  late_night: `Starting between midnight and ${LATE_UNTIL_HOUR} a.m.`,
};

export interface Tally {
  situation: Situation;
  games: number;
  wins: number;
  /** The player's games outside this situation. */
  otherGames: number;
  otherWins: number;
}

const started = (g: GameRecord) => g.ended_at - g.seconds * 1000;
const isLate = (ms: number) => new Date(ms).getHours() < LATE_UNTIL_HOUR;

/** The situations each game started in, given the games before it. `games` is oldest first. */
function situations(games: GameRecord[]): Set<Situation>[] {
  let streak = 0;
  let inSession = 0;
  return games.map((g, i) => {
    const before = games[i - 1];
    if (before && started(g) - before.ended_at > SESSION_BREAK_MS) {
      streak = 0;
      inSession = 0;
    }
    const found = new Set<Situation>();
    if (streak >= STREAK) found.add("losing_streak");
    if (inSession + 1 >= LONG_SESSION) found.add("long_session");
    if (isLate(started(g))) found.add("late_night");
    inSession += 1;
    streak = g.won === false ? streak + 1 : g.won === true ? 0 : streak;
    return found;
  });
}

/** How the player does in each situation and outside it, from games with a known result. */
export function records(newestFirst: GameRecord[]): Tally[] {
  const games = [...newestFirst].reverse();
  const found = situations(games);
  return (Object.keys(SITUATION_TEXT) as Situation[]).map((situation) => {
    const tally = { games: 0, wins: 0, otherGames: 0, otherWins: 0 };
    games.forEach((g, i) => {
      if (g.won === null) return;
      if (found[i]?.has(situation)) {
        tally.games += 1;
        tally.wins += Number(g.won);
      } else {
        tally.otherGames += 1;
        tally.otherWins += Number(g.won);
      }
    });
    return { situation, ...tally };
  });
}

/** The situations the next game would start in, if it started at `now`. */
export function current(newestFirst: GameRecord[], now: number): Set<Situation> {
  const found = new Set<Situation>();
  if (isLate(now)) found.add("late_night");
  let streak = 0;
  let inSession = 0;
  let next = now;
  for (const g of newestFirst) {
    if (next - g.ended_at > SESSION_BREAK_MS) break;
    inSession += 1;
    if (streak === inSession - 1 && g.won === false) streak += 1;
    next = started(g);
  }
  if (streak >= STREAK) found.add("losing_streak");
  if (inSession + 1 >= LONG_SESSION) found.add("long_session");
  return found;
}

/** Whether the player's own games show they do worse in the situation, on enough games. */
export const worse = (r: Tally) =>
  r.games >= MIN_GAMES && r.otherGames >= MIN_GAMES && r.wins / r.games <= r.otherWins / r.otherGames - MIN_DROP;

/** The situations the next game would start in where the player's games say they do worse. */
export function warnings(newestFirst: GameRecord[], now: number): Tally[] {
  const next = current(newestFirst, now);
  return records(newestFirst).filter((r) => next.has(r.situation) && worse(r));
}

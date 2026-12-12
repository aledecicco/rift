import { wholePercent } from "./format";
import type { GameRecord } from "./types";
import { type Verdict, verdictOf } from "./verdict";

/** A longer gap between games starts a new session. */
export const SESSION_BREAK_MS = 45 * 60_000;
/** Fewer games than this in a situation, or outside it, say nothing about it. */
export const MIN_GAMES = 10;
/** Losses in a row a losing streak can start at, and where it starts until the player's games say. */
export const STREAKS = [1, 2, 3];
export const STREAK = 2;
/** Games into a session it can count as long from, and where it does until the player's games say. */
export const LONG_SESSIONS = [3, 4, 5, 6];
export const LONG_SESSION = 4;
/** Opening games of a session that can count as the cold ones, and how many do until the player's games say. */
export const COLD_STARTS = [1, 2, 3];
export const COLD_START = 1;
/** Local hours, from midnight up to this one, that count as late. */
export const LATE_UNTIL_HOUR = 5;

export type Situation = "losing_streak" | "long_session" | "late_night" | "cold_start";

/**
 * Where a losing streak and a long session start for one player, and how many opening games
 * their cold start lasts: the point at which their own games drop the furthest, since one player
 * tilts after a single loss, another only fades at game six, and a third needs two games to warm up.
 */
export interface Limits {
  cold: number;
  streak: number;
  long: number;
}

/** Wins in some of the player's games, and in the rest. */
export interface Split {
  games: number;
  wins: number;
  /** The player's games outside this slice. */
  otherGames: number;
  otherWins: number;
}

export interface Tally extends Split {
  situation: Situation;
  /** What the situation is, as a label: "After 2 losses in a row". */
  label: string;
  /** The situation as the end of a sentence: "after 2 losses in a row". */
  when: string;
}

/** Where a session stands before its next game. */
interface Session {
  /** Games played in it so far. */
  played: number;
  /** Losses in a row, up to the latest game. */
  losses: number;
}

const started = (g: GameRecord) => g.ended_at - g.seconds * 1000;
const isLate = (ms: number) => new Date(ms).getHours() < LATE_UNTIL_HOUR;

type Test = (session: Session, at: number) => boolean;

const streakFrom =
  (n: number): Test =>
  (s) =>
    s.losses >= n;
const coldUntil =
  (n: number): Test =>
  (s) =>
    s.played < n;
const longFrom =
  (n: number): Test =>
  (s) =>
    s.played + 1 >= n;

/** Each situation for a player's limits: whether a game starts in it, and its words. */
const situationsFor = (l: Limits): { situation: Situation; test: Test; label: string; when: string }[] => [
  {
    situation: "losing_streak",
    test: streakFrom(l.streak),
    label: l.streak === 1 ? "After a loss" : `After ${l.streak} losses in a row`,
    when: l.streak === 1 ? "after a loss" : `after ${l.streak} losses in a row`,
  },
  {
    situation: "long_session",
    test: longFrom(l.long),
    label: `Game ${l.long} and later`,
    when: `from game ${l.long} on`,
  },
  {
    situation: "late_night",
    test: (_, at) => isLate(at),
    label: `Midnight to ${LATE_UNTIL_HOUR} a.m.`,
    when: `between midnight and ${LATE_UNTIL_HOUR} a.m.`,
  },
  {
    situation: "cold_start",
    test: coldUntil(l.cold),
    label: l.cold === 1 ? "First game of a session" : `First ${l.cold} games of a session`,
    when: l.cold === 1 ? "in your first game" : `in your first ${l.cold} games`,
  },
];

const after = (session: Session, g: GameRecord): Session => ({
  played: session.played + 1,
  losses: g.won === false ? session.losses + 1 : g.won === true ? 0 : session.losses,
});

const FRESH: Session = { played: 0, losses: 0 };

/** Where the session stood before each game. `games` is oldest first. */
function sessionsBefore(games: GameRecord[]): Session[] {
  let session = FRESH;
  return games.map((g, i) => {
    const before = games[i - 1];
    if (before && started(g) - before.ended_at > SESSION_BREAK_MS) session = FRESH;
    const stood = session;
    session = after(session, g);
    return stood;
  });
}

/** The session a game starting at `now` would join. */
function sessionAt(newestFirst: GameRecord[], now: number): Session {
  const recent: GameRecord[] = [];
  let next = now;
  for (const g of newestFirst) {
    if (next - g.ended_at > SESSION_BREAK_MS) break;
    recent.push(g);
    next = started(g);
  }
  return recent.reverse().reduce(after, FRESH);
}

/** How a slice compares with the rest of the player's games; null until both sides have enough games. */
export const verdict = (s: Split): Verdict | null =>
  s.games >= MIN_GAMES && s.otherGames >= MIN_GAMES ? verdictOf(s.wins / s.games, s.otherWins / s.otherGames) : null;

/** The player's games read once: each situation's record, under the limits their games set. */
function read(newestFirst: GameRecord[]): { limits: Limits; tallies: Tally[] } {
  const games = [...newestFirst].reverse();
  const before = sessionsBefore(games);
  const split = (test: Test): Split => {
    const tally = { games: 0, wins: 0, otherGames: 0, otherWins: 0 };
    games.forEach((g, i) => {
      if (g.won === null) return;
      if (test(before[i] ?? FRESH, started(g))) {
        tally.games += 1;
        tally.wins += Number(g.won);
      } else {
        tally.otherGames += 1;
        tally.otherWins += Number(g.won);
      }
    });
    return tally;
  };
  /** Of the points a situation can start at, the one the player's win rate falls furthest from. */
  const sharpest = (points: number[], from: (n: number) => Test, usual: number) => {
    let found = usual;
    let widest = 0;
    for (const n of points) {
      const s = split(from(n));
      if (verdict(s) !== "worse") continue;
      const gap = s.otherWins / s.otherGames - s.wins / s.games;
      if (gap > widest) [found, widest] = [n, gap];
    }
    return found;
  };
  const limits = {
    cold: sharpest(COLD_STARTS, coldUntil, COLD_START),
    streak: sharpest(STREAKS, streakFrom, STREAK),
    long: sharpest(LONG_SESSIONS, longFrom, LONG_SESSION),
  };
  const tallies = situationsFor(limits).map(({ test, ...words }) => ({ ...words, ...split(test) }));
  return { limits, tallies };
}

/** How the player does in each situation and outside it, from games with a known result. */
export const records = (newestFirst: GameRecord[]): Tally[] => read(newestFirst).tallies;

const situationsOf = (session: Session, at: number, limits: Limits) =>
  new Set(
    situationsFor(limits)
      .filter((s) => s.test(session, at))
      .map((s) => s.situation),
  );

/** The situations the next game would start in, if it started at `now`. */
export function current(newestFirst: GameRecord[], now: number): Set<Situation> {
  return situationsOf(sessionAt(newestFirst, now), now, read(newestFirst).limits);
}

/** Whether the player's own games show they do worse in the situation, on enough games. */
export const worse = (r: Tally) => verdict(r) === "worse";

/** The situations the next game would start in where the player's games say they do worse. */
export function warnings(newestFirst: GameRecord[], now: number): Tally[] {
  const next = current(newestFirst, now);
  return records(newestFirst).filter((r) => next.has(r.situation) && worse(r));
}

/**
 * The player's state before the next game, named for its cause. Fresh and steady are the first
 * game and the later ones with nothing to tell. The rest come from the player's own record: cold
 * through the opening games that go worse for them and warm once past them, tilted on a losing streak that costs
 * them, tired deep in a session or late at night when those do.
 */
export type Form = "fresh" | "cold" | "warm" | "steady" | "tilted" | "tired";

/** The forms in which the player's record says they do worse now. */
export const WORSE_FORMS: readonly Form[] = ["cold", "tilted", "tired"];

/** A fact about the player and their session, never a guess at the match. */
export interface SessionForm {
  form: Form;
  played: number;
  losses: number;
  /** Why the form reads as it does, one sentence a reason; none when the record has nothing to tell. */
  lines: string[];
}

const told = (more: boolean, when: string, s: Split) =>
  `You win ${more ? "more" : "less"} ${when}: ${wholePercent(s.wins / s.games)} against ${wholePercent(s.otherWins / s.otherGames)}.`;

const rest = (s: Split): Split => ({ games: s.otherGames, wins: s.otherWins, otherGames: s.games, otherWins: s.wins });

export function sessionForm(newestFirst: GameRecord[], now: number): SessionForm {
  const session = sessionAt(newestFirst, now);
  const { limits, tallies } = read(newestFirst);
  const next = situationsOf(session, now, limits);
  const bad = tallies.filter((t) => next.has(t.situation) && worse(t));
  const cost = (s: Situation) => bad.some((t) => t.situation === s);
  const first = tallies.find((t) => t.situation === "cold_start");
  const firstGames = first ? verdict(first) : null;

  if (bad.length > 0) {
    const form = cost("losing_streak") ? "tilted" : cost("long_session") || cost("late_night") ? "tired" : "cold";
    return { form, ...session, lines: bad.map((t) => told(false, t.when, t)) };
  }
  if (session.played === 0)
    return {
      form: "fresh",
      ...session,
      lines: first && firstGames === "better" ? [told(true, first.when, first)] : [],
    };
  if (first && firstGames === "worse") {
    const past = limits.cold === 1 ? "after your first game" : `after your first ${limits.cold} games`;
    return { form: "warm", ...session, lines: [told(true, past, rest(first))] };
  }
  return { form: "steady", ...session, lines: [] };
}

export type DayPart = "morning" | "afternoon" | "evening" | "night";

export const DAY_PART_TEXT: Record<DayPart, string> = {
  morning: "Mornings (5–12)",
  afternoon: "Afternoons (12–18)",
  evening: "Evenings (18–24)",
  night: "Nights (0–5)",
};

const dayPart = (ms: number): DayPart => {
  const hour = new Date(ms).getHours();
  return hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
};

/** Games and wins by the part of the day they started in, and outside it. */
export function byDayPart(games: GameRecord[]): ({ part: DayPart } & Split)[] {
  const known = games.filter((g) => g.won !== null);
  const wins = known.filter((g) => g.won).length;
  return (Object.keys(DAY_PART_TEXT) as DayPart[]).map((part) => {
    const inPart = known.filter((g) => dayPart(started(g)) === part);
    const won = inPart.filter((g) => g.won).length;
    return { part, games: inPart.length, wins: won, otherGames: known.length - inPart.length, otherWins: wins - won };
  });
}

/** One of the player's patterns, called against the rest of their games. */
export interface Pattern {
  label: string;
  rate: number;
  other: number;
  against: string;
  verdict: Verdict;
}

/**
 * The situations and parts of the day where the player's games say something, the widest gap
 * first. A slice without enough games on both sides is left out.
 */
export function patterns(newestFirst: GameRecord[]): Pattern[] {
  const called = (s: Split, label: string, against: string) => {
    const v = verdict(s);
    return v ? [{ label, rate: s.wins / s.games, other: s.otherWins / s.otherGames, against, verdict: v }] : [];
  };
  return [
    ...records(newestFirst).flatMap((t) => called(t, t.label, "otherwise")),
    ...byDayPart(newestFirst).flatMap((p) => called(p, DAY_PART_TEXT[p.part], "other times")),
  ].sort((a, b) => Math.abs(b.rate - b.other) - Math.abs(a.rate - a.other));
}

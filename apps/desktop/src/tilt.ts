import { percent } from "./tier";
import type { GameRecord } from "./types";
import { type Verdict, verdictOf } from "./verdict";

/** A longer gap between games starts a new session. */
export const SESSION_BREAK_MS = 45 * 60_000;
/** Fewer games than this in a situation, or outside it, say nothing about it. */
export const MIN_GAMES = 10;
/** Losses in a row that count as a losing streak. */
export const STREAK = 2;
/** Games in one session from which it counts as long. */
export const LONG_SESSION = 4;
/** Local hours, from midnight up to this one, that count as late. */
export const LATE_UNTIL_HOUR = 5;

export type Situation = "cold_start" | "losing_streak" | "long_session" | "late_night";

export const SITUATION_TEXT: Record<Situation, string> = {
  cold_start: "In the first game of a session",
  losing_streak: `After ${STREAK} or more losses in a row`,
  long_session: `From game ${LONG_SESSION} of a session`,
  late_night: `Starting between midnight and ${LATE_UNTIL_HOUR} a.m.`,
};

/** What each situation is, as a label. */
export const SITUATION_LABEL: Record<Situation, string> = {
  cold_start: "First game of a session",
  losing_streak: `After ${STREAK} losses in a row`,
  long_session: `Game ${LONG_SESSION} and later`,
  late_night: `Midnight to ${LATE_UNTIL_HOUR} a.m.`,
};

/** What each situation's verdict means for the player, in a line. */
const SITUATION_MEANING: Record<Situation, Record<Verdict, string>> = {
  cold_start: {
    better: "You start sessions strong.",
    worse: "Your first game of a session goes worse.",
    same: "Your first game goes like the rest.",
  },
  losing_streak: {
    better: "You bounce back after losses.",
    worse: "Losses tend to bring more losses.",
    same: "Losses do not carry over.",
  },
  long_session: {
    better: "You get better the longer you play.",
    worse: "Long sessions cost you games.",
    same: "Long sessions change little.",
  },
  late_night: {
    better: "Late nights suit you.",
    worse: "Late nights cost you games.",
    same: "Late nights change little.",
  },
};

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

/** The situations of a game that starts at `at`, into `session`. */
function situationsOf(session: Session, at: number): Set<Situation> {
  const found = new Set<Situation>();
  if (session.played === 0) found.add("cold_start");
  if (session.losses >= STREAK) found.add("losing_streak");
  if (session.played + 1 >= LONG_SESSION) found.add("long_session");
  if (isLate(at)) found.add("late_night");
  return found;
}

const after = (session: Session, g: GameRecord): Session => ({
  played: session.played + 1,
  losses: g.won === false ? session.losses + 1 : g.won === true ? 0 : session.losses,
});

const FRESH: Session = { played: 0, losses: 0 };

/** The situations each game started in, given the games before it. `games` is oldest first. */
function situations(games: GameRecord[]): Set<Situation>[] {
  let session = FRESH;
  return games.map((g, i) => {
    const before = games[i - 1];
    if (before && started(g) - before.ended_at > SESSION_BREAK_MS) session = FRESH;
    const found = situationsOf(session, started(g));
    session = after(session, g);
    return found;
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
  return situationsOf(sessionAt(newestFirst, now), now);
}

/** How a slice compares with the rest of the player's games; null until both sides have enough games. */
export const verdict = (s: Split): Verdict | null =>
  s.games >= MIN_GAMES && s.otherGames >= MIN_GAMES ? verdictOf(s.wins / s.games, s.otherWins / s.otherGames) : null;

/** Whether the player's own games show they do worse in the situation, on enough games. */
export const worse = (r: Tally) => verdict(r) === "worse";

/** The situations the next game would start in where the player's games say they do worse. */
export function warnings(newestFirst: GameRecord[], now: number): Tally[] {
  const next = current(newestFirst, now);
  return records(newestFirst).filter((r) => next.has(r.situation) && worse(r));
}

export type Form = "fresh" | "steady" | "tired";

/**
 * The player's state before the next game: a fact about them and their session, never a guess at
 * the match. Tired when their own record says they do worse in the situation they are in now.
 */
export interface SessionForm {
  form: Form;
  played: number;
  losses: number;
  warnings: Tally[];
}

export function sessionForm(newestFirst: GameRecord[], now: number): SessionForm {
  const session = sessionAt(newestFirst, now);
  const found = warnings(newestFirst, now);
  const form: Form = found.length > 0 ? "tired" : session.played === 0 ? "fresh" : "steady";
  return { form, ...session, warnings: found };
}

/** A situation's record as a sentence. */
export const line = (t: Tally) =>
  `${SITUATION_TEXT[t.situation]} you win ${percent(t.wins / t.games)}, against ${percent(t.otherWins / t.otherGames)} otherwise.`;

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
  meaning: string;
}

const DAY_PART_MEANING: Record<Verdict, (part: string) => string> = {
  better: (part) => `Your ${part} go better than the rest.`,
  worse: (part) => `Your ${part} go worse than the rest.`,
  same: (part) => `Your ${part} go like the rest.`,
};

/**
 * The situations and parts of the day where the player's games say something, the widest gap
 * first. A slice without enough games on both sides is left out.
 */
export function patterns(newestFirst: GameRecord[]): Pattern[] {
  const called = (s: Split, label: string, against: string, meaning: (v: Verdict) => string) => {
    const v = verdict(s);
    return v
      ? [{ label, rate: s.wins / s.games, other: s.otherWins / s.otherGames, against, verdict: v, meaning: meaning(v) }]
      : [];
  };
  return [
    ...records(newestFirst).flatMap((t) =>
      called(t, SITUATION_LABEL[t.situation], "otherwise", (v) => SITUATION_MEANING[t.situation][v]),
    ),
    ...byDayPart(newestFirst).flatMap((p) =>
      called(p, DAY_PART_TEXT[p.part], "other times", (v) =>
        DAY_PART_MEANING[v](p.part === "night" ? "nights" : `${p.part}s`),
      ),
    ),
  ].sort((a, b) => Math.abs(b.rate - b.other) - Math.abs(a.rate - a.other));
}

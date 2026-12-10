import { mainRole } from "./draft";
import type { ChampionId, LengthStats, Role, StatsSnapshot } from "./types";

/** Minutes that split games by length, as the stats do: under 20, 20 to 25, 25 to 30, 30 to 35, 35 on. */
export const LENGTH_EDGES = [20, 25, 30, 35];
/** Picks a team needs, each with games behind it, before the forecast says anything. */
export const MIN_PICKS = 3;
/** Games of one length a champion needs before its win rate at that length is its own. */
export const MIN_LENGTH_GAMES = 100;
/** The gap between the two teams' win rates, at one length, that makes the length lean to one of them. */
export const LEAN = 0.01;
/** How far a champion's best length must stand above its worst for it to be named. */
export const SWING = 0.03;

export interface Drafted {
  champion: ChampionId;
  /** Null when the draft does not say; the champion's most played role stands in. */
  role: Role | null;
}

export type Side = "yours" | "theirs";

/** Games of one length: the win rate of each team's champions in them, averaged over the team. */
export interface Phase {
  /** Minutes; `to` is null for the longest games. */
  from: number;
  to: number | null;
  yours: number;
  theirs: number;
  lean: Side | null;
}

/** A champion whose win rate moves most with the game's length. */
export interface Swing {
  champion: ChampionId;
  side: Side;
  /** Indexes into the phases, and the champion's win rate there. */
  best: { phase: number; rate: number };
  worst: { phase: number; rate: number };
}

export interface Forecast {
  phases: Phase[];
  /** Where the lean passes from one team to the other, by the minute and the team it passes to. */
  turns: { minute: number; to: Side }[];
  /** At most one champion per team, the widest swing first. */
  swings: Swing[];
}

/** The index of the phase a game `seconds` long is in. */
export const phaseAt = (seconds: number) => LENGTH_EDGES.filter((edge) => seconds >= edge * 60).length;

/** A phase as a label: "Before 20:00", "25:00 to 30:00", "35:00 on". */
export const phaseLabel = (phase: { from: number; to: number | null }) => {
  if (phase.from === 0) return `Before ${phase.to}:00`;
  return phase.to === null ? `${phase.from}:00 on` : `${phase.from}:00 to ${phase.to}:00`;
};

/** A champion's win rate at each length; a length with too few games takes the rate over all of them. */
function rates(pick: Drafted, snapshot: StatsSnapshot): number[] | null {
  const role = pick.role ?? mainRole(snapshot, pick.champion);
  const found = (r: Role | null): LengthStats | undefined =>
    snapshot.lengths?.find((l) => l.champion === pick.champion && l.role === r);
  const lengths = found(role) ?? found(mainRole(snapshot, pick.champion));
  if (!lengths) return null;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const games = sum(lengths.games);
  if (games < MIN_LENGTH_GAMES) return null;
  const overall = sum(lengths.wins) / games;
  return lengths.games.map((n, i) => (n >= MIN_LENGTH_GAMES ? (lengths.wins[i] ?? 0) / n : overall));
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * How the game leans as it runs longer: at each game length, the win rate of each team's champions
 * in ranked games of that length this patch, averaged over the team. Null until both teams have
 * `MIN_PICKS` champions with games behind them.
 */
export function forecast(allies: Drafted[], enemies: Drafted[], snapshot: StatsSnapshot): Forecast | null {
  const team = (picks: Drafted[]) =>
    picks.flatMap((pick) => {
      const r = rates(pick, snapshot);
      return r ? [{ champion: pick.champion, rates: r }] : [];
    });
  const [yours, theirs] = [team(allies), team(enemies)];
  if (yours.length < MIN_PICKS || theirs.length < MIN_PICKS) return null;

  const edges = [0, ...LENGTH_EDGES];
  const phases = edges.map((from, i): Phase => {
    const [y, t] = [mean(yours.map((c) => c.rates[i] ?? 0)), mean(theirs.map((c) => c.rates[i] ?? 0))];
    return {
      from,
      to: edges[i + 1] ?? null,
      yours: y,
      theirs: t,
      lean: Math.abs(y - t) < LEAN ? null : y > t ? "yours" : "theirs",
    };
  });

  const turns: Forecast["turns"] = [];
  let last: Side | null = null;
  for (const phase of phases) {
    if (phase.lean && last && phase.lean !== last) turns.push({ minute: phase.from, to: phase.lean });
    last = phase.lean ?? last;
  }

  const widest = (side: Side, champions: typeof yours): Swing[] => {
    const all = champions.flatMap((c): Swing[] => {
      const best = c.rates.indexOf(Math.max(...c.rates));
      const worst = c.rates.indexOf(Math.min(...c.rates));
      const [high, low] = [c.rates[best] ?? 0, c.rates[worst] ?? 0];
      if (high - low < SWING) return [];
      return [{ champion: c.champion, side, best: { phase: best, rate: high }, worst: { phase: worst, rate: low } }];
    });
    return all.sort((a, b) => b.best.rate - b.worst.rate - (a.best.rate - a.worst.rate)).slice(0, 1);
  };
  const swings = [...widest("yours", yours), ...widest("theirs", theirs)].sort(
    (a, b) => b.best.rate - b.worst.rate - (a.best.rate - a.worst.rate),
  );
  return { phases, turns, swings };
}

const five = (side: Side, capital = false) =>
  side === "yours" ? (capital ? "Your five" : "your five") : capital ? "Their five" : "their five";
const other = (side: Side): Side => (side === "yours" ? "theirs" : "yours");

/** Games of one length inside a sentence: "games that end before 20:00", "games of 25:00 to 30:00", "games that run past 35:00". */
export const gamesOf = (phase: { from: number; to: number | null }) => {
  if (phase.from === 0) return `games that end before ${phase.to}:00`;
  return phase.to === null ? `games that run past ${phase.from}:00` : `games of ${phase.from}:00 to ${phase.to}:00`;
};

/** The forecast in one or two sentences: who the game leans to, and the minute it turns. */
export function headline(f: Forecast): string {
  const leans = f.phases.flatMap((p) => (p.lean ? [p.lean] : []));
  const first = leans[0];
  if (!first) return "Neither five wins more at any game length.";
  const [turn] = f.turns;
  if (!turn) {
    const gap = (p: Phase) => Math.abs(p.yours - p.theirs);
    const widest = f.phases.reduce((a, b) => (gap(b) > gap(a) ? b : a));
    const where = leans.length === f.phases.length ? "at every game length" : "where the two differ";
    return `${five(first, true)} win more ${where}, most in ${gamesOf(widest)}.`;
  }
  const start = `${five(other(turn.to), true)} win more of the games that end before ${turn.minute}:00. Past it, ${five(turn.to)} do.`;
  const again = f.turns[1];
  return again ? `${start} From ${again.minute}:00 it turns back.` : start;
}

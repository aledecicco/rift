import { clock } from "./PacePanel";
import type { PlayerTimeline } from "./types";

/** Minutes a turning point is measured over. */
export const SWING_SPAN = 2;
/** Gold the teams' gap must move by, over those minutes, to be a turning point. */
export const SWING_GOLD = 1500;
/** Turning points told for one game. */
export const MAX_SWINGS = 3;
/** The minute the lane is read at. */
export const LANE_MINUTE = 10;
/** Gold between the two laners below which the lane was even. */
export const LANE_EVEN = 300;
/** How long after a death an objective lost still counts as following it, in milliseconds. */
export const AFTER_DEATH = 60_000;
/** Other games on the champion before the player's usual is told. */
export const USUAL_GAMES = 5;
/** A lead, or a deficit, worth naming at the top of the story. */
export const NAMED_LEAD = 1500;

/** What the player and both teams did over some minutes. */
export interface Happened {
  kills: number;
  assists: number;
  deaths: number;
  /** Objectives by name, as a sentence takes them: "a dragon", "Baron", "a tower". */
  taken: string[];
  lost: string[];
}

/** Minutes over which the gold between the teams moved the most; `change` is the player's team's gain. */
export interface Swing {
  from: number;
  to: number;
  change: number;
  happened: Happened;
}

export interface Lane {
  /** The player's numbers minus the lane opponent's at `LANE_MINUTE`. */
  gold: number;
  cs: number;
  level: number;
  verdict: "ahead" | "behind" | "even";
}

export interface Usual {
  label: string;
  yours: number;
  /** The middle of the player's other games on the champion. */
  usual: number;
  /** Whether more is better, so the better of the two can be marked. */
  more: boolean;
}

export interface Story {
  /** The largest lead and the largest deficit the player's team had, with their minutes. */
  lead: { gold: number; minute: number };
  deficit: { gold: number; minute: number };
  lane: Lane | null;
  swings: Swing[];
  /** Each of the player's deaths the enemy followed with an objective inside a minute. */
  costly: { at: number; lost: string[] }[];
  usual: Usual[];
}

const MONSTERS: Record<string, string> = {
  DRAGON: "a dragon",
  BARON_NASHOR: "Baron",
  RIFTHERALD: "the Herald",
  HORDE: "a voidgrub",
  ATAKHAN: "Atakhan",
};

const objective = (e: { kind: "monster"; monster: string } | { kind: "building" }) =>
  e.kind === "building" ? "a tower" : (MONSTERS[e.monster] ?? "an epic monster");

/** "a dragon, a dragon, Baron" as "2 dragons and Baron". */
export function listed(names: string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const parts = [...counts].map(([name, n]) =>
    n > 1 && /^an? /.test(name) ? `${n} ${name.replace(/^an? /, "")}s` : name,
  );
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

function happened(t: PlayerTimeline, from: number, to: number): Happened {
  const found: Happened = { kills: 0, assists: 0, deaths: 0, taken: [], lost: [] };
  for (const e of t.events) {
    if (e.at < from || e.at >= to) continue;
    if (e.kind === "kill") found.kills++;
    else if (e.kind === "assist") found.assists++;
    else if (e.kind === "death") found.deaths++;
    else if (e.kind === "monster" || e.kind === "building") (e.ours ? found.taken : found.lost).push(objective(e));
  }
  return found;
}

/** The minutes the gold between the teams moved the most, in the order they came. */
export function swings(t: PlayerTimeline): Swing[] {
  // The lead at the end of each minute, from 0 at the start.
  const lead = [0, ...t.gold_lead];
  const all: Swing[] = [];
  for (let from = 0; from + SWING_SPAN < lead.length; from++) {
    const change = (lead[from + SWING_SPAN] ?? 0) - (lead[from] ?? 0);
    if (Math.abs(change) >= SWING_GOLD) {
      all.push({
        from,
        to: from + SWING_SPAN,
        change,
        happened: happened(t, from * 60_000, (from + SWING_SPAN) * 60_000),
      });
    }
  }
  const kept: Swing[] = [];
  for (const swing of all.sort((a, b) => Math.abs(b.change) - Math.abs(a.change))) {
    if (kept.length < MAX_SWINGS && kept.every((k) => swing.to <= k.from || swing.from >= k.to)) kept.push(swing);
  }
  return kept.sort((a, b) => a.from - b.from);
}

function lane(t: PlayerTimeline): Lane | null {
  const [me, opponent] = [t.me[LANE_MINUTE - 1], t.opponent[LANE_MINUTE - 1]];
  if (!me || !opponent) return null;
  const gold = me.gold - opponent.gold;
  return {
    gold,
    cs: me.cs - opponent.cs,
    level: me.level - opponent.level,
    verdict: Math.abs(gold) < LANE_EVEN ? "even" : gold > 0 ? "ahead" : "behind",
  };
}

const middle = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[half] ?? 0) : ((sorted[half - 1] ?? 0) + (sorted[half] ?? 0)) / 2;
};

function usual(t: PlayerTimeline, others: PlayerTimeline[]): Usual[] {
  const same = others.filter((o) => o.champion === t.champion && o.match_id !== t.match_id);
  const deaths = (g: PlayerTimeline) => g.events.filter((e) => e.kind === "death").length;
  const rows: { label: string; more: boolean; of: (g: PlayerTimeline) => number | undefined }[] = [
    { label: "Gold at 10:00", more: true, of: (g) => g.me[9]?.gold },
    { label: "Gold at 15:00", more: true, of: (g) => g.me[14]?.gold },
    { label: "CS at 15:00", more: true, of: (g) => g.me[14]?.cs },
    { label: "Deaths", more: false, of: deaths },
  ];
  return rows.flatMap(({ label, more, of }) => {
    const yours = of(t);
    const theirs = same.flatMap((g) => of(g) ?? []);
    return yours === undefined || theirs.length < USUAL_GAMES ? [] : [{ label, yours, usual: middle(theirs), more }];
  });
}

/**
 * How one game went, from Riot's record of it: the lead and the deficit, the lane at ten minutes,
 * the minutes the gold moved most with what happened in them, the deaths the enemy turned into an
 * objective, and the player's numbers beside their usual on the champion from `others`.
 */
export function story(t: PlayerTimeline, others: PlayerTimeline[]): Story {
  const lead = [0, ...t.gold_lead];
  const [high, low] = [Math.max(...lead), Math.min(...lead)];
  const costly = t.events.flatMap((death) => {
    if (death.kind !== "death") return [];
    const lost = happened(t, death.at, death.at + AFTER_DEATH).lost;
    return lost.length > 0 ? [{ at: Math.floor(death.at / 1000), lost }] : [];
  });
  return {
    lead: { gold: high, minute: lead.indexOf(high) },
    deficit: { gold: -low, minute: lead.indexOf(low) },
    lane: lane(t),
    swings: swings(t),
    costly,
    usual: usual(t, others),
  };
}

const gold = (n: number) => Math.abs(Math.round(n)).toLocaleString("en-US");
const times = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** The top line: the game in one sentence, from its largest lead or deficit and its result. */
export function summary(s: Story, won: boolean): string | null {
  if (won && s.deficit.gold >= NAMED_LEAD) {
    return `You won from ${gold(s.deficit.gold)} gold behind at ${clock(s.deficit.minute * 60)}.`;
  }
  if (!won && s.lead.gold >= NAMED_LEAD) {
    return `You lost from ${gold(s.lead.gold)} gold ahead at ${clock(s.lead.minute * 60)}.`;
  }
  if (won && s.lead.gold >= NAMED_LEAD)
    return `Your team led by up to ${gold(s.lead.gold)} gold, at ${clock(s.lead.minute * 60)}.`;
  if (!won && s.deficit.gold >= NAMED_LEAD) {
    return `Your team trailed by up to ${gold(s.deficit.gold)} gold, at ${clock(s.deficit.minute * 60)}.`;
  }
  return null;
}

/** The lane at ten minutes, each number on its own: "420 gold ahead, 8 CS behind, same level". */
export function laneText(l: Lane): string {
  const part = (n: number, unit: string, same: string) =>
    n === 0 ? same : `${gold(n)} ${unit} ${n > 0 ? "ahead" : "behind"}`;
  return [
    part(l.gold, "gold", "same gold"),
    part(l.cs, "CS", "same CS"),
    part(l.level, Math.abs(l.level) === 1 ? "level" : "levels", "same level"),
  ].join(", ");
}

/** A turning point's gold in a sentence. */
export const swingText = (s: Swing) =>
  s.change > 0
    ? `Your team gained ${gold(s.change)} gold on the enemy.`
    : `The enemy gained ${gold(s.change)} gold on your team.`;

/** What happened over a turning point, the player's own part first; empty when Riot's record names nothing. */
export function happenedText(h: Happened): string[] {
  const mine = [
    h.kills > 0 ? times(h.kills, "a kill", "kills") : "",
    h.assists > 0 ? times(h.assists, "an assist", "assists") : "",
  ].filter(Boolean);
  return [
    mine.length > 0 ? `You got ${mine.join(" and ")}.` : "",
    h.deaths > 0 ? `You died ${times(h.deaths, "once", "times")}.` : "",
    h.taken.length > 0 ? `Your team took ${listed(h.taken)}.` : "",
    h.lost.length > 0 ? `The enemy took ${listed(h.lost)}.` : "",
  ].filter(Boolean);
}

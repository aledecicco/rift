import { clock } from "./PacePanel";
import type { Benchmark, LivePlayer } from "./types";

/** Seconds within which two first items count as landing together. */
export const TOGETHER = 30;

export interface Spike {
  who: "you" | "them";
  /** 1 for the first core item, 2 for the second. */
  item: number;
  /** Typical seconds into the game. */
  at: number;
}

/** The local player and their lane opponent, the enemy in the same position. */
export function lane(players: LivePlayer[]): { me: LivePlayer; opponent: LivePlayer } | null {
  const me = players.find((p) => p.is_me);
  const opponent = me?.position ? players.find((p) => !p.ally && p.position === me.position) : undefined;
  return me && opponent ? { me, opponent } : null;
}

/** When each side usually completes its first two core items, in order. */
export function spikes(mine: Benchmark | null, theirs: Benchmark | null): Spike[] {
  const of = (who: Spike["who"], b: Benchmark | null) =>
    (b?.core_item_times ?? []).slice(0, 2).map((t, i) => ({ who, item: i + 1, at: t.mid }));
  return [...of("you", mine), ...of("them", theirs)].sort((a, b) => a.at - b.at);
}

/** One line on when to play forward and when to give ground, from the first items' typical times. */
export function planLine(all: Spike[], opponentName: string): string | null {
  const mine = all.find((s) => s.who === "you" && s.item === 1);
  const theirs = all.find((s) => s.who === "them" && s.item === 1);
  if (!mine || !theirs) return null;
  const gap = Math.round(Math.abs(mine.at - theirs.at));
  if (gap < TOGETHER) return `Your first items usually land together, around ${clock(mine.at)}. Track who backs first.`;
  return mine.at < theirs.at
    ? `Your first item usually lands ${gap} s before ${opponentName}'s (${clock(mine.at)} against ${clock(theirs.at)}). That gap is your window to trade.`
    : `${opponentName}'s first item usually lands ${gap} s before yours (${clock(theirs.at)} against ${clock(mine.at)}). Give ground then, until yours is done.`;
}

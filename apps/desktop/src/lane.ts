import type { Benchmark, LivePlayer } from "./types";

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

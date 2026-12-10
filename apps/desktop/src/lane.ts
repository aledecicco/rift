import type { LivePlayer } from "./types";

/** The local player and their lane opponent, the enemy in the same position. */
export function lane(players: LivePlayer[]): { me: LivePlayer; opponent: LivePlayer } | null {
  const me = players.find((p) => p.is_me);
  const opponent = me?.position ? players.find((p) => !p.ally && p.position === me.position) : undefined;
  return me && opponent ? { me, opponent } : null;
}

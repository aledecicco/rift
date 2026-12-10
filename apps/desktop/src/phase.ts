import type { ChampSelect, GameRecord, LivePlayer, QueuePhase } from "./types";

/** Where the player is in a game session, which the Now tab follows. */
export type LivePhase = "home" | "draft" | "game" | "after";

/** How long after a game the Now tab keeps showing it, unless the player moves on sooner. */
export const AFTER_MS = 30 * 60_000;

export const PHASE_LABEL: Record<LivePhase, string> = {
  home: "Home",
  draft: "Champ select",
  game: "In game",
  after: "After game",
};

/**
 * The phase from what the client says: champion select and a running game come first (from the
 * client's own word that one is loading, before the game itself answers), then the latest recorded
 * game while it is fresh and the player has not moved on from it.
 */
export function livePhase(
  select: ChampSelect | null,
  players: LivePlayer[] | null,
  queue: QueuePhase | null,
  latest: GameRecord | undefined,
  now: number,
  movedOnFrom: number | null,
): LivePhase {
  if (select) return "draft";
  if (players || queue === "in_game") return "game";
  if (latest && latest.ended_at !== movedOnFrom && now - latest.ended_at < AFTER_MS) return "after";
  return "home";
}

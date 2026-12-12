import type { OverlayRest, Prefs } from "./types";

/** Crit as it is before the player sets anything: what the app shows until their settings answer. */
export const DEFAULT_PREFS: Prefs = {
  overlay_pace: true,
  overlay_lane: true,
  overlay_jungle: true,
  overlay_build: true,
  overlay_spikes: true,
  death_recap: true,
  overlay_rest: "normal",
  skill_glow: true,
  follow_game: true,
  stats_rank: "ALL",
};

/** How opaque the overlay is over the game until Tab holds it forward. */
export const REST_OPACITY: Record<OverlayRest, number> = { faint: 0.35, normal: 0.55, solid: 0.9 };

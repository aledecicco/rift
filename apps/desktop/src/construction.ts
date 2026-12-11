/**
 * What Rift has built but cannot show working yet: each waits on something outside the app (Riot's
 * production key and sign-in, a hosted server, a check on a real client). The app shows the Under
 * construction screen in its place.
 */
export type Feature = "duels" | "boards" | "sign-in" | "clips";

/** Each feature's name and what it will do, as the Under construction screen says it. */
export const CONSTRUCTION: Record<Feature, { name: string; what: string }> = {
  duels: { name: "Duels", what: "Challenge the player who had your role to a 1v1, and keep your record against them." },
  boards: { name: "Boards", what: "Each player's best ranked games by role, from Riot's record of them." },
  "sign-in": { name: "Sign in with Riot", what: "Your Riot ID beside your places on the boards." },
  clips: { name: "Highlight clips", what: "Your kill streaks, filmed from the replay." },
};

const ALL = Object.keys(CONSTRUCTION) as Feature[];
const shut = new Set<Feature>(ALL);

export const underConstruction = (feature: Feature) => shut.has(feature);

/** Opens every feature, or shuts them again: the preview's `?construction=0`, and the tests of what is behind. */
export function openConstruction(open = true) {
  shut.clear();
  if (!open) for (const f of ALL) shut.add(f);
}

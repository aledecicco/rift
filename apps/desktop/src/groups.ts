import type { Group, GroupRecord } from "./types";

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** The share of games won, as a whole percent; null without games. */
export const wonShare = (r: GroupRecord) => (r.games === 0 ? null : Math.round((r.wins / r.games) * 100));

/** What a group is called: the player's name for it, or else who is in it. */
export const groupTitle = (g: Group) =>
  g.name ?? `With ${list(g.members.filter((m) => !m.me).map((m) => m.name || "a player"))}`;

/** "14 games together: 9 won, 5 lost (64%)". */
export function recordText(r: GroupRecord): string {
  const games = r.games === 1 ? "1 game" : `${r.games} games`;
  return `${games} together: ${r.wins} won, ${r.games - r.wins} lost (${wonShare(r)}%)`;
}

/** The run a group is on, told from two games up: "3 wins in a row". */
export function streakText(streak: number): string | null {
  const n = Math.abs(streak);
  if (n < 2) return null;
  return `${n} ${streak > 0 ? "wins" : "losses"} in a row`;
}

/** The player's games without anyone they queue with, to set a group's record beside. */
export function aloneText(r: GroupRecord): string | null {
  if (r.games === 0) return null;
  const games = r.games === 1 ? "1 game" : `${r.games} games`;
  return `On your own: ${games}, ${wonShare(r)}% won.`;
}

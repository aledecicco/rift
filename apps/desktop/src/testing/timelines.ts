import type { Minute, OwnGame, PlayerTimeline, TimelineEvent } from "../types";

/** A minute where the player has `cs` and `gold`, mid lane. */
export const minute = (cs: number, gold = cs * 25, xp = cs * 40): Minute => ({
  gold,
  xp,
  level: 1,
  cs,
  x: 7000,
  y: 7000,
});

/** A 30-minute Ahri game: 7 CS a minute against an opponent on 6, no events. */
export const timeline = (overrides: Partial<PlayerTimeline> = {}): PlayerTimeline => ({
  match_id: "EUW1_7400000001",
  champion: 103,
  role: "MIDDLE",
  win: true,
  duration: 1800,
  runes: [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5001],
  me: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 7)),
  opponent: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 6)),
  gold_lead: Array.from({ length: 30 }, () => 0),
  events: [],
  badges: [],
  ...overrides,
});

export const own = (ended_at: number, overrides: Partial<PlayerTimeline> = {}): OwnGame => ({
  ended_at,
  timeline: timeline(overrides),
});

/** `n` events of one kind at `minute`. */
export const events = (kind: "death" | "kill" | "assist" | "ward", minute: number, n = 1): TimelineEvent[] =>
  Array.from({ length: n }, (_, i): TimelineEvent => {
    const at = minute * 60_000 + i * 1000;
    if (kind === "death") return { kind, at, x: 0, y: 0, killer: null };
    if (kind === "ward") return { kind, at };
    return { kind, at, x: 0, y: 0 };
  });

/** Skill points in this order of slots, a level apart. */
export const skills = (slots: number[]): TimelineEvent[] =>
  slots.map((slot, i) => ({ kind: "skill", at: (i + 1) * 60_000, slot }));

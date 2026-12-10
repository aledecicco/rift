import type { PlayerTimeline } from "./types";
import { before } from "./wins";

/** Games before habits are looked for. */
export const MIN_GAMES = 15;
/** Share of games a habit must show up in to be the player's. */
export const FREQUENT = 0.3;
/** How much lower the win rate must be in games with the habit for it to be worth a word. */
export const COSTLY = 0.05;

const MINUTE = 60_000;

/**
 * A known mistake, checked game by game. Each comes from common coaching advice and is read from
 * the timeline alone, so it holds for every champion it applies to.
 */
export interface Habit {
  id: string;
  /** What the player does, as a label. */
  title: string;
  /** What to try instead. */
  advice: string;
  /** `null` when the game cannot tell. */
  shows: (t: PlayerTimeline) => boolean | null;
}

const deaths = (t: PlayerTimeline) => t.events.filter((e) => e.kind === "death");
const kills = (t: PlayerTimeline) => t.events.filter((e) => e.kind === "kill");

/** The habits Rift looks for. Added by hand, each with its reason. */
export const HABITS: Habit[] = [
  {
    id: "early_death",
    title: "Death before 5:00",
    advice: "Respect level 2 and 3 spikes, and play the first waves for farm, not kills.",
    shows: (t) => before(t, "death", 5) > 0,
  },
  {
    id: "dies_after_kill",
    title: "Death within 30 s of a kill",
    advice: "After a kill, back or push the wave out; staying on low health hands the kill back.",
    shows: (t) => {
      const mine = kills(t);
      if (mine.length === 0) return null;
      return deaths(t).some((d) => mine.some((k) => d.at > k.at && d.at - k.at <= 30_000));
    },
  },
  {
    id: "no_early_ward",
    title: "No ward before 4:00",
    advice: "Ward the river before the enemy jungler's first clear ends, around 3:15.",
    shows: (t) => (t.duration >= 5 * 60 ? !t.events.some((e) => e.kind === "ward" && e.at < 4 * MINUTE) : null),
  },
  {
    id: "late_ultimate",
    title: "Ultimate not taken at 6",
    advice: "Level your ultimate the moment you reach 6: it is the biggest power spike of the lane.",
    shows: (t) => {
      const skills = t.events.filter((e) => e.kind === "skill");
      const sixth = skills[5];
      return sixth && sixth.kind === "skill" ? sixth.slot !== 4 : null;
    },
  },
  {
    id: "lead_thrown",
    title: "Lost a 2,000 gold lead",
    advice: "With a lead, group for objectives and stop taking fights without vision.",
    shows: (t) => (Math.max(0, ...t.gold_lead) >= 2000 ? !t.win : null),
  },
  {
    id: "behind_after_death",
    title: "Behind in CS after an early death",
    advice: "After an early death, take the safe farm under your tower instead of contesting the wave.",
    shows: (t) => {
      const [mine, theirs] = [t.me[9], t.opponent[9]];
      if (!mine || !theirs || before(t, "death", 10) === 0) return null;
      return mine.cs < theirs.cs - 10;
    },
  },
];

export interface FoundHabit {
  habit: Habit;
  /** Games the habit could show in, and showed in. */
  games: number;
  shown: number;
  /** Win rate in games with the habit, and in games without it. */
  withIt: number;
  without: number;
}

/** The habits that show up often in the player's games and cost them, the costliest first. */
export function habits(games: PlayerTimeline[]): FoundHabit[] {
  if (games.length < MIN_GAMES) return [];
  return HABITS.flatMap((habit) => {
    const read = games.flatMap((t) => {
      const shows = habit.shows(t);
      return shows === null ? [] : [{ shows, win: t.win }];
    });
    const shown = read.filter((r) => r.shows);
    const clean = read.filter((r) => !r.shows);
    if (shown.length === 0 || clean.length === 0 || shown.length / read.length < FREQUENT) return [];
    const rate = (rs: typeof read) => rs.filter((r) => r.win).length / rs.length;
    const [withIt, without] = [rate(shown), rate(clean)];
    // A habit that loses games by definition, like throwing a lead, counts when it is frequent.
    if (habit.id !== "lead_thrown" && withIt > without - COSTLY) return [];
    return [{ habit, games: read.length, shown: shown.length, withIt, without }];
  }).sort((a, b) => b.without - b.withIt - (a.without - a.withIt));
}

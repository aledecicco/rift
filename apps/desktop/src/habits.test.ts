import { describe, expect, test } from "vitest";
import { HABITS, habits } from "./habits";
import { events, minute, skills, timeline } from "./testing/timelines";

const shows = (id: string, t: ReturnType<typeof timeline>) => HABITS.find((h) => h.id === id)?.shows(t);

describe("habits", () => {
  test("each detector reads its mistake from the timeline", () => {
    expect(shows("early_death", timeline({ events: events("death", 3) }))).toBe(true);
    expect(shows("early_death", timeline())).toBe(false);
    expect(shows("dies_after_kill", timeline({ events: [...events("kill", 8), ...events("death", 8.4)] }))).toBe(true);
    expect(shows("dies_after_kill", timeline({ events: events("kill", 8) }))).toBe(false);
    expect(shows("dies_after_kill", timeline())).toBeNull();
    expect(shows("no_early_ward", timeline({ events: events("ward", 3) }))).toBe(false);
    expect(shows("no_early_ward", timeline({ duration: 200 }))).toBeNull();
    expect(shows("late_ultimate", timeline({ events: skills([1, 2, 3, 1, 1, 1]) }))).toBe(true);
    expect(shows("late_ultimate", timeline({ events: skills([1, 2, 3, 1, 1, 4]) }))).toBe(false);
    expect(shows("late_ultimate", timeline())).toBeNull();
    expect(shows("lead_thrown", timeline({ win: false, gold_lead: [2500, -100] }))).toBe(true);
    expect(shows("lead_thrown", timeline({ win: false }))).toBeNull();
    const behind = Array.from({ length: 30 }, (_, i) => minute(i === 9 ? 40 : 0));
    expect(shows("behind_after_death", timeline({ me: behind, events: events("death", 6) }))).toBe(true);
    expect(shows("behind_after_death", timeline())).toBeNull();
  });

  test("names the frequent, costly ones, the costliest first", () => {
    const games = Array.from({ length: 20 }, (_, i) => {
      const early = i < 8;
      return timeline({
        win: early ? i < 2 : i % 3 !== 0,
        events: [...(early ? events("death", 2) : []), ...events("ward", 2)],
      });
    });
    const found = habits(games);
    expect(found.map((f) => f.habit.id)).toEqual(["early_death"]);
    expect(found[0]).toMatchObject({ games: 20, shown: 8, withIt: 0.25 });
    expect(habits(games.slice(0, 10))).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { happenedText, laneText, listed, story, summary, swings, swingText } from "./story";
import { events, minute, timeline } from "./testing/timelines";
import type { TimelineEvent } from "./types";

const monster = (at: number, name: string, ours: boolean): TimelineEvent => ({
  kind: "monster",
  at,
  monster: name,
  ours,
});
const tower = (at: number, ours: boolean): TimelineEvent => ({ kind: "building", at, ours });
/** A lead that holds `gold` from the end of each minute named, 0 before the first. */
const lead = (steps: [number, number][], minutes = 30) =>
  Array.from({ length: minutes }, (_, i) => steps.filter(([m]) => m <= i + 1).at(-1)?.[1] ?? 0);

describe("swings", () => {
  it("finds the minutes the gold moved most, apart from each other, in the order they came", () => {
    const t = timeline({
      gold_lead: lead([
        [5, 500],
        [8, 2_600],
        [20, 2_400],
        [22, -900],
      ]),
      events: [
        ...events("kill", 7, 2),
        ...events("assist", 7),
        tower(7.5 * 60_000, true),
        ...events("death", 21, 2),
        monster(21.5 * 60_000, "BARON_NASHOR", false),
        tower(21.6 * 60_000, false),
      ],
    });
    const found = swings(t);
    expect(found.map((s) => [s.from, s.to, s.change])).toEqual([
      [6, 8, 2_100],
      [20, 22, -3_300],
    ]);
    expect(swingText(found[0] as never)).toBe("Your team gained 2,100 gold on the enemy.");
    expect(happenedText((found[0] as never as { happened: never }).happened)).toEqual([
      "You got 2 kills and an assist.",
      "Your team took a tower.",
    ]);
    expect(swingText(found[1] as never)).toBe("The enemy gained 3,300 gold on your team.");
    expect(happenedText((found[1] as never as { happened: never }).happened)).toEqual([
      "You died 2 times.",
      "The enemy took Baron and a tower.",
    ]);
  });

  it("tells at most three, and none in a game the gold never moved in", () => {
    expect(swings(timeline())).toEqual([]);
    const jumpy = timeline({
      gold_lead: lead([
        [3, 2_000],
        [6, 0],
        [9, 2_000],
        [12, 0],
        [15, 2_500],
      ]),
    });
    expect(swings(jumpy)).toHaveLength(3);
  });
});

describe("story", () => {
  it("reads the lane at ten minutes against the lane opponent", () => {
    const me = Array.from({ length: 30 }, (_, i) => ({ ...minute((i + 1) * 7, (i + 1) * 400), level: 7 }));
    const opponent = Array.from({ length: 30 }, (_, i) => ({ ...minute((i + 1) * 8, (i + 1) * 358), level: 6 }));
    const s = story(timeline({ me, opponent }), []);
    expect(s.lane).toEqual({ gold: 420, cs: -10, level: 1, verdict: "ahead" });
    expect(s.lane && laneText(s.lane)).toBe("420 gold ahead, 10 CS behind, 1 level ahead");
    expect(story(timeline({ opponent: [] }), []).lane).toBeNull();
  });

  it("names the deaths the enemy followed with an objective inside a minute", () => {
    const s = story(
      timeline({
        events: [
          ...events("death", 10),
          ...events("death", 18),
          monster(18.5 * 60_000, "DRAGON", false),
          monster(18.9 * 60_000, "DRAGON", true),
          monster(25 * 60_000, "BARON_NASHOR", false),
        ],
      }),
      [],
    );
    expect(s.costly).toEqual([{ at: 1_080, lost: ["a dragon"] }]);
  });

  it("puts the player's numbers beside the middle of their other games on the champion, from five games", () => {
    const game = (id: string, goldAtTen: number, deaths: number, champion = 103) =>
      timeline({
        match_id: id,
        champion,
        me: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 7, i === 9 ? goldAtTen : (i + 1) * 300)),
        events: events("death", 12, deaths),
      });
    const others = [3_000, 3_100, 3_200, 3_300, 3_400].map((g, i) => game(`m${i}`, g, i));
    const mine = game("mine", 3_650, 5);
    expect(story(mine, [...others, mine, game("other", 9_000, 9, 1)]).usual).toEqual([
      { label: "Gold at 10:00", yours: 3_650, usual: 3_200, more: true },
      { label: "Gold at 15:00", yours: 4_500, usual: 4_500, more: true },
      { label: "CS at 15:00", yours: 105, usual: 105, more: true },
      { label: "Deaths", yours: 5, usual: 2, more: false },
    ]);
    expect(story(mine, others.slice(0, 4)).usual).toEqual([]);
  });

  it("sums the game up from its largest lead or deficit and its result", () => {
    const comeback = story(
      timeline({
        gold_lead: lead([
          [10, -3_200],
          [25, 1_000],
        ]),
      }),
      [],
    );
    expect(summary(comeback, true)).toBe("You won from 3,200 gold behind at 10:00.");
    const thrown = story(
      timeline({
        gold_lead: lead([
          [17, 3_100],
          [25, -500],
        ]),
      }),
      [],
    );
    expect(summary(thrown, false)).toBe("You lost from 3,100 gold ahead at 17:00.");
    expect(summary(story(timeline({ gold_lead: lead([[17, 3_100]]) }), []), true)).toBe(
      "Your team led by up to 3,100 gold, at 17:00.",
    );
    expect(summary(story(timeline({ gold_lead: lead([[12, -2_000]]) }), []), false)).toBe(
      "Your team trailed by up to 2,000 gold, at 12:00.",
    );
    expect(summary(story(timeline(), []), true)).toBeNull();
  });
});

describe("listed", () => {
  it("counts what repeats and joins the rest", () => {
    expect(listed(["a dragon", "a dragon", "Baron", "a tower"])).toBe("2 dragons, Baron and a tower");
    expect(listed(["an epic monster"])).toBe("an epic monster");
    expect(listed([])).toBe("");
  });
});

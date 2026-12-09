import { beforeEach, describe, expect, test } from "vitest";
import {
  DEVIATION_TEXT,
  deviations,
  type Experiment,
  fromBuild,
  loadExperiments,
  maxOrderOf,
  report,
  saveExperiments,
} from "./experiments";
import { own, skills, timeline } from "./testing/timelines";
import type { BuildView, TimelineEvent } from "./types";

const plan: Experiment = {
  id: "x",
  champion: 103,
  role: "MIDDLE",
  started: 100,
  items: [
    { id: 6655, name: "Luden's Companion" },
    { id: 3020, name: "Sorcerer's Shoes" },
    { id: 4645, name: "Shadowflame" },
  ],
  maxOrder: ["Q", "E", "W"],
  keystone: { id: 8112, name: "Electrocute" },
};

const bought = (...items: number[]): TimelineEvent[] =>
  items.map((item, i) => ({ kind: "bought", at: (i + 1) * 300_000, item }));
// Q to five points first, then E.
const qThenE = skills([1, 3, 2, 1, 1, 4, 1, 1, 3, 3, 4, 3, 3]);

describe("experiments", () => {
  beforeEach(() => localStorage.clear());

  test("follows a game that kept the plan, and names each way another strayed", () => {
    expect(deviations(plan, timeline({ events: [...bought(6655, 3020, 4645), ...qThenE] }))).toEqual([]);
    const strayed = timeline({ runes: [8229], events: [...bought(3020, 6655), ...skills([3, 3, 3, 3, 3])] });
    expect(deviations(plan, strayed).map((d) => DEVIATION_TEXT(d, "Electrocute"))).toEqual([
      "never bought Shadowflame",
      "bought Sorcerer's Shoes before Luden's Companion",
      "maxed E",
      "ran another keystone than Electrocute",
    ]);
    expect(maxOrderOf(timeline({ events: qThenE }))).toEqual(["Q", "E"]);
  });

  test("reports followed and strayed games against the games before", () => {
    const kept = [...bought(6655, 3020, 4645), ...qThenE];
    const games = [
      own(50, { win: false }),
      own(60, { win: true }),
      own(150, { win: true, events: kept }),
      own(160, { win: true, events: kept }),
      own(170, { win: false, events: bought(3020) }),
      own(180, { champion: 62, events: kept }),
    ];
    const r = report(plan, games);
    expect(r.followed).toEqual({ games: 2, wins: 2 });
    expect(r.strayed.map((s) => s.game.ended_at)).toEqual([170]);
    expect(r.baseline).toEqual({ games: 2, wins: 1 });
  });

  test("starts from this patch's build, and keeps experiments between visits", () => {
    const build = {
      role: "MIDDLE",
      page: { primary_style: 8100, sub_style: 8200, perks: [8112] },
      primary: {
        id: 8100,
        name: "Domination",
        icon: "",
        runes: [{ id: 8112, name: "Electrocute", icon: "", summary: "" }],
      },
      skill_order: ["Q", "E", "W", "Q", "Q", "R", "Q", "E", "Q", "E", "R", "E", "E", "W", "W", "R", "W", "W"],
      core_items: [
        { id: 6655, name: "Luden's Companion", gold: 2900 },
        { id: 3020, name: "Sorcerer's Shoes", gold: 1100 },
        { id: 4645, name: "Shadowflame", gold: 3200 },
        { id: 3089, name: "Rabadon's Deathcap", gold: 3600 },
      ],
    } as unknown as BuildView;
    const exp = fromBuild(103, build, 1000);
    expect(exp).toMatchObject({
      champion: 103,
      role: "MIDDLE",
      started: 1000,
      maxOrder: ["Q", "E", "W"],
      keystone: { id: 8112 },
    });
    expect(exp.items.map((i) => i.id)).toEqual([6655, 3020, 4645]);
    expect(fromBuild(103, { ...build, page: { ...build.page, perks: [1] } }, 1).keystone).toBeNull();

    expect(loadExperiments()).toEqual([]);
    saveExperiments([exp]);
    expect(loadExperiments()).toEqual([exp]);
    localStorage.setItem("rift.experiments", "{broken");
    expect(loadExperiments()).toEqual([]);
  });
});

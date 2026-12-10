import { describe, expect, test } from "vitest";
import { against, lines, timeline } from "./liveMoments";
import { liveView } from "./testing/fixtures";
import type { LiveTrack, Objective } from "./types";

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);

describe("timeline", () => {
  test("puts the player's takedowns, deaths, objectives and items newest first, each with its side", () => {
    const lines = timeline(liveView(), name).map((e) => [e.at, e.tone, e.text, ...e.calls]);
    expect(lines).toEqual([
      [560, "theirs", "Lost a tower"],
      [540, "theirs", "Executed"],
      [500, "ours", "Killed Wukong", "Double kill", "Ace"],
      [480, "item", "Built Luden's Echo"],
      [420, "theirs", "Lost 3 voidgrubs"],
      [330, "theirs", "Killed by Wukong", "2 on you"],
      [300, "ours", "Took Ocean Dragon", "Stolen"],
      [260, "ours", "Assist on Wukong"],
      [200, "ours", "Killed Wukong"],
    ]);
  });

  test("marks each line with its champion, item or objective, under a key that holds while the game runs", () => {
    const entries = timeline(liveView(), name);
    expect(entries.map((e) => e.mark.kind)).toEqual([
      "objective",
      "executed",
      "champion",
      "item",
      "objective",
      "champion",
      "objective",
      "champion",
      "champion",
    ]);
    const later = timeline(liveView({ at: 700, built: [] }), name);
    const keys = (all: typeof entries) => all.filter((e) => e.tone !== "item").map((e) => e.key);
    expect(keys(later)).toEqual(keys(entries));
    expect(new Set(keys(entries)).size).toBe(8);
  });

  test("names every objective, and a same-second trade comes latest first", () => {
    const objectives: [Objective, number, string][] = [
      ["inhibitor", 1, "Took an inhibitor"],
      ["voidgrub", 1, "Took a voidgrub"],
      ["herald", 1, "Took the Herald"],
      ["baron", 1, "Took Baron"],
      ["cloud_dragon", 1, "Took Cloud Dragon"],
      ["infernal_dragon", 1, "Took Infernal Dragon"],
      ["mountain_dragon", 1, "Took Mountain Dragon"],
      ["hextech_dragon", 1, "Took Hextech Dragon"],
      ["chemtech_dragon", 1, "Took Chemtech Dragon"],
      ["elder_dragon", 1, "Took Elder Dragon"],
      ["dragon", 1, "Took a dragon"],
    ];
    const view = liveView({
      feed: objectives.map(([objective, count], i) => ({
        kind: "objective",
        at: 100 + i,
        objective,
        ours: true,
        stolen: false,
        count,
      })),
      deaths: [],
      built: [],
    });
    expect(timeline(view, name).map((e) => e.text)).toEqual(objectives.map(([, , text]) => text).toReversed());

    const trade = liveView({
      feed: [{ kind: "kill", at: 300, victim: "MonkeyKing", streak: 1, ace: false }],
      deaths: [{ at: 300, killer: "MonkeyKing", killer_level: 6, level: 6, enemies: 1, unspent_gold: 0 }],
      built: [],
    });
    expect(timeline(trade, name).map((e) => e.text)).toEqual(["Killed by Wukong", "Killed Wukong"]);
  });
});

describe("against", () => {
  const track = (you: [number, number][], usual: [number, number][]): LiveTrack => ({
    you: you.map(([at, value]) => ({ at, value })),
    usual: usual.map(([at, value]) => ({ at, value })),
    standing: "behind",
  });

  test("puts the number now beside the usual now, while the benchmark reaches it", () => {
    expect(
      against(
        track(
          [
            [60, 8],
            [75, 10],
          ],
          [
            [60, 6],
            [75, 7],
          ],
        ),
      ),
    ).toEqual({ you: 10, usual: 7, standing: "behind" });
    expect(
      against(
        track(
          [
            [60, 8],
            [75, 10],
          ],
          [[60, 6]],
        ),
      ),
    ).toEqual({ you: 10, usual: null, standing: "behind" });
    expect(against(track([], []))).toBeNull();
  });
});

describe("lines", () => {
  test("draws both numbers on one scale, time along and the number up from zero", () => {
    const drawn = lines(
      {
        you: [
          { at: 60, value: 5 },
          { at: 120, value: 10 },
        ],
        usual: [
          { at: 60, value: 4 },
          { at: 120, value: 8 },
        ],
        standing: null,
      },
      100,
      20,
    );
    expect(drawn).toEqual({ you: "50.0,10.0 100.0,0.0", usual: "50.0,12.0 100.0,4.0" });
    expect(lines({ you: [], usual: [], standing: null }, 100, 20)).toEqual({ you: "", usual: "" });
  });
});

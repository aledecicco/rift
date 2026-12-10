import { describe, expect, test } from "vitest";
import { lane, spikes } from "./lane";
import type { Benchmark, LivePlayer } from "./types";

const player = (champion: string, ally: boolean, position: LivePlayer["position"], is_me = false): LivePlayer => ({
  riot_id: null,
  champion,
  position,
  ally,
  is_me,
});

const bench = (...firsts: number[]): Benchmark => ({
  champion: 1,
  role: "MIDDLE",
  patch: "16.23",
  rank: "ALL",
  games: 1000,
  cs: [],
  gold: [],
  core_item_times: firsts.map((mid) => ({ low: mid - 60, mid, high: mid + 60 })),
});

describe("lane", () => {
  test("pairs the player with the enemy in their position", () => {
    const players = [
      player("Ahri", true, "MIDDLE", true),
      player("LeeSin", true, "JUNGLE"),
      player("Zed", false, "MIDDLE"),
      player("Vi", false, "JUNGLE"),
    ];
    expect(lane(players)?.opponent.champion).toBe("Zed");
    expect(lane([player("Ahri", true, null, true), player("Zed", false, "MIDDLE")])).toBeNull();
  });
});

describe("spikes", () => {
  test("orders both sides' first two items", () => {
    const all = spikes(bench(580, 900, 1300), bench(640, 1000));
    expect(all.map((s) => `${s.who}${s.item}@${s.at}`)).toEqual(["you1@580", "them1@640", "you2@900", "them2@1000"]);
    expect(spikes(bench(600), null).map((s) => s.who)).toEqual(["you"]);
  });
});

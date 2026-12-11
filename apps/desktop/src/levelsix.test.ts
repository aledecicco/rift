import { describe, expect, it } from "vitest";
import { spikes, spikeText } from "./levelsix";
import type { LevelSix } from "./types";

const six = (champion: number, before: number, after: number): LevelSix => ({ champion, combo: { before, after } });

describe("spikes", () => {
  it("tells each team's two largest gains at level 6, the largest first", () => {
    const found = [six(1, 300, 400), six(2, 300, 520), six(3, 350, 380), six(4, 400, 700), six(5, 300, 310)];
    expect(spikes(found, [1, 2, 3], [4, 5, 6]).map((s) => [s.champion, s.side])).toEqual([
      [4, "theirs"],
      [2, "yours"],
      [1, "yours"],
      [5, "theirs"],
    ]);
    expect(spikes(found, [], [6])).toEqual([]);
  });

  it("writes a gain as both numbers and the share gained", () => {
    expect(spikeText({ champion: 1, side: "yours", before: 388.4, after: 633.1 })).toBe(
      "388 at level 5, 633 at level 6 (+63%)",
    );
  });
});

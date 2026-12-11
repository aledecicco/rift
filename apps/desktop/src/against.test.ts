import { describe, expect, it } from "vitest";
import { effectLines, mostForGold } from "./against";
import type { ItemEffect } from "./types";

const none: ItemEffect = {
  combo: null,
  per_second: null,
  combo_taken: null,
  physical_dealt: null,
  magic_dealt: null,
  physical_taken: null,
  magic_taken: null,
  health: null,
};

describe("effectLines", () => {
  it("tells damage dealt as what lands before and after, with the gain", () => {
    expect(effectLines({ ...none, physical_dealt: { before: 147.6, after: 171.2 } })).toEqual([
      { kind: "dealt", label: "Your AD after their armor", text: "148 to 171 (+16%)" },
    ]);
    expect(effectLines({ ...none, magic_dealt: { before: 0, after: 79.7 } })).toEqual([
      { kind: "dealt", label: "Your AP after their magic resist", text: "0 to 80" },
    ]);
  });

  it("tells damage taken as the share it falls by, and health as it grows", () => {
    expect(
      effectLines({
        ...none,
        physical_taken: { before: 500, after: 440 },
        magic_taken: { before: 300, after: 246 },
        health: { before: 2_000, after: 2_350 },
      }),
    ).toEqual([
      { kind: "taken", label: "Their AD after your armor", text: "−12%" },
      { kind: "taken", label: "Their AP after your magic resist", text: "−18%" },
      { kind: "health", label: "Your health", text: "2,000 to 2,350 (+18%)" },
    ]);
  });

  it("leaves out what does not change a whole number", () => {
    expect(effectLines({ ...none, physical_dealt: { before: 100.1, after: 100.3 } })).toEqual([]);
    expect(effectLines(none)).toEqual([]);
  });

  it("tells what the abilities and attacks deal when the champion's abilities are known", () => {
    expect(
      effectLines({
        ...none,
        combo: { before: 812.2, after: 934.4 },
        per_second: { before: 240, after: 281 },
        magic_dealt: { before: 100, after: 180 },
      }),
    ).toEqual([
      { kind: "dealt", label: "Each ability once and an attack", text: "812 to 934 (+15%)" },
      { kind: "dealt", label: "Your damage a second", text: "240 to 281 (+17%)" },
    ]);
  });
});

describe("effectLines with their abilities", () => {
  it("tells what their abilities and attacks deal in place of their attack damage and ability power", () => {
    expect(
      effectLines({
        ...none,
        combo_taken: { before: 2_340, after: 2_010 },
        physical_taken: { before: 500, after: 440 },
        health: { before: 2_000, after: 2_350 },
      }),
    ).toEqual([
      { kind: "taken", label: "Each of their abilities once and an attack", text: "2,340 to 2,010 (−14%)" },
      { kind: "health", label: "Your health", text: "2,000 to 2,350 (+18%)" },
    ]);
  });
});

describe("mostForGold", () => {
  const option = (id: number, gold: number, combo: number, perSecond: number) => ({
    item: { id, name: String(id), gold },
    effect: {
      ...none,
      combo: combo ? { before: 1_000, after: 1_000 + combo } : null,
      per_second: perSecond ? { before: 200, after: 200 + perSecond } : null,
    },
  });

  it("marks the item that adds the most for each gold spent, a measure at a time", () => {
    const marks = mostForGold([option(1, 3_000, 150, 20), option(2, 2_000, 120, 30), option(3, 2_500, 0, 0)]);
    expect([...marks]).toEqual([[2, ["Most combo damage for its gold", "Most damage a second for its gold"]]]);
    const split = mostForGold([option(1, 3_000, 300, 20), option(2, 2_000, 120, 30)]);
    expect([...split]).toEqual([
      [1, ["Most combo damage for its gold"]],
      [2, ["Most damage a second for its gold"]],
    ]);
  });

  it("marks nothing with one item to compare, or a tie", () => {
    expect(mostForGold([option(1, 3_000, 150, 20), option(3, 2_500, 0, 0)]).size).toBe(0);
    expect(mostForGold([option(1, 2_000, 100, 0), option(2, 2_000, 100, 0)]).size).toBe(0);
  });
});

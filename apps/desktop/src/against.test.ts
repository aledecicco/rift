import { describe, expect, it } from "vitest";
import { effectLines, mostForGold } from "./against";
import type { ItemEffect } from "./types";

const none: ItemEffect = {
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
});

describe("mostForGold", () => {
  const option = (id: number, gold: number, effect: Partial<ItemEffect>) => ({
    item: { id, name: String(id), gold },
    effect: { ...none, ...effect },
  });

  it("marks the resist that takes the most off their damage, by how their damage splits", () => {
    // Armor that stops 20% of physical damage, magic resist that stops 25% of magic damage, for the same gold.
    const armor = option(1, 2_500, { physical_taken: { before: 500, after: 400 } });
    const resist = option(2, 2_500, { magic_taken: { before: 400, after: 300 } });
    const mark = "Takes the most off their damage for its gold";
    const physical = { physical: 0.7, magic: 0.25, pure: 0.05 };
    expect([...mostForGold([armor, resist], physical)]).toEqual([[1, [mark]]]);
    expect([...mostForGold([armor, resist], { physical: 0.3, magic: 0.65, pure: 0.05 })]).toEqual([[2, [mark]]]);
    expect(mostForGold([armor, resist]).size, "nothing without their split").toBe(0);
    expect(mostForGold([armor, option(3, 3_000, {})], physical).size, "one resist, nothing to compare").toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { effectLines } from "./against";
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

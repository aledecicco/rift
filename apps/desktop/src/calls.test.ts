import { describe, expect, it } from "vitest";
import { callChip, result, trackLabel } from "./calls";
import type { PatchCall } from "./types";

const call = (overrides: Partial<PatchCall> = {}): PatchCall => ({
  id: 103,
  slug: "Ahri",
  name: "Ahri",
  role: "MIDDLE",
  before: { games: 5_000, rate: 50.2 },
  direction: "up",
  predicted: 1.2,
  now: { games: 1_240, rate: 51.0 },
  margin: 0.5,
  track: [],
  ...overrides,
});

describe("calls", () => {
  it("says which way a call goes, and by how much once calls have a size", () => {
    expect(callChip(call())).toEqual({ kind: "up", text: "Up 1.2" });
    expect(callChip(call({ predicted: -0.8, direction: "down" }))).toEqual({ kind: "down", text: "Down 0.8" });
    expect(callChip(call({ predicted: null }))).toEqual({ kind: "up", text: "Up" });
    expect(callChip(call({ predicted: null, direction: null }))).toEqual({ kind: "either", text: "Either way" });
  });

  it("sets the patch's own win rate against the call", () => {
    expect(result(call())).toEqual({ kind: "right", off: "0.4 off" });
    expect(result(call({ now: { games: 900, rate: 49.0 } }))).toEqual({ kind: "wrong", off: "2.4 off" });
    expect(result(call({ predicted: null }))).toEqual({ kind: "right", off: null });
    expect(result(call({ predicted: null, direction: "down" }))).toEqual({ kind: "wrong", off: null });
    expect(result(call({ predicted: null, direction: null }))).toEqual({ kind: null, off: null });
    expect(result(call({ margin: 0.9 })), "0.8 up, inside what chance leaves").toEqual({
      kind: "close",
      off: "0.4 off",
    });
    expect(result(call({ now: null }))).toBeNull();
  });

  it("says a call's days in words, with the call when it names a rate", () => {
    const track = [
      { day: 2, games: 220, rate: 52.2 },
      { day: 3, games: 600, rate: 51.2 },
      { day: 6, games: 1_240, rate: 51.0 },
    ];
    expect(trackLabel(call({ track }))).toBe("Day 2: 52.2%. Day 6: 51.0%. Predicted 51.4%.");
    expect(trackLabel(call({ track, predicted: null }))).toBe("Day 2: 52.2%. Day 6: 51.0%.");
    expect(trackLabel(call({ track: track.slice(0, 1) }))).toBeNull();
    expect(trackLabel(call())).toBeNull();
  });
});

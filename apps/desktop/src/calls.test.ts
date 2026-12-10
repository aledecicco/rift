import { describe, expect, it } from "vitest";
import { callText, outcome } from "./calls";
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
  ...overrides,
});

describe("calls", () => {
  it("writes a sized call as the win rate called, with the change", () => {
    expect(callText(call())).toBe("51.4% (+1.2)");
    expect(callText(call({ predicted: -0.8, direction: "down" }))).toBe("49.4% (−0.8)");
  });

  it("writes a call without a size as the way it goes", () => {
    expect(callText(call({ predicted: null }))).toBe("Up");
    expect(callText(call({ predicted: null, direction: "down" }))).toBe("Down");
    expect(callText(call({ predicted: null, direction: null }))).toBe("Either way");
  });

  it("sets the patch's own win rate against the call", () => {
    expect(outcome(call())).toEqual({ kind: "off", text: "−0.4" });
    expect(outcome(call({ now: { games: 900, rate: 52.0 } }))).toEqual({ kind: "off", text: "+0.6" });
    expect(outcome(call({ predicted: null }))).toEqual({ kind: "right", text: "As called" });
    expect(outcome(call({ predicted: null, direction: "down" }))).toEqual({ kind: "wrong", text: "Not as called" });
    expect(outcome(call({ predicted: null, direction: null }))).toBeNull();
    expect(outcome(call({ now: null }))).toBeNull();
  });
});

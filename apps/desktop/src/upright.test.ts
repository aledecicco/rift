import { describe, expect, it } from "vitest";
import { pickKind, slice, streakName } from "./upright";

describe("story", () => {
  it("takes the upright middle of a wide frame, at its full height", () => {
    expect(slice(1920, 1080)).toEqual({ x: 656.25, y: 0, width: 607.5, height: 1080 });
    expect(slice(2560, 1440)).toEqual({ x: 875, y: 0, width: 810, height: 1440 });
    // A frame already narrower than a story keeps its width.
    expect(slice(900, 1920)).toEqual({ x: 0, y: 160, width: 900, height: 1600 });
  });

  it("records MP4 where the machine can, else WebM", () => {
    expect(pickKind(() => true)?.extension).toBe("mp4");
    expect(pickKind((mime) => mime.startsWith("video/webm"))).toEqual({
      mime: "video/webm;codecs=vp9",
      extension: "webm",
    });
    expect(pickKind(() => false)).toBeNull();
  });

  it("names a streak as the game does", () => {
    expect([1, 2, 3, 4, 5].map(streakName)).toEqual(["Kill", "Double kill", "Triple kill", "Quadra kill", "Pentakill"]);
    expect(streakName(7)).toBe("7 kills");
    expect(streakName(0)).toBeNull();
  });
});

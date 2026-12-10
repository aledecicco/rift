import { describe, expect, test } from "vitest";
import { AFTER_MS, livePhase } from "./phase";
import { loadingScreen, midDraft } from "./testing/fixtures";
import { game } from "./testing/games";

const NOW = 1_800_000_000_000;

describe("livePhase", () => {
  test("puts champion select first, then a running game", () => {
    expect(livePhase(midDraft(), loadingScreen(), "playing", game({ ended_at: NOW }), NOW, null)).toBe("draft");
    expect(livePhase(null, loadingScreen(), "playing", game({ ended_at: NOW }), NOW, null)).toBe("game");
  });

  test("keeps to the game while it loads, before the game itself answers", () => {
    expect(livePhase(null, null, "in_game", game({ ended_at: NOW - 60_000 }), NOW, null)).toBe("game");
    expect(livePhase(null, null, null, undefined, NOW, null)).toBe("home");
  });

  test("stays on a game that just ended until it is old or the player moves on", () => {
    const fresh = game({ ended_at: NOW - 60_000 });
    expect(livePhase(null, null, "playing", fresh, NOW, null)).toBe("after");
    expect(livePhase(null, null, "playing", fresh, NOW, fresh.ended_at)).toBe("home");
    expect(livePhase(null, null, "playing", game({ ended_at: NOW - AFTER_MS }), NOW, null)).toBe("home");
    expect(livePhase(null, null, "playing", undefined, NOW, null)).toBe("home");
  });
});

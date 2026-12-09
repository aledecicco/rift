import { cleanup, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { TiltGuard } from "./TiltGuard";
import { game } from "./testing/games";
import type { GameRecord } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const HALF_HOUR = 30 * 60_000;

function serve(games: GameRecord[]) {
  mockIPC((cmd) => {
    if (cmd === "games") return games;
    throw new Error(`unexpected ${cmd}`);
  });
}

/** Ten evenings of a win then three losses, and tonight a win and two losses: newest first. */
function evenings(): GameRecord[] {
  const games: GameRecord[] = [];
  for (let day = 1; day <= 11; day++) {
    const results = day === 11 ? [true, false, false] : [true, false, false, false];
    results.forEach((won, i) => {
      games.push(game({ ended_at: new Date(2026, 0, day, 18).getTime() + (i + 1) * HALF_HOUR, seconds: 1800, won }));
    });
  }
  return games.reverse();
}

describe("TiltGuard", () => {
  test("says what the player's own games show about the situation they are in", async () => {
    const games = evenings();
    serve(games);
    render(() => <TiltGuard now={(games[0]?.ended_at ?? 0) + 5 * 60_000} />);
    const card = await screen.findByRole("region", { name: "Before you queue" });
    expect(card.textContent).toContain(
      "After 2 or more losses in a row you win 0.0% (likely 0.0%–27.8%, 10 games), against 33.3% otherwise.",
    );
  });

  test("stays quiet otherwise", async () => {
    const games = evenings();
    serve(games);
    render(() => <TiltGuard now={(games[0]?.ended_at ?? 0) + 3 * 60 * 60_000} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("region", { name: "Before you queue" })).toBeNull();
  });
});

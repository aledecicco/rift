import { cleanup, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { LanePlan } from "./LanePlan";
import { catalog } from "./testing/fixtures";
import { game } from "./testing/games";
import type { LivePlayer } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const players: LivePlayer[] = [
  { riot_id: null, champion: "Ahri", position: "MIDDLE", ally: true, is_me: true },
  { riot_id: null, champion: "MonkeyKing", position: "MIDDLE", ally: false, is_me: false },
];

const times = (first: number) => [
  { low: first - 60, mid: first, high: first + 60 },
  { low: first + 300, mid: first + 360, high: first + 420 },
];

describe("LanePlan", () => {
  test("shows the matchup, whose item lands first, and the player's own record", async () => {
    mockIPC((cmd, args) => {
      const slug = (args as { slug?: string }).slug;
      if (cmd === "benchmark")
        return {
          champion: 0,
          role: "MIDDLE",
          patch: "16.23",
          rank: "ALL",
          games: 900,
          cs: [],
          gold: [],
          core_item_times: times(slug === "Ahri" ? 560 : 620),
        };
      if (cmd === "matchups")
        return [
          {
            champion: 103,
            role: "MIDDLE",
            patch: "16.23",
            rank: "ALL",
            opponents: [{ opponent: 62, games: 400, wins: 220 }],
          },
        ];
      if (cmd === "games") return [game({ opponent: "MonkeyKing", won: false, note: "He all-ins at 6." })];
      throw new Error(`unexpected ${cmd}`);
    });
    render(() => <LanePlan players={players} catalog={catalog} rank="ALL" />);
    expect(await screen.findByText(/This patch Ahri wins 55.0% of this lane/)).toBeTruthy();
    expect(screen.getByText(/Your first item usually lands 60 s before Wukong's/)).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toContain("You, 1st item · 9:20");
    expect(await screen.findByText("He all-ins at 6.")).toBeTruthy();
    expect(screen.getByText("You against Wukong: 0W 1L")).toBeTruthy();
  });

  test("stays out of the way without a lane opponent", () => {
    mockIPC(() => null);
    const { container } = render(() => <LanePlan players={players.slice(0, 1)} catalog={catalog} rank="ALL" />);
    expect(container.textContent).toBe("");
  });
});

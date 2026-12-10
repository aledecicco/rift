import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LanePlan } from "./LanePlan";
import { catalog } from "./testing/fixtures";
import { game } from "./testing/games";
import type { LivePlayer } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const players: LivePlayer[] = [
  { riot_id: null, champion: "Ahri", position: "MIDDLE", ally: true, is_me: true, skin: null },
  { riot_id: null, champion: "MonkeyKing", position: "MIDDLE", ally: false, is_me: false, skin: 5 },
];

const times = (first: number) => [
  { low: first - 60, mid: first, high: first + 60 },
  { low: first + 300, mid: first + 360, high: first + 420 },
];

describe("LanePlan", () => {
  test("shows the lane's win rate, both sides' item times, and the player's own record", async () => {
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
    const onOpen = vi.fn();
    render(() => <LanePlan players={players} catalog={catalog} rank="ALL" onOpen={onOpen} />);
    const rate = (await screen.findByText("Lane win rate")).parentElement;
    expect(rate?.textContent).toBe("Lane win rate55.0%");
    expect(rate?.nextElementSibling?.textContent).toBe("this patch · 400 games");
    const opponent = screen.getByRole("button", { name: "Wukong" });
    expect(opponent.querySelector("img")?.getAttribute("src")).toBe(
      "https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/MonkeyKing_5.jpg",
    );
    opponent.click();
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
    const rows = within(screen.getByRole("table", { name: "Item times" })).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual(["Item times1st2nd", "You9:2015:20", "Wukong10:2016:20"]);
    expect(await screen.findByText("He all-ins at 6.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Your notes against Wukong" }).textContent).toMatch(
      /^You vs Wukong0W 1L/,
    );
  });

  test("marks a side's missing times and drops the table when neither side has any", async () => {
    let opponentTimes = true;
    mockIPC((cmd, args) => {
      const slug = (args as { slug?: string }).slug;
      if (cmd === "benchmark") {
        if (slug === "Ahri") throw "no benchmark";
        return opponentTimes
          ? {
              champion: 0,
              role: "MIDDLE",
              patch: "16.23",
              rank: "ALL",
              games: 900,
              cs: [],
              gold: [],
              core_item_times: times(620),
            }
          : null;
      }
      if (cmd === "matchups") return [];
      if (cmd === "games") return [];
      throw new Error(`unexpected ${cmd}`);
    });
    render(() => <LanePlan players={players} catalog={catalog} rank="ALL" onOpen={() => {}} />);
    const table = await screen.findByRole("table", { name: "Item times" });
    expect(
      within(table)
        .getAllByRole("row")
        .map((r) => r.textContent),
    ).toContain("You––");
    expect(screen.queryByText("Lane win rate")).toBeNull();
    cleanup();

    opponentTimes = false;
    render(() => <LanePlan players={players} catalog={catalog} rank="ALL" onOpen={() => {}} />);
    expect(await screen.findByRole("region", { name: "Lane plan" })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("stays out of the way without a lane opponent", () => {
    mockIPC(() => null);
    const { container } = render(() => (
      <LanePlan players={players.slice(0, 1)} catalog={catalog} rank="ALL" onOpen={() => {}} />
    ));
    expect(container.textContent).toBe("");
  });
});

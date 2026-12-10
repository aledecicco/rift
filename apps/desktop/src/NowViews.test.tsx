import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { GameNow } from "./NowViews";
import { ahriBuild, catalog } from "./testing/fixtures";
import { own } from "./testing/timelines";
import type { LivePlayer } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const players: LivePlayer[] = [
  { riot_id: null, champion: "Ahri", position: "MIDDLE", ally: true, is_me: true },
  { riot_id: null, champion: "MonkeyKing", position: "MIDDLE", ally: false, is_me: false },
];

function serve() {
  mockIPC((cmd) => {
    switch (cmd) {
      case "build":
        return ahriBuild("MIDDLE");
      case "benchmark":
        return null;
      case "matchups":
      case "games":
        return [];
      case "goals":
        return { goal: { kind: "deaths", max: 4 }, results: [], streak: 0 };
      case "timelines": {
        const badges = [{ id: "matrix", title: "Matrix", description: "Dodged 10 skillshots at the last moment" }];
        return { available: true, missing: 0, games: [own(1, { badges }), own(2, { badges })] };
      }
    }
    throw new Error(`unexpected command ${cmd}`);
  });
}

const regions = () =>
  screen
    .getAllByRole("region")
    .map((r) => r.getAttribute("aria-label"))
    .filter((name) => ["Your game", "Build", "Lane plan", "Live game"].includes(name ?? ""));

describe("GameNow", () => {
  test("puts the player's champion, goal and badge runs, their build and their lane above both teams", async () => {
    serve();
    render(() => (
      <GameNow players={players} catalog={catalog} rank="ALL" region="EUW1" onOpen={() => {}} onOpenPlayer={() => {}} />
    ));

    const stage = within(screen.getByRole("region", { name: "Your game" }));
    expect(stage.getByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect((await stage.findByRole("region", { name: "Focus goal" })).textContent).toBe(
      "Focus goalAt most 4 deaths in the game",
    );
    expect((await stage.findByRole("region", { name: "Badge runs" })).textContent).toBe("Badge runsMatrix2 in a row");
    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "vs Wukong" })).toBeTruthy();
    expect(regions()).toEqual(["Your game", "Build", "Lane plan", "Live game"]);
  });

  test("shows only the teams when the player is not among them", () => {
    serve();
    render(() => (
      <GameNow
        players={players.slice(1)}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));
    expect(regions()).toEqual(["Live game"]);
  });
});

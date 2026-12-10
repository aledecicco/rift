import { cleanup, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { GameNow } from "./NowViews";
import { ahriBuild, catalog } from "./testing/fixtures";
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
  test("puts the player's champion, their build and their lane above both teams", async () => {
    serve();
    render(() => <GameNow players={players} catalog={catalog} rank="ALL" region="EUW1" onOpenPlayer={() => {}} />);

    expect(await screen.findByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "vs Wukong" })).toBeTruthy();
    expect(regions()).toEqual(["Your game", "Build", "Lane plan", "Live game"]);
  });

  test("shows only the teams when the player is not among them", () => {
    serve();
    render(() => (
      <GameNow players={players.slice(1)} catalog={catalog} rank="ALL" region="EUW1" onOpenPlayer={() => {}} />
    ));
    expect(regions()).toEqual(["Live game"]);
  });
});

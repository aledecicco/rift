import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { GamesPage } from "./GamesPage";
import { ownLines } from "./gameline";
import { catalog } from "./testing/fixtures";
import { game } from "./testing/games";
import type { GameRecord } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const NOW = 1_700_000_000_000;

function page(records: GameRecord[], selected?: number) {
  mockIPC(() => null, { shouldMockEvents: true });
  const lines = ownLines({ region: "EUW1", records, timelines: [], matches: [] }, catalog);
  return render(() => (
    <GamesPage
      catalog={catalog}
      games={lines}
      detail={{ owner: null, online: false, rarity: new Map(), onChange: () => {} }}
      selected={selected}
      now={() => NOW}
    />
  ));
}

const rows = () => [...document.querySelectorAll(".game-rows > .game-row")] as HTMLElement[];
const opened = () =>
  rows().filter((r) => r.querySelector(".game-line .name")?.getAttribute("aria-expanded") === "true");

describe("GamesPage", () => {
  test("lists every game as a row, each closed until opened, as on a profile", async () => {
    page([game(), game({ ended_at: NOW - 3_600_000, champion: "MonkeyKing", won: false })]);
    expect(rows().map((r) => r.querySelector(".name")?.textContent)).toEqual(["Ahri", "Wukong"]);
    expect(opened()).toEqual([]);
    await userEvent.setup().click(within(rows()[0] as HTMLElement).getByRole("button", { name: "Ahri" }));
    expect(opened()).toEqual([rows()[0]]);
    expect(within(rows()[0] as HTMLElement).getByRole("region", { name: "Game review" })).toBeTruthy();
  });

  test("opens on the game it is given, scrolled to", async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    page([game(), game({ ended_at: NOW - 3_600_000, champion: "MonkeyKing", won: false })], NOW - 3_600_000);
    expect(opened().map((r) => r.querySelector(".name")?.textContent)).toEqual(["Wukong"]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(scrolled.mock.contexts).toEqual([rows()[1]]);

    await userEvent.setup().click(within(rows()[0] as HTMLElement).getByRole("button", { name: "Ahri" }));
    expect(opened()).toHaveLength(2);
  });

  test("says how games appear before there are any", () => {
    page([]);
    expect(screen.getByText(/Play a game with Crit open/)).toBeTruthy();
  });
});

import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { GameBuild } from "./GameBuild";
import { ahriBuild } from "./testing/fixtures";

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("GameBuild", () => {
  test("shows the core items in order, the max order and the rune page, with nothing to import", async () => {
    const asked: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd !== "build") throw new Error(`unexpected command ${cmd}`);
      asked.push(args);
      return ahriBuild("MIDDLE");
    });
    render(() => <GameBuild slug="Ahri" position="MIDDLE" rank="GOLD" version="16.23.1" />);

    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    expect(asked).toEqual([{ slug: "Ahri", role: "MIDDLE", rank: "GOLD" }]);
    const core = within(screen.getByRole("list", { name: "Core items" })).getAllByRole("listitem");
    expect(core.map((li) => li.textContent)).toEqual([
      "Luden's Echo",
      "Sorcerer's Shoes",
      "Rabadon's Deathcap",
      "Void Staff",
    ]);
    expect(screen.getByText("Q › E › W")).toBeTruthy();
    expect(screen.getByText("Summon Aery")).toBeTruthy();
    const runes = screen.getAllByRole("img").map((img) => img.getAttribute("alt"));
    expect(runes).toEqual(expect.arrayContaining(["Manaflow Band", "Cosmic Insight", "Health"]));
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("says so when there is no build to show", async () => {
    mockIPC(() => {
      throw "no stats for this role";
    });
    render(() => <GameBuild slug="Ahri" position="JUNGLE" rank="ALL" version="16.23.1" />);
    expect(await screen.findByText("No build for this champion in this role.")).toBeTruthy();
  });
});

import { cleanup, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { GameBuild } from "./GameBuild";
import { ahriBuild } from "./testing/fixtures";

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("GameBuild", () => {
  test("shows the max order and the rune page, leaving the items to the live screen, with nothing to import", async () => {
    const asked: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd !== "build") throw new Error(`unexpected command ${cmd}`);
      asked.push(args);
      return ahriBuild("MIDDLE");
    });
    render(() => <GameBuild slug="Ahri" position="MIDDLE" rank="GOLD" worn={null} />);

    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    expect(screen.getByText("Build runes"), "the game has not said which runes the player wears").toBeTruthy();
    expect(asked).toEqual([{ slug: "Ahri", role: "MIDDLE", rank: "GOLD" }]);
    expect(screen.queryByText("Luden's Echo")).toBeNull();
    expect(screen.getByText("Q › E › W")).toBeTruthy();
    expect(screen.getByText("Summon Aery")).toBeTruthy();
    const runes = screen.getAllByRole("img").map((img) => img.getAttribute("alt"));
    expect(runes).toEqual(expect.arrayContaining(["Manaflow Band", "Cosmic Insight", "Health"]));
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("shows the runes the player wears in the game, not the build's, once the game names them", async () => {
    mockIPC(() => ahriBuild("MIDDLE"));
    // The player took the build's alternative into the game: Arcane Comet in place of Summon Aery.
    const { primary, secondary, shards } = ahriBuild("MIDDLE").alternatives[0] ?? ahriBuild("MIDDLE");
    render(() => <GameBuild slug="Ahri" position="MIDDLE" rank="GOLD" worn={{ primary, secondary, shards }} />);

    expect(await screen.findByText("Your runes")).toBeTruthy();
    expect(screen.getByText(primary.runes[0]?.name ?? "")).toBeTruthy();
    expect(primary.runes[0]?.name).not.toBe("Summon Aery");
    expect(screen.queryByText("Summon Aery")).toBeNull();
    expect(screen.getByText("Q › E › W"), "the max order is still the build's").toBeTruthy();
  });

  test("says so when there is no build to show", async () => {
    mockIPC(() => {
      throw "no stats for this role";
    });
    render(() => <GameBuild slug="Ahri" position="JUNGLE" rank="ALL" worn={null} />);
    expect(await screen.findByText("No build for this champion in this role.")).toBeTruthy();
  });
});

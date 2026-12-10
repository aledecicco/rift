import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LiveGamePanel } from "./LiveGamePanel";
import { caps, catalog, loadingScreen } from "./testing/fixtures";

afterEach(() => {
  cleanup();
  clearMocks();
});

/** Caps is ranked, Rekkles has no profile on the server. */
function serve() {
  const lookups: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "profile") throw new Error(`unexpected ${cmd}`);
    lookups.push(args);
    if ((args as { riotId: string }).riotId === "Caps#EUW") return caps();
    throw "no player Rekkles#EUW on this server";
  });
  return lookups;
}

const team = (label: string) => within(screen.getByRole("list", { name: label }));

describe("LiveGamePanel", () => {
  test("shows both teams with each player's rank and recent record", async () => {
    const lookups = serve();
    render(() => (
      <LiveGamePanel
        players={loadingScreen()}
        region="EUW1"
        catalog={catalog}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));

    expect(await team("Your team").findByText("Gold II · 54 LP")).toBeTruthy();
    expect(team("Your team").getByText("1W 1L recently")).toBeTruthy();
    expect(team("Your team").getByText("Ahri")).toBeTruthy();
    expect(team("Your team").getByText("Bot")).toBeTruthy();
    expect(
      team("Your team")
        .getAllByRole("img")
        .map((lane) => lane.getAttribute("aria-label")),
    ).toEqual(["Mid", "Top"]);
    expect(team("Enemy team").getByRole("img", { name: "Bot" })).toBeTruthy();
    expect(team("Enemy team").getByText("Wukong")).toBeTruthy();
    expect(await team("Enemy team").findByText("No profile")).toBeTruthy();
    const art = [...document.querySelectorAll(".team img")].map((img) => img.getAttribute("src")?.split("/").at(-1));
    expect(art, "each player in the skin they wear").toEqual(["Ahri_14.jpg", "MonkeyKing_0.jpg", "MonkeyKing_5.jpg"]);
    expect(lookups, "bots are never looked up").toEqual([
      { region: "EUW1", riotId: "Caps#EUW" },
      { region: "EUW1", riotId: "Rekkles#EUW" },
    ]);
  });

  test("says when a player is unranked", async () => {
    mockIPC(() => ({ ...caps(), ranked: [] }));
    render(() => (
      <LiveGamePanel
        players={loadingScreen().slice(0, 1)}
        region="EUW1"
        catalog={catalog}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));
    expect(await screen.findByText("Unranked")).toBeTruthy();
  });

  test("opens a player's profile and a champion's page", async () => {
    serve();
    const onOpen = vi.fn();
    const onOpenPlayer = vi.fn();
    const user = userEvent.setup();
    render(() => (
      <LiveGamePanel
        players={loadingScreen()}
        region="EUW1"
        catalog={catalog}
        onOpen={onOpen}
        onOpenPlayer={onOpenPlayer}
      />
    ));

    await user.click(screen.getByRole("button", { name: "Rekkles" }));
    expect(onOpenPlayer).toHaveBeenCalledWith("Rekkles#EUW");
    await user.click(team("Enemy team").getByRole("button", { name: "Wukong" }));
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
  });
});

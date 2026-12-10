import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ChampionPage } from "./ChampionPage";
import { ahriBuild } from "./testing/fixtures";
import type { TierRow } from "./tier";
import type { ChampionDetail } from "./types";

const ahri: ChampionDetail = {
  id: 103,
  slug: "Ahri",
  name: "Ahri",
  title: "the Nine-Tailed Fox",
  tags: ["Mage", "Assassin"],
  blurb: "A fox-like vastaya.",
  resource: "Mana",
  passive: { name: "Essence Theft", description: "Heals.\nMore on takedowns.", image: "Ahri_P.png" },
  spells: [
    {
      key: "Q",
      name: "Orb of Deception",
      description: "Sends out an orb.",
      cooldown: "7",
      cost: "55/65/75",
      range: "970",
      image: "AhriQ.png",
    },
    { key: "W", name: "Fox-Fire", description: "Fires.", cooldown: "9", cost: "30", range: null, image: "AhriW.png" },
    { key: "E", name: "Charm", description: "Charms.", cooldown: "12", cost: "60", range: "1000", image: "AhriE.png" },
    {
      key: "R",
      name: "Spirit Rush",
      description: "Dashes.",
      cooldown: "130",
      cost: null,
      range: null,
      image: "AhriR.png",
    },
  ],
};

const champion = {
  id: 103,
  slug: "Ahri",
  name: "Ahri",
  title: "",
  tags: ["Mage"],
  ratings: { attack: 3, magic: 8, defense: 4 },
};
const roles: TierRow[] = [
  {
    champion,
    role: "UTILITY",
    games: 120,
    winRate: 0.47,
    winLow: 0.38,
    winHigh: 0.56,
    tier: null,
    pickRate: 0.01,
    banRate: 0,
  },
  {
    champion,
    role: "MIDDLE",
    games: 900,
    winRate: 0.523,
    winLow: 0.49,
    winHigh: 0.556,
    tier: null,
    pickRate: 0.09,
    banRate: 0,
  },
];

afterEach(() => {
  cleanup();
  clearMocks();
});

function serve(response: ChampionDetail | string) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    asked.push({ cmd, ...(args as object) });
    if (cmd === "build") return ahriBuild();
    if (cmd === "benchmark") return null;
    if (cmd !== "champion") throw new Error(`unexpected command ${cmd}`);
    if (typeof response === "string") throw response;
    return response;
  });
  return asked;
}

describe("ChampionPage", () => {
  test("shows the kit with costs in the champion's resource", async () => {
    const asked = serve(ahri);
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));

    expect(await screen.findByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "champion", slug: "Ahri" });
    expect(screen.getByText("the Nine-Tailed Fox · Mage, Assassin")).toBeTruthy();
    expect(screen.getByText("Cooldown 7s · Cost 55/65/75 Mana · Range 970")).toBeTruthy();
    expect(screen.getByText("Cooldown 130s")).toBeTruthy();
    expect(screen.getByText(/Heals\.\s+More on takedowns\./)).toBeTruthy();

    const icons = [...document.querySelectorAll(".abilities img")].map((img) => img.getAttribute("src"));
    expect(icons[0]).toBe("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/passive/Ahri_P.png");
    expect(icons[1]).toBe("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/AhriQ.png");
  });

  test("lists roles by games played and builds the most played", async () => {
    const asked = serve(ahri);
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));
    await screen.findByRole("heading", { name: "Ahri" });

    const table = screen.getAllByRole("table")[0] as HTMLElement;
    const firstCells = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[0]?.textContent);
    expect(firstCells).toEqual(["Mid", "Support"]);
    expect(within(table).getByText("52.3% ±3.3")).toBeTruthy();
    expect(await screen.findByText("Q › E › W")).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "build", slug: "Ahri", role: "MIDDLE", rank: "ALL" });
    expect(await screen.findByText("Typical pace · Mid")).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "benchmark", slug: "Ahri", role: "MIDDLE", rank: "ALL" });
  });

  test("offers imports only during champion select", async () => {
    serve(ahri);
    const { unmount } = render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));
    expect(await screen.findByText("Q › E › W")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Import runes" })).toBeNull();
    unmount();

    render(() => <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport onBack={() => {}} />);
    expect(await screen.findByRole("button", { name: "Import runes" })).toBeTruthy();
  });

  test("says when a champion has no games at this rank, and shows no build", async () => {
    const asked = serve(ahri);
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={[]} canImport={false} onBack={() => {}} />
    ));
    expect(await screen.findByText("No games recorded for this champion at this rank.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Build" })).toBeNull();
    expect(asked.map((a) => (a as { cmd: string }).cmd)).not.toContain("build");
  });

  test("reports a failed load and still lets the user go back", async () => {
    serve("network: offline");
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={onBack} />
    ));

    expect(await screen.findByText(/Could not load this champion\. .*offline/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});

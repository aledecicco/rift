import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { flush } from "solid-js";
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
  vi.restoreAllMocks();
});

/** Each stat in a panel as its label, its value at each rank, and its unit. */
const stats = (panel: HTMLElement) =>
  within(panel)
    .queryAllByRole("definition")
    .map((dd) => [
      dd.previousElementSibling?.textContent,
      within(dd)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
      dd.lastElementChild?.tagName === "OL" ? null : dd.lastElementChild?.textContent,
    ]);

/** The kit's keys, apart from the build's tabs. */
const keys = () => within(screen.getByRole("tablist", { name: "Abilities" }));
const kitPanel = () => screen.getByRole("tabpanel", { name: /^[PQWER]/ });

function serve(response: ChampionDetail | string) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    asked.push({ cmd, ...(args as object) });
    if (cmd === "build") return ahriBuild();
    if (cmd === "games") return [];
    if (cmd === "benchmark") {
      const cs = Array.from({ length: 20 }, (_, i) => ({ low: i * 6, mid: (i + 1) * 7, high: i * 8 }));
      return {
        champion: 103,
        role: "MIDDLE",
        patch: "16.23",
        rank: "ALL",
        games: 900,
        cs,
        gold: [],
        core_item_times: [],
      };
    }
    if (cmd !== "champion") throw new Error(`unexpected command ${cmd}`);
    if (typeof response === "string") throw response;
    return response;
  });
  return asked;
}

describe("ChampionPage", () => {
  test("shows the kit as keys, the passive first, each spell's values per rank", async () => {
    const asked = serve(ahri);
    const user = userEvent.setup();
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));

    expect(await screen.findByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "champion", slug: "Ahri" });
    expect(screen.getByText("the Nine-Tailed Fox · Mage, Assassin")).toBeTruthy();

    const all = keys().getAllByRole("tab");
    expect(all.map((key) => key.textContent)).toEqual([
      "PEssence Theft",
      "QOrb of Deception",
      "WFox-Fire",
      "ECharm",
      "RSpirit Rush",
    ]);
    expect(all.map((key) => key.querySelector("img")?.getAttribute("src")).slice(0, 2)).toEqual([
      "https://ddragon.leagueoflegends.com/cdn/16.23.1/img/passive/Ahri_P.png",
      "https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/AhriQ.png",
    ]);
    const passive = screen.getByRole("tabpanel", { name: /Essence Theft/ });
    expect(within(passive).getByText(/Heals\.\s+More on takedowns\./)).toBeTruthy();
    expect(stats(passive)).toEqual([]);

    await user.click(keys().getByRole("tab", { name: /Orb of Deception/ }));
    expect(stats(screen.getByRole("tabpanel", { name: /Orb of Deception/ }))).toEqual([
      ["Cooldown", ["7"], "Sec"],
      ["Cost", ["55", "65", "75"], "Mana"],
      ["Range", ["970"], null],
    ]);
    expect(stats(kitPanel())).toHaveLength(3);
  });

  test("picks an ability by its letter or the arrow keys, but not while typing", async () => {
    serve(ahri);
    const user = userEvent.setup();
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));
    await screen.findByRole("tabpanel", { name: /Essence Theft/ });
    const shown = () => keys().getByRole("tab", { selected: true }).textContent;

    await user.keyboard("r");
    expect(stats(screen.getByRole("tabpanel", { name: /Spirit Rush/ }))).toEqual([["Cooldown", ["130"], "Sec"]]);

    await user.click(keys().getByRole("tab", { name: /Fox-Fire/ }));
    await user.keyboard("{ArrowRight}");
    expect(shown()).toBe("ECharm");
    expect(document.activeElement).toBe(keys().getByRole("tab", { name: /Charm/ }));
    await user.click(keys().getByRole("tab", { name: /Essence Theft/ }));
    await user.keyboard("{ArrowLeft}{Enter}");
    expect(shown()).toBe("RSpirit Rush");

    await user.keyboard("{Control>}q{/Control}");
    expect(shown()).toBe("RSpirit Rush");
    const field = document.createElement("input");
    document.body.append(field);
    await user.type(field, "qwe");
    expect(shown()).toBe("RSpirit Rush");
    field.remove();
    await user.keyboard("x");
    expect(shown()).toBe("RSpirit Rush");
  });

  test("plays Riot's clip of the picked ability on a muted loop, one at a time", async () => {
    serve(ahri);
    const user = userEvent.setup();
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));
    await screen.findByRole("tabpanel", { name: /Essence Theft/ });

    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
    const all = () => [...kitPanel().querySelectorAll("video")];
    const clip = () => kitPanel().querySelector("video[data-picked]") as HTMLVideoElement;
    const clips = "https://lol.dyn.riotcdn.net/x/videos/champion-abilities/0103";
    expect(
      all().map((video) => [video.getAttribute("src"), video.getAttribute("preload")]),
      "every clip loads with the page",
    ).toEqual(["P", "Q", "W", "E", "R"].map((slot) => [`${clips}/ability_0103_${slot}1.webm`, "auto"]));
    expect(clip().getAttribute("src")).toBe(`${clips}/ability_0103_P1.webm`);
    expect(clip().getAttribute("poster")).toBe(`${clips}/ability_0103_P1.jpg`);
    expect([clip().muted, clip().loop, clip().autoplay]).toEqual([true, true, true]);
    expect(all().filter((video) => video.autoplay)).toHaveLength(1);

    const charm = all()[3] as HTMLVideoElement;
    charm.currentTime = 2;
    await user.click(keys().getByRole("tab", { name: /Charm/ }));
    expect(clip(), "the picked clip is the one showing").toBe(charm);
    expect(charm.currentTime, "from its first frame").toBe(0);
    expect(play.mock.contexts).toEqual([charm]);
    expect(pause.mock.contexts, "the others stop").toEqual(all().filter((video) => video !== charm));
  });

  test("shows the icon for an ability whose clip does not load", async () => {
    serve(ahri);
    const user = userEvent.setup();
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));
    await screen.findByRole("tabpanel", { name: /Essence Theft/ });
    const icon = () => kitPanel().querySelector("img")?.getAttribute("src");

    const stack = () => kitPanel().querySelector(".clips-stack") as HTMLElement;
    fireEvent.error(kitPanel().querySelector("video") as HTMLVideoElement);
    flush();
    expect(stack().hidden).toBe(true);
    expect(icon()).toBe("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/passive/Ahri_P.png");

    await user.click(keys().getByRole("tab", { name: /Orb of Deception/ }));
    expect(stack().hidden).toBe(false);
    expect(kitPanel().querySelector("img")).toBeNull();
    await user.click(keys().getByRole("tab", { name: /Essence Theft/ }));
    expect(icon(), "a missing clip stays missing").toBe(
      "https://ddragon.leagueoflegends.com/cdn/16.23.1/img/passive/Ahri_P.png",
    );
  });

  test("shows the clip's still under reduced motion, and the icon when there is none", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    serve(ahri);
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));
    await screen.findByRole("tabpanel", { name: /Essence Theft/ });

    expect(window.matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(document.querySelector("video")).toBeNull();
    const still = kitPanel().querySelector("img") as HTMLImageElement;
    expect(still.getAttribute("src")).toBe(
      "https://lol.dyn.riotcdn.net/x/videos/champion-abilities/0103/ability_0103_P1.jpg",
    );
    fireEvent.error(still);
    flush();
    expect(kitPanel().querySelector("img")?.getAttribute("src")).toBe(
      "https://ddragon.leagueoflegends.com/cdn/16.23.1/img/passive/Ahri_P.png",
    );
  });

  test("lists roles by games played, and builds and paces the most played until another is picked", async () => {
    const asked = serve(ahri);
    const user = userEvent.setup();
    render(() => (
      <ChampionPage slug="Ahri" version="16.23.1" rank="ALL" roles={roles} canImport={false} onBack={() => {}} />
    ));
    await screen.findByRole("heading", { name: "Ahri" });

    const picks = within(screen.getByRole("list", { name: "Roles" })).getAllByRole("button");
    expect(picks.map((pick) => [pick.textContent, pick.getAttribute("aria-pressed")])).toEqual([
      ["Mid52.3%Win9.0%Pick", "true"],
      ["Support47.0%Win1.0%Pick", "false"],
    ]);
    expect(await screen.findByText("Q › E › W")).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "build", slug: "Ahri", role: "MIDDLE", rank: "ALL" });
    expect(await screen.findByRole("heading", { name: "Pace · Mid" })).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "benchmark", slug: "Ahri", role: "MIDDLE", rank: "ALL" });

    await user.click(screen.getByRole("button", { name: /^Support/ }));
    expect(screen.getByRole("button", { name: /^Support/ }).getAttribute("aria-pressed")).toBe("true");
    expect(await screen.findByRole("heading", { name: "Pace · Support" })).toBeTruthy();
    expect(asked).toContainEqual({ cmd: "build", slug: "Ahri", role: "UTILITY", rank: "ALL" });
    expect(asked).toContainEqual({ cmd: "benchmark", slug: "Ahri", role: "UTILITY", rank: "ALL" });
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
    expect(await screen.findByText("No games for this champion at this rank.")).toBeTruthy();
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

    expect(await screen.findByText(/Could not load this champion: .*offline/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});

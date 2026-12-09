import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { App } from "./App";
import { ahriBuild, caps, loadingScreen, midDraft } from "./testing/fixtures";
import type { Catalog, ChampSelect, LivePlayer, RankFilter, StatsResponse } from "./types";

const catalog: Catalog = {
  version: "16.23.1",
  patch: "16.23",
  champions: [
    {
      id: 103,
      slug: "Ahri",
      name: "Ahri",
      title: "the Nine-Tailed Fox",
      tags: ["Mage", "Assassin"],
      ratings: { attack: 3, magic: 8, defense: 4 },
    },
    {
      id: 62,
      slug: "MonkeyKing",
      name: "Wukong",
      title: "the Monkey King",
      tags: ["Fighter", "Tank"],
      ratings: { attack: 8, magic: 2, defense: 5 },
    },
  ],
};

function statsFor(rank: RankFilter, mocked = true): StatsResponse {
  // Ahri leads in every rank except Diamond, so a rank change is visible in the order.
  const ahriWins = rank === "DIAMOND" ? 40 : 60;
  return {
    mocked,
    snapshot: {
      patch: "16.23",
      rank,
      total_matches: 1000,
      bans: [],
      rows: [
        { champion: 103, role: "MIDDLE", games: 100, wins: ahriWins },
        { champion: 62, role: "TOP", games: 100, wins: 50 },
      ],
    },
  };
}

let calls: { cmd: string; args: unknown }[];

function serve(
  handlers: {
    stats?: (rank: RankFilter) => StatsResponse;
    failCatalog?: boolean;
    champSelect?: ChampSelect;
    liveGame?: LivePlayer[];
  } = {},
) {
  mockIPC(
    (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === "catalog") {
        if (handlers.failCatalog) throw "network: offline";
        return catalog;
      }
      if (cmd === "stats") return (handlers.stats ?? statsFor)((args as { rank: RankFilter }).rank);
      if (cmd === "check_update") return null;
      if (cmd === "champ_select") return handlers.champSelect ?? null;
      if (cmd === "live_game") return handlers.liveGame ?? null;
      if (cmd === "profile") return caps();
      if (cmd === "goals") return { goal: null, results: [], streak: 0 };
      if (cmd === "patch_notes") return { from: "16.22", to: "16.23", champions: [], items: [] };
      if (cmd === "my_champions") return [];
      if (cmd === "account") return null;
      if (cmd === "build") return ahriBuild((args as { role: "TOP" }).role);
      if (cmd === "champion") {
        const slug = (args as { slug: string }).slug;
        const summary = catalog.champions.find((c) => c.slug === slug);
        return {
          ...summary,
          tags: [],
          blurb: "",
          resource: "Mana",
          passive: { name: "P", description: "", image: "p.png" },
          spells: [],
        };
      }
      throw new Error(`unexpected command ${cmd}`);
    },
    { shouldMockEvents: true },
  );
}

const championOrder = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[1]?.textContent?.trim());

beforeEach(() => {
  calls = [];
});
afterEach(async () => {
  cleanup();
  // App stops listening to the client asynchronously; let it finish before the event mock goes.
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

describe("App", () => {
  test("opens what changed this patch, and a champion from there", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);

    await user.click(await screen.findByRole("button", { name: "What changed" }));
    expect(await screen.findByText("What changed in 16.23")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "← All champions" }));
    expect(championOrder()).toEqual(["Ahri", "Wukong"]);
  });

  test("lists champions with derived rates, best proven win rate first", async () => {
    serve();
    render(() => <App />);

    expect(await screen.findByText("Patch 16.23")).toBeTruthy();
    expect(championOrder()).toEqual(["Ahri", "Wukong"]);
    const ahri = screen.getByText(/^60\.0% ±/);
    expect(ahri.title).toMatch(/^From 100 games, the true win rate is very likely between 50\.\d% and 69\.\d%\.$/);
    expect(screen.getAllByTitle("Too few games to place it yet.")).toHaveLength(2);
    expect(calls.find((c) => c.cmd === "stats")?.args).toEqual({ rank: "ALL" });
  });

  test("labels mock data and hides the label for real data", async () => {
    serve();
    const { unmount } = render(() => <App />);
    expect(await screen.findByText("Mock stats")).toBeTruthy();
    unmount();

    serve({ stats: (rank) => statsFor(rank, false) });
    render(() => <App />);
    await screen.findByText("Patch 16.23");
    expect(screen.queryByText("Mock stats")).toBeNull();
  });

  test("filters by role and by search", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByText("Ahri");

    await user.click(screen.getByRole("button", { name: "Top" }));
    expect(championOrder()).toEqual(["Wukong"]);

    await user.click(screen.getByRole("button", { name: "All roles" }));
    await user.type(screen.getByPlaceholderText("Search champion"), "ah");
    expect(championOrder()).toEqual(["Ahri"]);
  });

  test("re-sorts when a column header is clicked", async () => {
    serve({
      stats: (rank) => {
        const s = statsFor(rank);
        s.snapshot.rows[1] = { champion: 62, role: "TOP", games: 300, wins: 150 };
        return s;
      },
    });
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByText("Ahri");

    await user.click(screen.getByRole("button", { name: "Games" }));
    expect(championOrder()).toEqual(["Wukong", "Ahri"]);
  });

  test("refetches stats for the chosen rank", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByText("Ahri");

    await user.selectOptions(screen.getByRole("combobox", { name: "Rank" }), "DIAMOND");
    await expect.poll(championOrder).toEqual(["Wukong", "Ahri"]);
    expect(calls.filter((c) => c.cmd === "stats").map((c) => c.args)).toContainEqual({ rank: "DIAMOND" });
  });

  test("shows the error when data cannot load", async () => {
    serve({ failCatalog: true });
    render(() => <App />);
    expect(await screen.findByText(/Could not load data\. .*offline/)).toBeTruthy();
  });

  test("always shows the Riot legal notice", () => {
    serve();
    render(() => <App />);
    expect(screen.getByText(/isn't endorsed by Riot Games/)).toBeTruthy();
  });

  test("opens a champion page from the list and comes back", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);

    await user.click(await screen.findByRole("button", { name: "Wukong" }));
    expect(await screen.findByRole("heading", { name: "Wukong" })).toBeTruthy();
    expect(calls.find((c) => c.cmd === "champion")?.args).toEqual({ slug: "MonkeyKing" });
    expect(await screen.findByText("Teleport")).toBeTruthy();
    expect(calls.find((c) => c.cmd === "build")?.args).toEqual({ slug: "MonkeyKing", role: "TOP", rank: "ALL" });
    expect(screen.queryByRole("button", { name: "Ahri" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "← All champions" }));
    expect(await screen.findByRole("button", { name: "Ahri" })).toBeTruthy();
  });

  test("finds a player by Riot ID and region, and opens a champion from their games", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByRole("button", { name: "Ahri" });

    const search = within(screen.getByRole("form", { name: "Find a player" }));
    await user.click(search.getByRole("button", { name: "Find player" }));
    expect(
      calls.some((c) => c.cmd === "profile"),
      "an empty Riot ID looks nobody up",
    ).toBe(false);

    await user.selectOptions(search.getByRole("combobox", { name: "Region" }), "KR");
    await user.type(search.getByRole("searchbox", { name: "Riot ID" }), " Caps#EUW {Enter}");
    expect(await screen.findByText("#EUW")).toBeTruthy();
    expect(calls.find((c) => c.cmd === "profile")?.args).toEqual({ region: "KR", riotId: "Caps#EUW" });
    expect(screen.queryByRole("table")).toBeNull();

    await user.click(screen.getByRole("button", { name: /Wukong/ }));
    expect(await screen.findByRole("heading", { name: "Wukong" })).toBeTruthy();
    expect(screen.queryByText("#EUW")).toBeNull();
  });

  test("goes back from a profile to the champion list", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByRole("button", { name: "Ahri" });

    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), "Caps#EUW{Enter}");
    await user.click(await screen.findByRole("button", { name: "← All champions" }));
    expect(await screen.findByRole("table")).toBeTruthy();
  });

  test("shows the running game's players, follows the game, and opens a player's profile", async () => {
    serve({ liveGame: loadingScreen() });
    const user = userEvent.setup();
    render(() => <App />);

    const panel = within(await screen.findByRole("region", { name: "Live game" }));
    expect(await panel.findAllByText("Gold II · 54 LP")).toHaveLength(2);
    await user.click(panel.getByRole("button", { name: "Rekkles" }));
    expect(await screen.findByText("Level 412 · EUW1")).toBeTruthy();
    expect(calls.filter((c) => c.cmd === "profile").at(-1)?.args).toEqual({ region: "EUW1", riotId: "Rekkles#EUW" });

    await emit("live-game", null);
    await expect.poll(() => screen.queryByRole("region", { name: "Live game" })).toBeNull();
    await emit("live-game", loadingScreen().slice(0, 1));
    expect(await screen.findByRole("region", { name: "Live game" })).toBeTruthy();
  });

  test("shows champion select from the client as it changes, and opens the player's build", async () => {
    serve({ champSelect: midDraft() });
    const user = userEvent.setup();
    render(() => <App />);

    const panel = await screen.findByRole("region", { name: "Champion select" });
    expect(within(panel).getByText("Bans and picks")).toBeTruthy();

    await emit("champ-select", { ...midDraft(), phase: "FINALIZATION" });
    expect(await within(panel).findByText("Finalizing")).toBeTruthy();

    await user.click(within(panel).getByRole("button", { name: "Ahri build" }));
    expect(await screen.findByRole("heading", { name: "Ahri" })).toBeTruthy();

    await emit("champ-select", null);
    await expect.poll(() => screen.queryByRole("region", { name: "Champion select" })).toBeNull();
  });

  test("shows no champion select outside one", async () => {
    serve();
    render(() => <App />);
    await screen.findByText("Ahri");
    expect(screen.queryByRole("region", { name: "Champion select" })).toBeNull();
  });
});

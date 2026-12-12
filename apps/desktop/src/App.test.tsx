import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { App } from "./App";
import { championBySlug } from "./catalog";
import { openConstruction } from "./construction";
import { ahriBuild, caps, capsGame, liveView, loadingScreen, midDraft } from "./testing/fixtures";
import { game } from "./testing/games";
import { tipOf } from "./testing/tips";
import type {
  Catalog,
  ChampSelect,
  GameRecord,
  LivePlayer,
  LiveView,
  MatchView,
  Me,
  QueuePhase,
  RankFilter,
  StatsResponse,
} from "./types";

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

const NOW = new Date(2026, 0, 5, 18).getTime();

const fennec: Me = {
  riot_id: { game_name: "Fennec", tag_line: "EUW" },
  level: 287,
  profile_icon: 7,
  solo: { tier: "EMERALD", division: 2, league_points: 64, wins: 88, losses: 79 },
};

function serve(
  handlers: {
    stats?: (rank: RankFilter) => StatsResponse;
    failCatalog?: boolean;
    champSelect?: ChampSelect;
    liveGame?: LivePlayer[];
    liveView?: LiveView;
    games?: GameRecord[];
    me?: Me | null;
    queue?: QueuePhase | null;
    profile?: (riotId: string) => unknown;
    /** The client's match history, asked each time; none without a client. */
    history?: () => MatchView[] | null;
  } = {},
) {
  mockIPC(
    (cmd, args) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "catalog":
          if (handlers.failCatalog) throw "network: offline";
          return catalog;
        case "stats":
          return (handlers.stats ?? statsFor)((args as { rank: RankFilter }).rank);
        case "queue_phase":
          return handlers.queue ?? null;
        case "accept_match":
          return null;
        case "check_update":
        case "account":
        case "benchmark":
        case "open_log_folder":
          return null;
        case "champ_select":
          return handlers.champSelect ?? null;
        case "live_view":
          return handlers.liveView ?? null;
        case "live_game":
          return handlers.liveGame ?? null;
        case "games":
          return handlers.games ?? [];
        case "match_history":
          return handlers.history?.() ?? null;
        case "history_teams":
          return handlers.history ? capsGame().teams : null;
        case "me":
          return handlers.me === undefined ? fennec : handlers.me;
        case "profile":
          return handlers.profile ? handlers.profile((args as { riotId: string }).riotId) : caps();
        case "match_detail":
          return capsGame();
        case "goals":
          return { goal: null, results: [], streak: 0 };
        case "patch_notes":
          return { from: "16.22", to: "16.23", earlier: [], champions: [], items: [] };
        case "my_champions":
        case "matchups":
          return [];
        case "timelines":
          return { available: false, games: [], missing: 0 };
        case "build":
          return ahriBuild((args as { role: "TOP" }).role);
        case "champion": {
          const slug = (args as { slug: string }).slug;
          const summary = championBySlug(catalog, slug);
          return {
            ...summary,
            tags: [],
            blurb: "",
            resource: "Mana",
            passive: { name: "P", description: "", image: "p.png" },
            spells: [],
          };
        }
      }
      throw new Error(`unexpected command ${cmd}`);
    },
    { shouldMockEvents: true },
  );
}

const sections = () => within(screen.getByRole("navigation", { name: "Sections" }));
/** The champion art a region shows, as `splash/Ahri_7.jpg`. */
const art = (region: string) =>
  [...screen.getByRole("region", { name: region }).querySelectorAll("img")].map((img) =>
    img.getAttribute("src")?.split("/").slice(-2).join("/"),
  );
const tab = (name: string | RegExp) => sections().getByRole("button", { name });
/** The way to the player's own profile, at the right of the bar. */
const profileTab = () => screen.getByRole("button", { name: "Profile" });

const championOrder = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getByRole("button").textContent?.trim());

async function openChampions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Champions" }));
  await screen.findByRole("table");
}

beforeEach(() => {
  calls = [];
});
afterEach(async () => {
  openConstruction(false);
  cleanup();
  // App stops listening to the client asynchronously; let it finish before the event mock goes.
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

describe("App", () => {
  test("opens on the next game: Play, the player's rank, their champions and games", async () => {
    const games = [
      game({ ended_at: NOW - 3 * 3_600_000, champion: "Ahri", won: true }),
      game({ ended_at: NOW - 5 * 3_600_000, champion: "Ahri", won: false }),
      game({ ended_at: NOW - 7 * 3_600_000, champion: "MonkeyKing", role: "TOP", won: true }),
    ];
    serve({ games });
    render(() => <App now={() => NOW} />);

    expect(await screen.findByRole("button", { name: "Play" })).toBeTruthy();
    expect(tab("Home").getAttribute("aria-current")).toBe("page");
    expect(await screen.findByText("Emerald II · 64 LP")).toBeTruthy();
    const pool = within(screen.getByRole("region", { name: "Your champions" }));
    expect(pool.getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^Ahri2 games50\.0%/),
      expect.stringMatching(/^Wukong1 games100\.0%/),
    ]);
    const recent = screen.getByRole("region", { name: "Recent games" });
    expect(recent.querySelectorAll(".game-row")).toHaveLength(3);
    expect(within(recent).getByText("3 h ago")).toBeTruthy();
  });

  test("looks the player up on the platform the client is signed in to, over their games' region", async () => {
    const games = [game({ ended_at: NOW - 3_600_000, game_id: 7_200_000_014 })];
    serve({ games, me: { ...fennec, region: "LA2" }, stats: (rank) => statsFor(rank, false) });
    render(() => <App now={() => NOW} />);
    await expect
      .poll(() => calls.find((c) => c.cmd === "profile")?.args)
      .toEqual({
        region: "LA2",
        riotId: "Fennec#EUW",
      });
  });

  test("fills the player's games in from their profile once real numbers come in, and opens both teams", async () => {
    const games = [game({ ended_at: NOW - 3_600_000, game_id: 7_200_000_014 })];
    serve({ games, stats: (rank) => statsFor(rank, false) });
    const user = userEvent.setup();
    render(() => <App now={() => NOW} />);

    await user.click(await screen.findByRole("button", { name: "Profile" }));
    const list = within(await screen.findByRole("list", { name: "Match history" }));
    expect(await list.findByText("5 / 2 / 9", { selector: ".kda b" })).toBeTruthy();
    expect(calls.find((c) => c.cmd === "profile")?.args).toEqual({ region: "EUW1", riotId: "Fennec#EUW" });
    await user.click(list.getByRole("button", { name: "Ahri" }));
    expect(list.getByRole("region", { name: "Game review" })).toBeTruthy();
    expect(await list.findAllByRole("table")).toHaveLength(2);
    expect(calls.find((c) => c.cmd === "match_detail")?.args).toEqual({
      region: "EUW1",
      riotId: "Fennec#EUW",
      matchId: "EUW1_7200000014",
    });
  });

  test("sets the player's champions in the skin they wear most in place of the default", async () => {
    const games = [
      game({ ended_at: NOW - 3 * 3_600_000, champion: "Ahri", skin: 0 }),
      game({ ended_at: NOW - 4 * 3_600_000, champion: "Ahri", skin: 7 }),
      game({ ended_at: NOW - 5 * 3_600_000, champion: "Ahri", skin: 7 }),
      game({ ended_at: NOW - 6 * 3_600_000, champion: "MonkeyKing", role: "TOP", skin: null }),
    ];
    serve({ games });
    render(() => <App now={() => NOW} />);

    await screen.findByRole("button", { name: "Play" });
    expect(art("Next game")).toEqual(["splash/Ahri_7.jpg"]);
    expect(art("Your champions")).toEqual(["loading/Ahri_7.jpg", "loading/MonkeyKing_0.jpg"]);

    await expect.poll(() => calls.some((c) => c.cmd === "champ_select")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const draft = midDraft();
    await emit("champ-select", { ...draft, allies: draft.allies.map((p) => ({ ...p, skin: p.is_me ? 0 : p.skin })) });
    await screen.findByRole("region", { name: "Your pick" });
    expect(art("Your pick")).toEqual(["splash/Ahri_7.jpg"]);
  });

  test("lists the player's games from the client's match history with the ones Crit recorded, on every list", async () => {
    // The client holds the recorded Ahri game and a Wukong game played without Crit open.
    const recorded = game({ ended_at: NOW - 3_600_000, game_id: 7_200_000_014 });
    serve({ games: [recorded], history: () => caps(NOW).matches });
    const user = userEvent.setup();
    render(() => <App now={() => NOW} />);

    const names = (list: HTMLElement) =>
      [...list.querySelectorAll(":scope > .game-row .champ .name")].map((n) => n.textContent);
    const recent = await screen.findByRole("region", { name: "Recent games" });
    await within(recent).findByText("Wukong");
    expect(names(recent.querySelector(".game-rows") as HTMLElement)).toEqual(["Ahri", "Wukong"]);

    await user.click(profileTab());
    const list = await screen.findByRole("list", { name: "Match history" });
    expect(names(list)).toEqual(["Ahri", "Wukong"]);
    expect(within(list).getByText("5 / 2 / 9"), "the recorded game's score from the client's record").toBeTruthy();
    expect(within(list).getByAltText("Rabadon's Deathcap"), "and its build").toBeTruthy();
    const wukong = within(list).getByRole("button", { name: "Wukong" });
    await user.click(wukong);
    const unrecorded = wukong.closest(".game-row") as HTMLElement;
    expect(await within(unrecorded).findAllByRole("table")).toHaveLength(2);
    expect(calls.filter((c) => c.cmd === "history_teams").map((c) => c.args)).toEqual([{ matchId: "EUW1_7200000007" }]);

    await user.click(tab("Home"));
    await user.click(await screen.findByRole("button", { name: /^Fennec#EUW/ }));
    expect(names(await screen.findByRole("list", { name: "Match history" })), "their own profile").toEqual([
      "Ahri",
      "Wukong",
    ]);
  });

  test("adds none of a made-up profile's games to the player's", async () => {
    const recorded = game({ ended_at: NOW - 3_600_000, game_id: 7_200_000_014 });
    serve({
      games: [recorded],
      stats: (rank) => statsFor(rank, false),
      profile: () => ({ ...caps(NOW), mocked: true }),
    });
    const user = userEvent.setup();
    render(() => <App now={() => NOW} />);

    await user.click(await screen.findByRole("button", { name: "Profile" }));
    const list = await screen.findByRole("list", { name: "Match history" });
    await expect.poll(() => calls.some((c) => c.cmd === "profile")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      within(list)
        .getAllByRole("button", { name: /Ahri|Wukong/ })
        .map((b) => b.textContent),
    ).toEqual(["Ahri"]);
    expect(within(list).queryByText("5 / 2 / 9"), "nor their numbers").toBeNull();
  });

  test("keeps the client's list while the client is closed, and reads it again after each game", async () => {
    let client: MatchView[] | null = caps(NOW).matches;
    serve({ history: () => client });
    const user = userEvent.setup();
    render(() => <App now={() => NOW} />);
    await user.click(await screen.findByRole("button", { name: "Profile" }));
    const list = await screen.findByRole("list", { name: "Match history" });
    await within(list).findByText("Wukong");
    const asked = () => calls.filter((c) => c.cmd === "match_history").length;
    const before = asked();

    client = null;
    await emit("games");
    await expect.poll(asked).toBe(before + 1);
    expect(within(list).getByText("Wukong"), "the last list stays").toBeTruthy();

    // A list the client gives again replaces it.
    client = [];
    await emit("games");
    await expect.poll(() => screen.queryByText("Wukong")).toBeNull();
  });

  test("opens the player's own profile on their region, and a recent game on the games page", async () => {
    const games = [game({ ended_at: NOW - 3 * 3_600_000, player: { puuid: "puuid-me", region: "KR" } })];
    serve({ games });
    const user = userEvent.setup();
    render(() => <App now={() => NOW} />);

    await user.click(await screen.findByRole("button", { name: /^Fennec#EUW/ }));
    expect(await screen.findByText("Level 412")).toBeTruthy();
    expect(calls.find((c) => c.cmd === "profile")?.args).toEqual({ region: "KR", riotId: "Fennec#EUW" });
    expect(screen.getByRole("region", { name: "Your champions" }), "their own profile").toBeTruthy();
    expect(
      within(screen.getByRole("form", { name: "Find a player" }))
        .getByRole("button", { name: /^Region/ })
        .textContent?.trim(),
      "the search looks on the player's own region",
    ).toBe("KR");

    await user.click(tab("Home"));
    const recent = within(await screen.findByRole("region", { name: "Recent games" }));
    await user.click(recent.getByRole("button", { name: /Ahri/ }));
    expect(profileTab().getAttribute("aria-current")).toBe("page");
  });

  test("shows the player's profile as the client knows them when it cannot be looked up, and none without a player", async () => {
    serve({
      games: [game({ ended_at: NOW - 3_600_000 })],
      profile: () => {
        throw new Error("the stats server did not answer");
      },
    });
    const user = userEvent.setup();
    const { unmount } = render(() => <App now={() => NOW} />);
    await user.click(await screen.findByRole("button", { name: "Profile" }));
    expect(await screen.findByRole("heading", { name: /Fennec/ })).toBeTruthy();
    expect(within(await screen.findByRole("list", { name: "Match history" })).getByText("Ahri")).toBeTruthy();
    unmount();

    serve({ me: null });
    render(() => <App now={() => NOW} />);
    await user.click(await screen.findByRole("button", { name: "Profile" }));
    expect(await screen.findByText("No profile yet")).toBeTruthy();
  });

  test("opens the player's own profile from their icon at the right of the bar, a figure in its place without one", async () => {
    serve({ games: [game({ ended_at: NOW - 3 * 3_600_000 })] });
    const user = userEvent.setup();
    const { unmount } = render(() => <App now={() => NOW} />);
    const face = () => profileTab().querySelector("img");
    await expect.poll(() => face()?.getAttribute("src")).toMatch(/\/16\.23\.1\/img\/profileicon\/7\.png$/);
    expect(face()?.getAttribute("alt"), "the button is named Profile").toBe("");
    expect(sections().queryByRole("button", { name: "Profile" }), "not one of the sections").toBeNull();
    expect(await tipOf(profileTab())).toBe("Profile");
    expect(profileTab().getAttribute("aria-current")).toBeNull();
    await user.click(profileTab());
    expect(await screen.findByText("Level 412")).toBeTruthy();
    expect(profileTab().getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("region", { name: "Your duels" }), "duels are under construction").toBeNull();
    await user.click(
      within(screen.getByRole("region", { name: "Your form" })).getByRole("button", { name: "All insights" }),
    );
    expect(tab("Insights").getAttribute("aria-current")).toBe("page");
    unmount();

    serve({ me: null });
    render(() => <App now={() => NOW} />);
    await screen.findByText("Open the League client to queue.");
    expect(face()).toBeNull();
    expect(profileTab().querySelector("svg")).toBeTruthy();
  });

  test("shows the player's duel seasons on their own profile, wherever it opens from", async () => {
    openConstruction();
    serve({ games: [game({ ended_at: NOW - 3_600_000 })] });
    const user = userEvent.setup();
    render(() => <App now={() => NOW} />);
    await expect.poll(() => calls.some((c) => c.cmd === "duel_view")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const season = { id: "2026-01", starts_at: 0, ends_at: 0, state: "running", players: 40, needed: 20, joined: true };
    const standing = { player: { puuid: "me", name: "Fennec" }, points: 22, record: { wins: 9, losses: 5 }, rank: 4 };
    await emit("duels", {
      me: "me",
      stage: null,
      home: { incoming: [], outgoing: [], active: null, last: null, queued: false, season, standing, placements: [] },
    });

    await user.click(profileTab());
    const duels = await screen.findByRole("region", { name: "Your duels" });
    expect(within(duels).getByText("January points")).toBeTruthy();

    // Looking themself up opens the same profile.
    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), "Fennec#EUW{Enter}");
    await expect.poll(() => profileTab().getAttribute("aria-current")).toBeNull();
    expect(await screen.findByRole("region", { name: "Your duels" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "All insights" }));
    expect(tab("Insights").getAttribute("aria-current")).toBe("page");
  });

  test("asks for the client when it cannot tell who is playing", async () => {
    serve({ me: null });
    render(() => <App now={() => NOW} />);
    expect(await screen.findByText("Open the League client to queue.")).toBeTruthy();
    expect(screen.getByText("Play a game with Crit open to see it here.")).toBeTruthy();
  });

  test("opens what changed this patch, and a champion from there", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);

    await user.click(await screen.findByRole("button", { name: "Patch 16.23" }));
    expect(await screen.findByText("What changed in 16.23")).toBeTruthy();
    expect(tab("Patch 16.23").getAttribute("aria-current")).toBe("page");
  });

  test("lists champions with derived rates, best tier first", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await openChampions(user);

    expect(championOrder()).toEqual(["Ahri", "Wukong"]);
    expect(screen.getByText("60.0%")).toBeTruthy();
    expect(calls.find((c) => c.cmd === "stats")?.args).toEqual({ rank: "ALL" });
  });

  test("opens what is under construction on its screen, and leaves its parts out", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByText("Mock stats");
    expect(screen.queryByRole("button", { name: "Sign in with Riot" })).toBeNull();
    for (const name of ["Boards", "Duels"]) {
      await user.click(tab(name));
      expect(tab(name).getAttribute("aria-current")).toBe("page");
      expect(await screen.findByRole("heading", { name })).toBeTruthy();
      expect(screen.getByText("Under construction")).toBeTruthy();
    }
    expect(calls.some((c) => c.cmd === "account" || c.cmd === "duel_view")).toBe(false);
  });

  test("labels mock data and keeps what needs real numbers off, until they come in", async () => {
    openConstruction();
    serve();
    const user = userEvent.setup();
    const { unmount } = render(() => <App />);
    await screen.findByText("Mock stats");
    const boards = tab("Boards") as HTMLButtonElement;
    expect(boards.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Sign in with Riot" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(boards);
    expect(boards.getAttribute("aria-current")).toBeNull();
    unmount();

    serve({ stats: (rank) => statsFor(rank, false) });
    render(() => <App />);
    await screen.findByRole("button", { name: "Patch 16.23" });
    expect(screen.queryByText("Mock stats")).toBeNull();
    await expect.poll(() => (tab("Boards") as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Sign in with Riot" }) as HTMLButtonElement).disabled).toBe(false);
  });

  test("filters by role and by search", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await openChampions(user);

    const role = within(screen.getByRole("group", { name: "Role" }));
    expect(role.getByRole("button", { name: "All roles" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(role.getByRole("button", { name: "Top" }));
    expect(championOrder()).toEqual(["Wukong"]);
    expect(role.getByRole("button", { name: "Top" }).getAttribute("aria-pressed")).toBe("true");

    await user.click(role.getByRole("button", { name: "All roles" }));
    await user.type(screen.getByPlaceholderText("Find a champion"), "ah");
    expect(championOrder()).toEqual(["Ahri"]);
  });

  test("opens the champions on the player's main role, and keeps their own choice after", async () => {
    serve({ games: [game({ role: "TOP" }), game({ role: "MIDDLE" }), game({ role: "TOP" })] });
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByRole("button", { name: "Play" });
    await openChampions(user);
    const pressed = () =>
      within(screen.getByRole("group", { name: "Role" }))
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-pressed") === "true")
        .map((b) => b.textContent);
    await expect.poll(pressed).toEqual(["Top"]);
    expect(championOrder()).toEqual(["Wukong"]);

    await user.click(screen.getByRole("button", { name: "All roles" }));
    await user.click(profileTab());
    await openChampions(user);
    expect(pressed()).toEqual(["All roles"]);
    expect(championOrder()).toEqual(["Ahri", "Wukong"]);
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
    await openChampions(user);

    await user.click(within(screen.getByRole("table")).getByRole("button", { name: "Pick" }));
    expect(championOrder()).toEqual(["Wukong", "Ahri"]);
  });

  test("refetches stats for the chosen rank", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await openChampions(user);

    const ranks = within(screen.getByRole("group", { name: "Rank" }));
    await user.click(ranks.getByRole("button", { name: "Diamond" }));
    await expect.poll(championOrder).toEqual(["Wukong", "Ahri"]);
    expect(ranks.getByRole("button", { name: "Diamond" }).getAttribute("aria-pressed")).toBe("true");
    expect(calls.filter((c) => c.cmd === "stats").map((c) => c.args)).toContainEqual({ rank: "DIAMOND" });
  });

  test("shows the error when data cannot load", async () => {
    serve({ failCatalog: true });
    render(() => <App />);
    expect(await screen.findByText("Could not load data.")).toBeTruthy();
    expect(profileTab().querySelector("img"), "the profile button stays, without the icon").toBeNull();
    expect(profileTab().querySelector("svg")).toBeTruthy();
  });

  test("always shows the Riot legal notice", () => {
    serve();
    render(() => <App />);
    expect(screen.getByText(/isn't endorsed by Riot Games/)).toBeTruthy();
  });

  test("opens the log folder from the footer, for a bug report", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await user.click(screen.getByRole("button", { name: "Open log folder" }));
    expect(calls.map((c) => c.cmd)).toContain("open_log_folder");
  });

  test("opens a champion page from the list and comes back", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await openChampions(user);

    await user.click(screen.getByRole("button", { name: "Wukong" }));
    expect(await screen.findByRole("heading", { name: "Wukong" })).toBeTruthy();
    expect(calls.find((c) => c.cmd === "champion")?.args).toEqual({ slug: "MonkeyKing" });
    expect(await screen.findByText("Teleport")).toBeTruthy();
    expect(calls.find((c) => c.cmd === "build")?.args).toEqual({ slug: "MonkeyKing", role: "TOP", rank: "ALL" });
    expect(screen.queryByRole("group", { name: "Role" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Import runes" }), "imports wait for champion select").toBeNull();

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("table")).toBeTruthy();
  });

  test("opens the next player at once, on its loading state, not on the last player's page", async () => {
    serve({ profile: (id) => (id === "Caps#EUW" ? caps() : new Promise(() => {})) });
    const user = userEvent.setup();
    render(() => <App />);
    const search = await screen.findByRole("searchbox", { name: "Riot ID" });
    await user.type(search, "Caps#EUW{Enter}");
    expect(await screen.findByRole("heading", { name: /Caps/ })).toBeTruthy();

    await user.clear(search);
    await user.type(search, "Faker#KR1{Enter}");
    expect(await screen.findByText("Loading…")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Caps/ }), "the last player's page is gone").toBeNull();
  });

  test("finds a player by Riot ID and region, and opens a champion from their games", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByRole("button", { name: "Play" });

    const search = within(screen.getByRole("form", { name: "Find a player" }));
    await user.click(search.getByRole("button", { name: "Find player" }));
    expect(
      calls.some((c) => c.cmd === "profile"),
      "an empty Riot ID looks nobody up",
    ).toBe(false);

    await user.click(search.getByRole("button", { name: "Region: EUW" }));
    await user.click(within(search.getByRole("group", { name: "Region" })).getByRole("button", { name: "KR" }));
    await user.type(search.getByRole("searchbox", { name: "Riot ID" }), " Caps#EUW {Enter}");
    expect(await screen.findByText("Level 412")).toBeTruthy();
    expect(calls.find((c) => c.cmd === "profile")?.args).toEqual({ region: "KR", riotId: "Caps#EUW" });

    const history = within(screen.getByRole("list", { name: "Match history" }));
    await user.click(history.getByRole("button", { name: "Wukong" }));
    const [, theirs] = await history.findAllByRole("table");
    await user.click(within(theirs as HTMLElement).getByRole("button", { name: "Wukong" }));
    expect(await screen.findByRole("heading", { name: "Wukong" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Level 412")).toBeTruthy();
  });

  test("cuts to champion select, stops following once the player browses away, and takes them back", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <App />);
    await screen.findByRole("button", { name: "Play" });

    // Let the app read the client's current state first, as it does on start.
    await expect.poll(() => calls.some((c) => c.cmd === "champ_select")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await emit("champ-select", midDraft());
    const panel = await screen.findByRole("region", { name: "Champion select" });
    expect(within(panel).getByText("Bans and picks")).toBeTruthy();
    expect(tab(/Champ select/).getAttribute("aria-current")).toBe("page");
    expect(await screen.findByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect(art("Your pick"), "the skin the player chose").toEqual(["splash/Ahri_14.jpg"]);
    expect(await screen.findByRole("button", { name: "Import runes" })).toBeTruthy();

    await user.click(tab("Champions"));
    await screen.findByRole("table");
    expect(tab(/Champ select/).className).toContain("calling");
    await emit("champ-select", { ...midDraft(), phase: "FINALIZATION" });
    await emit("live-game", loadingScreen());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("table"), "the player chose to browse").toBeTruthy();

    await user.click(tab(/Champ select/));
    expect(
      await within(await screen.findByRole("region", { name: "Champion select" })).findByText("Finalizing"),
    ).toBeTruthy();
    expect(tab(/Champ select/).className).not.toContain("calling");

    await emit("champ-select", null);
    expect(await screen.findByRole("region", { name: "Live game" })).toBeTruthy();
    expect(tab(/In game/).getAttribute("aria-current")).toBe("page");
  });

  test("follows the running game on the live screen, a game second at a time, until it ends", async () => {
    serve({ liveGame: loadingScreen(), liveView: liveView() });
    render(() => <App />);

    const numbers = await screen.findByRole("region", { name: "Your numbers" });
    expect(numbers.textContent).toContain("CS72");
    expect(screen.getByRole("region", { name: "Timeline" })).toBeTruthy();
    const score = { ...liveView().score, cs: 73 };
    await emit("live-view", liveView({ at: 611, respawn: 9, score }));
    await expect.poll(() => screen.getByRole("region", { name: "Your numbers" }).textContent).toContain("Respawn0:09");
    expect(screen.getByRole("region", { name: "Your numbers" }).textContent).toContain("CS73");

    await emit("live-view", null);
    await expect.poll(() => screen.queryByRole("region", { name: "Timeline" })).toBeNull();
    expect(screen.getByRole("region", { name: "Live game" }), "the players stay until the game is gone").toBeTruthy();
  });

  test("shows the running game's players and opens a player's profile", async () => {
    serve({ liveGame: loadingScreen() });
    const user = userEvent.setup();
    render(() => <App />);

    const panel = within(await screen.findByRole("region", { name: "Live game" }));
    expect(await panel.findAllByText("Gold II · 54 LP")).toHaveLength(2);
    expect(art("Your game")).toEqual(["splash/Ahri_14.jpg"]);
    await user.click(panel.getByRole("button", { name: "Rekkles" }));
    expect(await screen.findByText("Level 412")).toBeTruthy();
    expect(calls.filter((c) => c.cmd === "profile").at(-1)?.args).toEqual({ region: "EUW1", riotId: "Rekkles#EUW" });

    await emit("live-game", null);
    await user.click(tab("Home"));
    expect(await screen.findByRole("button", { name: "Play" })).toBeTruthy();
  });

  test("reviews a game that just ended, until the player moves on to the next", async () => {
    serve({ games: [game({ ended_at: NOW - 60_000, champion: "Ahri", won: false, skin: 15 })] });
    const user = userEvent.setup();
    render(() => <App now={() => NOW} />);

    expect(await screen.findByRole("heading", { name: "Defeat" })).toBeTruthy();
    expect(art("Result")).toEqual(["splash/Ahri_15.jpg"]);
    expect(tab(/After game/).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("region", { name: "Game review" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Next game" }));
    expect(await screen.findByRole("button", { name: "Play" })).toBeTruthy();
    expect(tab("Home")).toBeTruthy();
  });

  test("leaves an old game for the games page", async () => {
    serve({ games: [game({ ended_at: NOW - 2 * 3_600_000, champion: "Ahri" })] });
    render(() => <App now={() => NOW} />);
    expect(await screen.findByRole("button", { name: "Play" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Victory" })).toBeNull();
  });

  test("answers a match found from any page, and holds the game view while it loads", async () => {
    serve({ queue: "ready_check" });
    const user = userEvent.setup();
    render(() => <App />);
    expect(await screen.findByRole("button", { name: "Accept" })).toBeTruthy();
    expect(screen.queryByRole("alert", { name: "Match found" }), "Play turns into Accept at home").toBeNull();

    await user.click(tab("Champions"));
    const bar = await screen.findByRole("alert", { name: "Match found" });
    await user.click(within(bar).getByRole("button", { name: "Accept" }));
    expect(calls.some((c) => c.cmd === "accept_match")).toBe(true);
    cleanup();

    serve({ queue: "in_game" });
    render(() => <App />);
    expect(await screen.findByRole("heading", { name: "Loading in" })).toBeTruthy();
    expect(tab(/In game/).getAttribute("aria-current")).toBe("page");
  });
});

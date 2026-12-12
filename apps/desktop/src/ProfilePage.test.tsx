import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ProfilePage } from "./ProfilePage";
import { caps, capsGame, catalog, snapshot } from "./testing/fixtures";
import { game } from "./testing/games";
import { own } from "./testing/timelines";
import { tipOf } from "./testing/tips";
import type { DuelView, MatchDetailView, ProfileView } from "./types";

afterEach(async () => {
  cleanup();
  // A game's review stops listening asynchronously; let it finish before the event mock goes.
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

type Answer<T> = T | string | Promise<T>;

/** Answers the profile and the game commands; a string answer is an error. */
function serve(profile: Answer<ProfileView>, game: Answer<MatchDetailView | null> = capsGame()) {
  const calls = { profiles: [] as unknown[], games: [] as unknown[], history: [] as unknown[] };
  const answer = <T,>(value: Answer<T>) => {
    if (typeof value === "string") throw value;
    return value;
  };
  mockIPC(
    (cmd, args) => {
      if (cmd === "profile") {
        calls.profiles.push(args);
        return answer(profile);
      }
      if (cmd === "match_detail") {
        calls.games.push(args);
        return answer(game);
      }
      if (cmd === "history_teams") {
        calls.history.push(args);
        return capsGame().teams;
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return calls;
}

const page = (
  more: Partial<{
    onBack: () => void;
    onOpenPlayer: (riotId: string) => void;
    onOpenChampion: (slug: string) => void;
    own: Parameters<typeof ProfilePage>[0]["own"];
    standIn: Parameters<typeof ProfilePage>[0]["standIn"];
    duels: Parameters<typeof ProfilePage>[0]["duels"];
  }> = {},
) =>
  render(() => (
    <ProfilePage
      region="EUW1"
      riotId="Caps#EUW"
      catalog={catalog}
      snapshot={snapshot}
      onBack={more.onBack ?? (() => {})}
      detail={{
        online: false,
        rarity: new Map(),
        onChange: () => {},
        onOpenPlayer: more.onOpenPlayer,
        onOpenChampion: more.onOpenChampion,
      }}
      own={more.own}
      standIn={more.standIn}
      duels={more.duels}
    />
  ));

const history = () => screen.findByRole("list", { name: "Match history" });

/** The player's duels: a place in this month's season. */
const duelView = (): DuelView => ({
  me: "me",
  stage: null,
  home: {
    incoming: [],
    outgoing: [],
    active: null,
    last: null,
    queued: false,
    season: { id: "2026-12", starts_at: 0, ends_at: 0, state: "running", players: 40, needed: 20, joined: true },
    standing: { player: { puuid: "me", name: "Caps" }, points: 22, record: { wins: 9, losses: 5 }, rank: 4 },
    placements: [],
    record: { wins: 9, losses: 5 },
    versus: [],
  },
});

/** Opens the details of the newest game and waits for its teams. */
async function openFirstGame(user = userEvent.setup()) {
  const expand = within(await history()).getAllByRole("button", { name: "Ahri" })[0] as HTMLElement;
  await user.click(expand);
  return expand;
}

const teams = async () => {
  await screen.findAllByRole("table");
  return screen.getAllByRole("table");
};

describe("ProfilePage", () => {
  test("looks the player up and shows their rank", async () => {
    const calls = serve(caps());
    page();

    expect(await screen.findByText("#EUW")).toBeTruthy();
    expect(calls.profiles).toEqual([{ region: "EUW1", riotId: "Caps#EUW" }]);
    const header = screen.getByRole("heading", { name: "Caps #EUW" }).closest("header") as HTMLElement;
    expect(within(header).getByText("Level 412")).toBeTruthy();
    expect(within(header).getByText("EUW1")).toBeTruthy();
    expect(screen.queryByText("Mock profile"), "a real profile").toBeNull();
    const solo = screen.getByRole("region", { name: "Ranked Solo/Duo" });
    expect(within(solo).getByRole("heading").textContent).toBe("Ranked Solo/Duo");
    expect(within(solo).getByText("Gold II")).toBeTruthy();
    expect(within(solo).getByText("54 LP")).toBeTruthy();
    expect(within(solo).getByText("46 LP to Gold I")).toBeTruthy();
    expect(solo.querySelector(".lp-track")?.getAttribute("aria-hidden"), "the label says it").toBe("true");
    expect(within(solo).getByText("52.2%").className, "won more than lost").toBe("good");
    expect(solo.querySelector(".rank-record")?.textContent).toBe("120W 110L · 52.2%");
  });

  test("shows a rank from Master up as its LP alone, and a losing record in rose", async () => {
    serve({
      ...caps(),
      ranked: [
        { queue: "RANKED_SOLO_5x5", tier: "MASTER", division: 1, league_points: 240, wins: 90, losses: 95 },
        { queue: "RANKED_FLEX_SR", tier: "DIAMOND", division: 1, league_points: 80, wins: 10, losses: 10 },
      ],
    });
    page();

    const solo = within(await screen.findByRole("region", { name: "Ranked Solo/Duo" }));
    expect(solo.getByText("Master")).toBeTruthy();
    expect(solo.getByText("240 LP").parentElement?.textContent).toBe("240 LP");
    expect(solo.getByText("48.6%").className).toBe("bad");
    const flex = within(screen.getByRole("region", { name: "Ranked Flex" }));
    expect(flex.getByText("20 LP to Master")).toBeTruthy();
    expect(flex.getByText("50.0%").className, "even counts as winning").toBe("good");
  });

  test("lists recent games newest first as the same rows as every list", async () => {
    serve(caps());
    page();

    const games = [...(await history()).querySelectorAll(":scope > .game-row")] as HTMLElement[];
    expect(games.map((g) => g.className)).toEqual(["game-row win", "game-row loss"]);
    const [won, lost] = games.map((g) => within(g));
    expect(await tipOf(games[0]?.querySelector(".result"))).toBe("Victory");
    expect(won?.getByText("· Ranked Solo/Duo")).toBeTruthy();
    expect(won?.getByText("5 / 2 / 9")).toBeTruthy();
    expect(won?.getByText("28:14")).toBeTruthy();
    expect(won?.getByText("31 min ago")).toBeTruthy();
    expect(lost?.getByText("ARAM")).toBeTruthy();
    expect(lost?.getByText("Perfect KDA")).toBeTruthy();
    expect(lost?.getByText("1 d ago")).toBeTruthy();
    expect(screen.getByText("1W 1L")).toBeTruthy();
  });

  test("goes back", async () => {
    serve(caps());
    const onBack = vi.fn();
    page({ onBack });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  test("marks remakes and leaves them out of the record", async () => {
    const profile = caps();
    profile.matches[1] = { ...profile.matches[1], remake: true } as (typeof profile.matches)[number];
    serve(profile);
    page();

    expect(await screen.findByText("1W 0L")).toBeTruthy();
    expect(await tipOf(document.querySelector(".game-row.remake .result"))).toBe("Remake");
  });

  test("labels made-up profiles", async () => {
    serve({ ...caps(), mocked: true });
    page();
    expect(await screen.findByText("Mock profile")).toBeTruthy();
  });

  test("says when a player is unranked or has no games", async () => {
    serve({ ...caps(), ranked: [], matches: [] });
    page();
    expect(await screen.findByText("Unranked this season")).toBeTruthy();
    expect(screen.getByText("No recent games")).toBeTruthy();
  });

  test("shows the player as the client knows them when the lookup fails on their own profile", async () => {
    serve("the stats server did not answer");
    page({ standIn: { ...caps(), matches: [] } });
    expect(await screen.findByRole("heading", { name: /Caps/ })).toBeTruthy();
    expect(screen.queryByText("Could not load this player.")).toBeNull();
  });

  test("shows the server's reason when the lookup fails", async () => {
    serve("no player Caps#EUW in this region");
    page();
    expect(await screen.findByText("Could not load this player.")).toBeTruthy();
  });

  test("opens a game's two teams under its row, the player's team first and their line marked", async () => {
    let answer: (game: MatchDetailView) => void = () => {};
    const calls = serve(caps(), new Promise((resolve) => (answer = resolve)));
    page();

    const expand = await openFirstGame();

    expect(expand.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(expand.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(panel.closest("li")?.className, "under its own row").toBe("game-row win open");
    expect(await within(panel).findByText("Loading…")).toBeTruthy();
    expect(calls.games).toEqual([{ region: "EUW1", riotId: "Caps#EUW", matchId: "EUW1_7200000014" }]);
    answer(capsGame());

    const [ours, theirs] = (await teams()).map((t) => t as HTMLElement);
    expect([ours?.className, theirs?.className]).toEqual(["lineup ally", "lineup enemy"]);
    const mine = within(ours as HTMLElement);
    expect(mine.getByText("Victory")).toBeTruthy();
    expect(mine.getByText("5 / 2 / 9", { selector: "caption span" })).toBeTruthy();
    const row = mine.getByText("Caps").closest("tr") as HTMLElement;
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(
      within(row)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["5 / 2 / 9", "211", "12.0K", "23.9K", ""]);
    expect(
      within(ours as HTMLElement)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Player", "K / D / A", "CS", "Gold", "Damage", "Items"]);
    expect(await tipOf(within(ours as HTMLElement).getByRole("columnheader", { name: "Damage" }))).toBe(
      "Damage to champions",
    );
    expect(await tipOf(within(ours as HTMLElement).getByRole("columnheader", { name: "K / D / A" }))).toBe(
      "Kills and assists per death",
    );
    expect(await tipOf(row.querySelector(".level"))).toBe("Champion level");
    // Every number column sorts both lineups: high to low, low to high, then back to lane order.
    const column = (table: HTMLElement | undefined, at: number) =>
      within(table as HTMLElement)
        .getAllByRole("row")
        .slice(1)
        .map((r) => Number.parseFloat(within(r).getAllByRole("cell")[at]?.textContent ?? ""));
    const laneOrder = column(ours, 2);
    for (const name of ["K / D / A", "CS", "Damage", "Gold"]) {
      const header = within(ours as HTMLElement).getByRole("columnheader", { name });
      fireEvent.click(within(header).getByRole("button"));
      flush();
      expect(header.getAttribute("aria-sort"), name).toBe("descending");
    }
    const sorted = (xs: number[]) => xs.toSorted((a, b) => b - a);
    expect(column(ours, 2)).toEqual(sorted(laneOrder));
    expect(column(theirs, 2), "the other lineup sorts with it").toEqual(sorted(column(theirs, 2)));
    const gold = within(ours as HTMLElement).getByRole("columnheader", { name: "Gold" });
    fireEvent.click(within(gold).getByRole("button"));
    flush();
    expect([gold.getAttribute("aria-sort"), column(ours, 2)]).toEqual(["ascending", sorted(laneOrder).reverse()]);
    fireEvent.click(within(gold).getByRole("button"));
    flush();
    expect([gold.getAttribute("aria-sort"), column(ours, 2)]).toEqual(["none", laneOrder]);
    expect(within(row).getByText("Ahri · Mid")).toBeTruthy();
    expect(row.querySelector(".level")?.textContent).toBe("16");

    // The numbers the scoreboard leaves out are charts on their own tab, all ten players on one scale.
    const views = screen.getByRole("tablist", { name: "Game numbers" });
    expect(within(views).getByRole("tab", { name: "Scoreboard" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(within(views).getByRole("tab", { name: "Charts" }));
    flush();
    expect(screen.queryAllByRole("table"), "the charts stand in the scoreboards' place").toEqual([]);
    const charts = screen.getByRole("tabpanel");
    expect(
      [...charts.querySelectorAll(".lineup-key > span")].map((team) => [team.className, team.textContent]),
      "each team's result, in the colour of its bars",
    ).toEqual([
      ["ally", "Victory5 / 2 / 9Gold12.0K"],
      ["enemy", "Defeat1 / 8 / 3Gold14.4K"],
    ]);
    expect(
      within(charts)
        .getAllByRole("heading")
        .map((h) => h.textContent),
    ).toEqual([
      "Damage to champions",
      "Gold earned",
      "Damage taken",
      "Vision score",
      "Wards placed",
      "Wards destroyed",
    ]);
    const chart = within(charts).getByRole("heading", { name: "Damage to champions" }).parentElement as HTMLElement;
    expect([...chart.querySelectorAll("ol")].map((ol) => ol.className)).toEqual(["ally", "enemy"]);
    const bars = within(chart).getAllByRole("listitem");
    expect(bars.length, "every player of the game").toBe(3);
    const myBar = bars.find((li) => li.getAttribute("aria-current") === "true") as HTMLElement;
    expect([within(myBar).getByRole("img").getAttribute("alt"), myBar.textContent]).toEqual(["Ahri", "23.9K"]);
    expect(await tipOf(myBar)).toBe("Caps");
    const widths = bars.map((li) => Number.parseFloat((li.querySelector(".track > span") as HTMLElement).style.width));
    expect(Math.max(...widths), "the most fills its track").toBe(100);
    fireEvent.click(within(views).getByRole("tab", { name: "Scoreboard" }));
    flush();
    expect(screen.getAllByRole("table").length).toBe(2);
    expect(
      within(within(row).getByRole("list", { name: "Items" }))
        .getAllByRole("img")
        .map((i) => i.getAttribute("alt")),
    ).toEqual(["Rabadon's Deathcap", "Stealth Ward"]);
    expect(within(row).getByAltText("Ignite")).toBeTruthy();

    const other = within(theirs as HTMLElement);
    expect(other.getByText("Defeat")).toBeTruthy();
    expect(other.getByText("1 / 8 / 3", { selector: "caption span" })).toBeTruthy();
    expect(other.getByText("14.4K")).toBeTruthy();
    expect(other.getByText("Someone").closest("tr")?.hasAttribute("aria-current")).toBe(false);
    expect(other.getByText("Bot")).toBeTruthy();
    expect(other.getByText("Unknown"), "a champion this patch lacks").toBeTruthy();
  });

  test("closes a game and opens it again without asking twice", async () => {
    const calls = serve(caps());
    const user = userEvent.setup();
    page();

    const expand = await openFirstGame(user);
    await teams();
    await user.click(expand);
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryAllByRole("table")).toEqual([]);
    await user.click(expand);

    expect((await teams()).length).toBe(2);
    expect(calls.games.length).toBe(1);
  });

  test("opens the profile of another player in the game, and any champion in it", async () => {
    serve(caps());
    const onOpenPlayer = vi.fn();
    const onOpenChampion = vi.fn();
    const user = userEvent.setup();
    page({ onOpenPlayer, onOpenChampion });

    await openFirstGame(user);
    const [ours] = await teams();
    expect(screen.queryByRole("button", { name: "Caps" }), "their own line").toBeNull();
    await user.click(screen.getByRole("button", { name: "Someone" }));
    await user.click(within(ours as HTMLElement).getByRole("button", { name: "Ahri" }));

    expect(onOpenPlayer).toHaveBeenCalledWith("Someone#EUW");
    expect(onOpenChampion).toHaveBeenCalledWith("Ahri");
  });

  test("on the player's own profile, leads with their year, badges and champions, and opens their review", async () => {
    const calls = serve({ ...caps(), matches: [] });
    const penta = { id: "penta", title: "Penta", description: "A pentakill" };
    const recorded = game({ game_id: 7_200_000_014, ended_at: Date.now() - 1_800_000 });
    // Enough games this year for a look back.
    const older = Array.from({ length: 20 }, (_, i) =>
      game({ game_id: i, ended_at: recorded.ended_at - (i + 1) * 60_000 }),
    );
    const records = [recorded, ...older];
    const timelines = [own(recorded.ended_at, { badges: [penta] })];
    page({ own: { region: "EUW1", records, timelines, matches: caps().matches }, duels: duelView() });

    expect(await screen.findByRole("region", { name: "Your year" })).toBeTruthy();
    expect(
      screen
        .getAllByRole("region")
        .map((r) => r.getAttribute("aria-label"))
        .filter((name) => name?.startsWith("Your ")),
    ).toEqual(["Your year", "Your badges", "Your duels", "Your champions", "Your form"]);
    // Their recorded games, then their game Crit did not record, newest first, as on the Games page.
    const rows = [...(await history()).querySelectorAll(":scope > .game-row")] as HTMLElement[];
    expect(rows).toHaveLength(records.length + 1);
    const mine = rows[0];
    const unrecorded = rows.find((r) => r.querySelector(".name")?.textContent === "Wukong") as HTMLElement;
    expect(within(mine as HTMLElement).getByText("Penta")).toBeTruthy();

    await openFirstGame();
    expect(within(mine as HTMLElement).getByRole("region", { name: "Game review" })).toBeTruthy();
    await userEvent.setup().click(within(unrecorded).getByRole("button", { name: "Wukong" }));
    expect(within(unrecorded).queryByRole("region", { name: "Game review" }), "not recorded").toBeNull();
    expect(await within(unrecorded).findAllByRole("table"), "both teams, from the client's match history").toHaveLength(
      2,
    );
    expect(calls.history, "the recorded game had no scoreboard of its own").toEqual([
      { matchId: "EUW1_7200000014" },
      { matchId: "EUW1_7200000007" },
    ]);
  });

  test("keeps the player's own sections off someone else's profile", async () => {
    serve(caps());
    page({ duels: duelView() });
    await history();
    expect(screen.queryByRole("region", { name: "Your year" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your duels" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your champions" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your form" })).toBeNull();
  });

  test("leaves Your duels off the player's own profile without their duels", async () => {
    serve({ ...caps(), matches: [] });
    page({
      own: { region: "EUW1", records: [game({ ended_at: Date.now() - 1_800_000 })], timelines: [], matches: [] },
    });
    expect(await screen.findByRole("region", { name: "Your form" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Your duels" })).toBeNull();
  });

  test("names players without links when the page cannot open profiles", async () => {
    serve(caps());
    page();

    await openFirstGame();
    await teams();
    expect(screen.getByText("Someone").tagName).toBe("SPAN");
  });

  test("keeps Riot's order without tints when the player is not found in the game", async () => {
    const game = capsGame();
    for (const team of game.teams) for (const p of team.players) p.owner = false;
    const bot = game.teams[1].players[0] as (typeof game.teams)[1]["players"][number];
    Object.assign(bot, { riot_id: null, champion: 0, wards_killed: null });
    serve(caps(), game);
    page();

    await openFirstGame();

    expect((await teams()).map((t) => t.className)).toEqual(["lineup", "lineup"]);
    expect(within((await teams())[0] as HTMLElement).getByText("Someone")).toBeTruthy();

    // The charts follow: no team colours, and a bot on a champion this patch lacks still has its bars.
    fireEvent.click(screen.getByRole("tab", { name: "Charts" }));
    flush();
    const charts = screen.getByRole("tabpanel");
    expect([...charts.querySelectorAll(".lineup-key > span, ol")].map((el) => el.className).join("")).toBe("");
    const cleared = within(charts).getByRole("heading", { name: "Wards destroyed" }).parentElement as HTMLElement;
    const line = [...cleared.querySelectorAll("li")].find((li) => li.textContent === "") as HTMLElement;
    expect([!!line.querySelector(".slot"), (line.querySelector(".track > span") as HTMLElement).style.width]).toEqual([
      true,
      "0%",
    ]);
    expect(await tipOf(line)).toBe("Bot");
  });

  test("says when there is no record of the game", async () => {
    serve(caps(), null);
    page();
    await openFirstGame();
    expect(await screen.findByText("No record of this game.")).toBeTruthy();
  });

  test("shows the reason when the game fails to load", async () => {
    serve(caps(), "Riot API rate limit");
    page();
    await openFirstGame();
    expect(await screen.findByText("Could not load this game.")).toBeTruthy();
  });
});

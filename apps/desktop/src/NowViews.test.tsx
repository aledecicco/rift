import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import { AfterNow, DraftNow, GameNow, LoadingNow } from "./NowViews";
import { ahriBuild, catalog, liveView, midDraft, snapshot } from "./testing/fixtures";
import { death, game, scoreboard, scoreboardTeams } from "./testing/games";
import { own } from "./testing/timelines";
import { tierRows } from "./tier";
import type { Badge, GameRecord, LivePlayer, Role } from "./types";

afterEach(async () => {
  cleanup();
  // The review's clips stop listening asynchronously; let them finish before the event mock goes.
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const players: LivePlayer[] = [
  { riot_id: null, champion: "Ahri", position: "MIDDLE", ally: true, is_me: true, skin: null },
  { riot_id: null, champion: "MonkeyKing", position: "MIDDLE", ally: false, is_me: false, skin: null },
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
      case "goals":
        return { goal: { kind: "deaths", max: 4 }, results: [], streak: 0 };
      case "timelines": {
        const badges = [{ id: "matrix", title: "Matrix", description: "Dodged 10 skillshots at the last moment" }];
        return { available: true, missing: 0, games: [own(1, { badges }), own(2, { badges })] };
      }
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
  test("puts the player's champion, goal and badge runs, their build and their lane above both teams", async () => {
    serve();
    render(() => (
      <GameNow
        players={players}
        live={null}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));

    const stage = within(screen.getByRole("region", { name: "Your game" }));
    expect(stage.getByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect((await stage.findByRole("region", { name: "Focus goal" })).textContent).toBe(
      "Focus goalAt most 4 deaths in the game",
    );
    expect((await stage.findByRole("region", { name: "Badge runs" })).textContent).toBe("Badge runsMatrix2 in a row");
    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "vs Wukong" })).toBeTruthy();
    expect(regions()).toEqual(["Your game", "Build", "Lane plan", "Live game"]);
  });

  test("becomes a live screen: the numbers on the stage, then what changes most first, then the build, lane and teams", async () => {
    serve();
    render(() => (
      <GameNow
        players={players}
        live={liveView()}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));

    const stage = within(screen.getByRole("region", { name: "Your game" }));
    expect(stage.getByRole("region", { name: "Your numbers" }).textContent).toContain("K / D / A3 / 2 / 1");
    expect(await screen.findByText("Mid · 4,000 games")).toBeTruthy();
    const order = screen
      .getAllByRole("region")
      .map((r) => r.getAttribute("aria-label"))
      .filter((name) =>
        ["Pace", "Timeline", "Items", "Deaths", "Build", "Lane plan", "Live game"].includes(name ?? ""),
      );
    expect(order).toEqual(["Pace", "Timeline", "Items", "Deaths", "Build", "Lane plan", "Live game"]);
    const wukong = screen.getByRole("region", { name: "Timeline" }).querySelector(".mark img");
    expect(wukong?.getAttribute("src")).toContain("tiles/MonkeyKing_0.jpg");
  });

  test("tells how the enemy five's damage splits above the items, from this patch's games", async () => {
    const annie = {
      ...(catalog.champions[0] as (typeof catalog.champions)[number]),
      id: 1,
      slug: "Annie",
      name: "Annie",
    };
    const row = (champion: number, damage: [number, number, number]) => ({
      champion,
      role: "MIDDLE" as const,
      games: 1_000,
      wins: 500,
      damage,
    });
    const rows = [row(103, [2_000, 16_000, 2_000]), row(62, [18_000, 1_000, 1_000]), row(1, [0, 20_000, 0])];
    mockIPC((cmd) => {
      if (cmd === "stats") return { mocked: false, snapshot: { ...snapshot, rows } };
      if (cmd === "goals") return { goal: { kind: "deaths", max: 4 }, results: [], streak: 0 };
      if (cmd === "build") return ahriBuild("MIDDLE");
      if (cmd === "timelines") return { available: true, missing: 0, games: [] };
      return cmd === "benchmark" ? null : [];
    });
    const enemy = (champion: string): LivePlayer => ({
      riot_id: null,
      champion,
      position: null,
      ally: false,
      is_me: false,
      skin: null,
    });
    const against = {
      armor: 60,
      magic_resist: 40,
      options: [
        {
          item: { id: 3075, name: "Thornmail", gold: 2_450 },
          effect: {
            physical_dealt: null,
            magic_dealt: null,
            physical_taken: { before: 500, after: 440 },
            magic_taken: null,
            health: null,
          },
        },
      ],
    };
    render(() => (
      <GameNow
        players={[...players, enemy("Ahri"), enemy("Annie"), enemy("Nobody")]}
        live={liveView({ against })}
        catalog={{ ...catalog, champions: [...catalog.champions, annie] }}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));
    // 20,000 physical, 37,000 magic and 3,000 true of the 60,000 the three on record deal.
    const label = await screen.findByText("Their damage in ranked games");
    expect(label.parentElement?.textContent).toBe("Their damage in ranked games33% physical62% magic5% true");
  });

  test("shows only the teams when the player is not among them", () => {
    serve();
    render(() => (
      <GameNow
        players={players.slice(1)}
        live={null}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
        rarity={new Map()}
        onOpen={() => {}}
        onOpenPlayer={() => {}}
      />
    ));
    expect(regions()).toEqual(["Live game"]);
  });

  test("sets the player's champion in the skin they wear, or their favourite in place of the default", () => {
    serve();
    const stage = (skin: number) => {
      cleanup();
      render(() => (
        <GameNow
          players={[
            { ...(players[0] as LivePlayer), skin },
            { ...(players[1] as LivePlayer), skin: 5 },
          ]}
          live={null}
          catalog={catalog}
          rank="ALL"
          region="EUW1"
          favourites={new Map([["Ahri", 7]])}
          rarity={new Map()}
          onOpen={() => {}}
          onOpenPlayer={() => {}}
        />
      ));
      const art = (name: string) => screen.getByRole("region", { name }).querySelector("img")?.getAttribute("src");
      return [art("Your game"), art("Live game")].map((src) => src?.split("/").slice(-2).join("/"));
    };

    expect(stage(14)).toEqual(["splash/Ahri_14.jpg", "tiles/Ahri_14.jpg"]);
    expect(stage(0), "the team shows the skin worn").toEqual(["splash/Ahri_7.jpg", "tiles/Ahri_0.jpg"]);
  });
});

describe("LoadingNow", () => {
  test("holds the stage on the player's champion, with both teams as champion select left them", async () => {
    serve();
    render(() => <LoadingNow select={midDraft()} catalog={catalog} favourites={new Map()} />);
    const stage = screen.getByRole("region", { name: "Loading in" });
    expect(within(stage).getByRole("heading", { name: "Ahri" })).toBeTruthy();
    expect(within(stage).getByText("Loading in")).toBeTruthy();
    expect(stage.querySelector<HTMLImageElement>(".stage-art")?.src).toContain("Ahri_14");
    expect(within(stage).getByRole("status", { name: "Loading" })).toBeTruthy();
    expect(await within(stage).findByText("Focus goal")).toBeTruthy();
    // A champion the catalog does not know, and a player with none, are left out.
    const names = (label: string) =>
      within(screen.getByRole("list", { name: label }))
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    expect(names("Your team")).toEqual(["Ahri", "Wukong"]);
    expect(names("Enemy team")).toEqual(["Wukong"]);
    expect(screen.getByRole("list", { name: "Your team" }).querySelector(".me")?.textContent).toBe("Ahri");
  });

  test("without a champion select seen, says only that the game is loading", () => {
    serve();
    render(() => <LoadingNow select={null} catalog={catalog} favourites={new Map()} />);
    expect(screen.getByRole("heading", { name: "Loading in" })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    cleanup();

    // A select with no pick of the player's and no enemy shown: the title, and the one team.
    const select = midDraft();
    select.allies = select.allies.map((p) => ({ ...p, is_me: false }));
    select.enemies = select.enemies.map((p) => ({ ...p, champion: null }));
    render(() => <LoadingNow select={select} catalog={catalog} favourites={new Map()} />);
    expect(screen.getByRole("heading", { name: "Loading in" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Enemy team" })).toBeNull();
    expect(screen.getByRole("list", { name: "Your team" })).toBeTruthy();
  });
});

describe("DraftNow", () => {
  // Ahri is played mid most this patch, and support too.
  const both = {
    ...snapshot,
    rows: [...snapshot.rows, { champion: 103, role: "UTILITY" as const, games: 900, wins: 470 }],
  };

  function draft(position: Role | null, mainRoles: Role[]) {
    const asked: Role[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "build") {
        const role = (args as { role: Role }).role;
        asked.push(role);
        return ahriBuild(role);
      }
      if (cmd === "my_champions" || cmd === "matchups" || cmd === "games") return [];
      throw new Error(`unexpected command ${cmd}`);
    });
    const select = midDraft();
    select.allies = select.allies.map((p) => (p.is_me ? { ...p, position } : p));
    render(() => (
      <DraftNow
        select={select}
        catalog={catalog}
        snapshot={both}
        rows={tierRows(catalog, both)}
        mainRoles={mainRoles}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));
    return asked;
  }
  /** The build's role buttons, in order, and which is open. */
  const tabs = async () => {
    await screen.findByRole("button", { name: "Mid" });
    return screen
      .getAllByRole("button")
      .filter((b) => ["Top", "Mid", "Support"].includes(b.textContent ?? ""))
      .map((b) => [b.textContent, b.className]);
  };

  test("puts the bans to consider above the pick and its build", async () => {
    mockIPC((cmd) => {
      if (cmd === "build") return ahriBuild("TOP");
      if (cmd === "my_champions" || cmd === "matchups" || cmd === "games" || cmd === "my_bans") return [];
      throw new Error(`unexpected command ${cmd}`);
    });
    const draft = midDraft();
    const select = {
      ...draft,
      allies: draft.allies.map((p) => (p.is_me ? { ...p, acting: "ban" as const } : { ...p, champion: null })),
      enemies: draft.enemies.map((p) => ({ ...p, champion: null, pick: "none" as const })),
      ally_bans: [],
      enemy_bans: [],
    };
    render(() => (
      <DraftNow
        select={select}
        catalog={catalog}
        snapshot={both}
        rows={tierRows(catalog, both)}
        mainRoles={[]}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));
    const bans = await screen.findByRole("list", { name: "Bans to consider" });
    const pick = screen.getByRole("region", { name: "Your pick" });
    expect(bans.compareDocumentPosition(pick) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("marks the ban that takes the champion the player had selected, until they select another", async () => {
    mockIPC((cmd) => {
      if (cmd === "build") return ahriBuild("TOP");
      if (cmd === "my_champions" || cmd === "matchups" || cmd === "games") return [];
      throw new Error(`unexpected command ${cmd}`);
    });
    const [select, setSelect] = createSignal({ ...midDraft(), enemy_bans: [] as number[] });
    render(() => (
      <DraftNow
        select={select()}
        catalog={catalog}
        snapshot={both}
        rows={tierRows(catalog, both)}
        mainRoles={[]}
        rank="ALL"
        favourites={new Map()}
        onOpen={() => {}}
      />
    ));
    expect(screen.getByRole("region", { name: "Your pick" }).textContent).toBe("Ahri");
    expect(screen.queryByRole("region", { name: "Your pick was banned" })).toBeNull();

    setSelect({ ...midDraft(), enemy_bans: [103] });
    const struck = await screen.findByRole("region", { name: "Your pick was banned" });
    expect(struck.textContent).toBe("AhriBanned");
    expect(screen.queryByRole("region", { name: "Your pick" }), "no build for a champion that is gone").toBeNull();
    expect(screen.getByRole("region", { name: "Picks for you" })).toBeTruthy();

    const next = midDraft();
    next.allies = next.allies.map((p) => (p.is_me ? { ...p, champion: 62 } : { ...p, champion: null }));
    setSelect({ ...next, ally_bans: [], enemy_bans: [103] });
    expect((await screen.findByRole("region", { name: "Your pick" })).textContent).toBe("Wukong");
    expect(screen.queryByRole("region", { name: "Your pick was banned" })).toBeNull();
  });

  test("opens the build on the assigned lane, else on the player's own role the champion is played in", async () => {
    draft("TOP", ["UTILITY"]);
    expect(await tabs()).toEqual([
      ["Top", "active"],
      ["Support", ""],
      ["Mid", ""],
    ]);
    cleanup();

    const asked = draft(null, ["JUNGLE", "UTILITY"]);
    expect(await tabs()).toEqual([
      ["Support", "active"],
      ["Mid", ""],
    ]);
    expect(asked[0]).toBe("UTILITY");
    cleanup();

    draft(null, []);
    expect(await tabs()).toEqual([
      ["Mid", "active"],
      ["Support", ""],
    ]);
  });
});

describe("AfterNow", () => {
  const penta = { id: "penta", title: "Penta", description: "A pentakill" };
  const met = { goal: { kind: "deaths", max: 3 }, value: 2, met: true } as const;

  function serveAfter() {
    const asked: string[] = [];
    mockIPC(
      (cmd) => {
        asked.push(cmd);
        switch (cmd) {
          case "goals":
            return { goal: met.goal, results: [met, met, met], streak: 3 };
          case "recorded_teams":
            return scoreboardTeams();
          case "benchmark":
            return null;
        }
        throw new Error(`unexpected command ${cmd}`);
      },
      { shouldMockEvents: true },
    );
    return asked;
  }

  const afterGame = (g: GameRecord, badges: Badge[] = []) =>
    render(() => (
      <AfterNow
        game={g}
        catalog={catalog}
        online={false}
        favourites={new Map()}
        badges={badges}
        rarity={new Map()}
        onChange={() => {}}
        onDone={() => {}}
      />
    ));
  const thirds = () =>
    [...screen.getByRole("region", { name: "Result" }).querySelectorAll(".third")].map((t) => t.textContent);

  test("leads with the result and the player's line, then the goal and badges, both teams, and the review", async () => {
    serveAfter();
    afterGame(game({ teams: scoreboard(), goal: met, badges: [penta], seconds: 1694 }), [penta]);

    expect(screen.getByRole("heading", { name: "Victory" })).toBeTruthy();
    expect(thirds()).toEqual(["Ahri28:14", "K / D / A5 / 2 / 9", "CS211 · 7.5/min", "Vision21"]);
    const run = await screen.findByText("3 in a row");
    expect(run.closest("li")?.getAttribute("aria-label")).toBe("Focus goal");
    const highlights = screen.getByRole("list", { name: "Goal and badges" });
    expect(highlights.textContent).toContain("PentaA pentakill");
    const [ours] = await screen.findAllByRole("table");

    const order = [
      screen.getByRole("region", { name: "Result" }),
      highlights,
      ours as HTMLElement,
      screen.getByRole("region", { name: "Game review" }),
    ];
    order.slice(1).forEach((later, i) => {
      expect(order[i]?.compareDocumentPosition(later), `${later.tagName} comes after`).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
  });

  test("falls back on the farm and deaths it recorded, and implies nothing it does not know", async () => {
    const asked = serveAfter();
    afterGame(game({ deaths: [death(), death({ at: 900 })] }));

    expect(thirds()).toEqual(["Ahri30:34", "CS/min6.9", "Deaths2"]);
    expect(await screen.findByRole("region", { name: "Game review" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Goal and badges" }), "no goal, no badge data").toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(asked).not.toContain("recorded_teams");
  });
});

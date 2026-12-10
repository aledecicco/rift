import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { DraftNow, GameNow } from "./NowViews";
import { ahriBuild, catalog, midDraft, snapshot } from "./testing/fixtures";
import { own } from "./testing/timelines";
import { tierRows } from "./tier";
import type { LivePlayer, Role } from "./types";

afterEach(() => {
  cleanup();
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
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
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

  test("shows only the teams when the player is not among them", () => {
    serve();
    render(() => (
      <GameNow
        players={players.slice(1)}
        catalog={catalog}
        rank="ALL"
        region="EUW1"
        favourites={new Map()}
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
          catalog={catalog}
          rank="ALL"
          region="EUW1"
          favourites={new Map([["Ahri", 7]])}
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

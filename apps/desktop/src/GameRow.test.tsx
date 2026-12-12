import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type Detail, GameRow } from "./GameRow";
import { type GameLine, matchLine, recordLine } from "./gameline";
import { caps, capsGame, catalog } from "./testing/fixtures";
import { death, game, scoreboard, scoreboardTeams } from "./testing/games";
import { minute, timeline } from "./testing/timelines";
import { tipOf } from "./testing/tips";
import type { Teams } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
const [ahri, aram] = caps(NOW).matches;
if (!ahri || !aram) throw new Error("fixture");

/**
 * Answers the teams of a game, from Riot's record, the player's own or the client's match history
 * (`history`: none by default; a string fails), and counts the asks.
 */
function serve(history: Teams | null | string = null) {
  const asked: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "match_detail") {
        asked.push(args);
        return capsGame();
      }
      if (cmd === "recorded_teams") {
        asked.push(args);
        return scoreboardTeams();
      }
      if (cmd === "history_teams") {
        asked.push(args);
        if (typeof history === "string") throw history;
        return history;
      }
      if (cmd === "benchmark") return null;
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return asked;
}

const detail = (overrides: Partial<Detail> = {}): Detail => ({
  owner: "Caps#EUW",
  online: false,
  rarity: new Map(),
  onChange: () => {},
  ...overrides,
});

const row = (line: GameLine, more: { detail?: Detail; open?: boolean; onOpen?: () => void } = {}) =>
  render(() => (
    <ol>
      {more.onOpen ? (
        <GameRow line={line} catalog={catalog} now={NOW} onOpen={more.onOpen} />
      ) : (
        <GameRow line={line} catalog={catalog} now={NOW} detail={more.detail ?? detail()} open={more.open} />
      )}
    </ol>
  ));

const bar = () => document.querySelector(".game-line") as HTMLElement;

describe("GameRow", () => {
  test("shows a profile's game: result, champion and role, spells, score, farm, build and when", async () => {
    row(matchLine(ahri, "EUW1", catalog));
    const shown = within(bar());
    expect(document.querySelector(".game-row")?.className).toBe("game-row win");
    expect(bar().querySelector(".result")?.textContent).toBe("W");
    expect(await tipOf(bar().querySelector(".result"))).toBe("Victory");
    expect(shown.getByRole("button", { name: "Ahri" }).getAttribute("aria-expanded")).toBe("false");
    expect(shown.getByText("Mid").querySelector("svg"), "the role led by its lane icon").toBeTruthy();
    expect(shown.getByText("· Ranked Solo/Duo")).toBeTruthy();
    expect(shown.getByAltText("Ignite")).toBeTruthy();
    expect(shown.getByText("5 / 2 / 9")).toBeTruthy();
    expect(shown.getByText("7.0 KDA")).toBeTruthy();
    expect(shown.getByText("211 CS")).toBeTruthy();
    expect(shown.getByText("7.5/min")).toBeTruthy();
    const items = shown.getByRole("list", { name: "Items" });
    expect(
      within(items)
        .getAllByRole("img")
        .map((i) => i.getAttribute("alt")),
    ).toEqual(["Rabadon's Deathcap", "Stealth Ward"]);
    expect(items.querySelectorAll(".slot")).toHaveLength(5);
    expect(shown.getByText("28:14")).toBeTruthy();
    expect(shown.getByText("31 min ago")).toBeTruthy();
    expect(bar().querySelector(".level"), "a profile's list has no levels").toBeNull();
    expect(bar().querySelector(".portrait img")?.getAttribute("src"), "the default skin's tile").toBe(
      "https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/Ahri_0.jpg",
    );
  });

  test("shows a recorded game with what its record and timeline know", async () => {
    const t = timeline({ me: [{ ...minute(7), level: 14 }], badges: [{ id: "a", title: "Matrix", description: "" }] });
    row(recordLine(game({ ended_at: NOW - 3 * HOUR, deaths: [death()], won: false, skin: 14 }), t, null, catalog));
    const shown = within(bar());
    expect(bar().querySelector(".portrait img")?.getAttribute("src"), "the skin the player wore").toBe(
      "https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/Ahri_14.jpg",
    );
    expect(bar().querySelector(".result")?.textContent).toBe("L");
    expect(await tipOf(bar().querySelector(".result"))).toBe("Defeat");
    expect(bar().querySelector(".level")?.textContent).toBe("14");
    expect(await tipOf(bar().querySelector(".level"))).toBe("Champion level");
    expect(shown.getByText("0 / 1 / 0")).toBeTruthy();
    expect(shown.getByText("Matrix")).toBeTruthy();
    expect(shown.getByText("210 CS")).toBeTruthy();
    expect(shown.getByText("3 h ago")).toBeTruthy();
    expect(shown.queryByRole("list", { name: "Items" }), "no build without the profile").toBeNull();
  });

  test("counts deaths alone when the takedowns are not known, and dashes an unseen result", () => {
    row(recordLine(game({ won: null, deaths: [death()], cs: [] }), null, null, catalog));
    expect(within(bar()).getByText("1 death")).toBeTruthy();
    expect(bar().querySelector(".result")?.textContent).toBe("–");
    expect(bar().querySelector(".cs")?.textContent).toBe("");
    cleanup();

    row(recordLine(game({ deaths: [death(), death()] }), null, null, catalog));
    expect(within(bar()).getByText("2 deaths")).toBeTruthy();
  });

  test("marks a remake, and a champion this patch lacks", async () => {
    row(matchLine({ ...aram, remake: true, champion: 999, trinket: null }, "EUW1", catalog));
    expect(document.querySelector(".game-row")?.className).toBe("game-row remake");
    expect(bar().querySelector(".result")?.textContent).toBe("–");
    expect(await tipOf(bar().querySelector(".result"))).toBe("Remake");
    expect(within(bar()).getByRole("button", { name: "Unknown" })).toBeTruthy();
    expect(bar().querySelector(".portrait .slot")).toBeTruthy();
    expect(within(bar()).getByText("Remake")).toBeTruthy();
    expect(within(bar()).getByText("ARAM"), "no role, no separator").toBeTruthy();
    expect(bar().querySelectorAll(".items .slot")).toHaveLength(7);
  });

  test("opens the game elsewhere when the list only leads to it", async () => {
    const onOpen = vi.fn();
    row(matchLine(ahri, "EUW1", catalog), { onOpen });
    const name = within(bar()).getByRole("button", { name: "Ahri" });
    expect(name.hasAttribute("aria-expanded")).toBe(false);
    await userEvent.setup().click(name);
    expect(onOpen).toHaveBeenCalledOnce();
    expect(document.querySelector(".game-detail")).toBeNull();
  });

  test("opens the player's own game under its row: its review, then both teams", async () => {
    const asked = serve();
    const user = userEvent.setup();
    const mine = recordLine(game({ game_id: 7_200_000_014 }), null, ahri, catalog);
    row(mine, { detail: detail({ online: true }) });
    const name = within(bar()).getByRole("button", { name: "Ahri" });
    const panel = document.getElementById(name.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(panel.hidden).toBe(true);
    expect(asked, "nothing asked before it opens").toEqual([]);

    await user.click(name);
    expect(name.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(within(panel).getByRole("region", { name: "Game review" })).toBeTruthy();
    expect(await within(panel).findAllByRole("table")).toHaveLength(2);
    expect(asked, "the client's match history first, which lacks it, then Riot's record").toEqual([
      { matchId: "EUW1_7200000014" },
      { region: "EUW1", riotId: "Caps#EUW", matchId: "EUW1_7200000014" },
    ]);

    await user.click(name);
    expect(panel.hidden).toBe(true);
    await user.click(name);
    expect(asked, "asked once").toHaveLength(2);
  });

  test("opens one of the player's games on the client's match history, without the stats server", async () => {
    const asked = serve(capsGame().teams);
    row({ ...matchLine(aram, "EUW1", catalog), mine: true }, { open: true });
    const panel = document.querySelector(".game-detail") as HTMLElement;
    const [ours] = await within(panel).findAllByRole("table");
    expect(within(ours as HTMLElement).getByText("Caps"), "their line marked").toBeTruthy();
    expect(asked).toEqual([{ matchId: "EUW1_7200000007" }]);
    expect(within(panel).queryByRole("region", { name: "Game review" }), "a game they did not record").toBeNull();
  });

  test("turns to Riot's record when the client cannot say, and shows why when that fails too", async () => {
    serve("the League client is not running");
    row({ ...matchLine(aram, "EUW1", catalog), mine: true }, { detail: detail({ online: true }), open: true });
    expect(await within(document.querySelector(".game-detail") as HTMLElement).findAllByRole("table")).toHaveLength(2);
    cleanup();

    serve("the League client is not running");
    row({ ...matchLine(aram, "EUW1", catalog), mine: true }, { open: true });
    expect(await screen.findByText("Could not load this game.")).toBeTruthy();
  });

  test("opens a recorded game on the scoreboard it kept, the same without the stats server", async () => {
    const asked = serve();
    row(recordLine(game({ teams: scoreboard(), deaths: [death()] }), null, null, catalog), { open: true });
    const shown = within(bar());
    expect(shown.getByText("5 / 2 / 9"), "the score the game showed, not the deaths alone").toBeTruthy();
    expect(bar().querySelector(".level")?.textContent).toBe("16");

    const panel = document.querySelector(".game-detail") as HTMLElement;
    expect(within(panel).getByRole("region", { name: "Game review" })).toBeTruthy();
    const [ours, theirs] = (await within(panel).findAllByRole("table")) as HTMLElement[];
    expect(asked).toEqual([{ endedAt: 1_700_000_000_000 }]);
    expect(within(ours as HTMLElement).getByText("Victory"), "the player's team first").toBeTruthy();
    expect(within(theirs as HTMLElement).getByText("Defeat")).toBeTruthy();
    const me = (ours as HTMLElement).querySelector('tr[aria-current="true"]') as HTMLElement;
    expect(me.querySelector(".portrait img")?.getAttribute("src"), "in the skin they wore").toBe(
      "https://ddragon.leagueoflegends.com/cdn/img/champion/tiles/Ahri_14.jpg",
    );
    const headers = within(ours as HTMLElement)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers, "no gold, damage or wards, which the live game shows no one").toEqual([
      "Player",
      "K / D / A",
      "CS",
      "Vision",
      "Items",
    ]);
    expect(screen.queryByRole("tablist", { name: "Game numbers" }), "one number is a column, not a tab").toBeNull();
  });

  test("opens on what the game earned, then both teams, then the review", async () => {
    serve();
    const immortal = { id: "immortal", title: "Immortal", description: "Never died in a game of 20 minutes or more" };
    const goal = { goal: { kind: "deaths", max: 2 }, value: 0, met: true } as const;
    row(recordLine(game({ teams: scoreboard(), badges: [immortal], goal }), null, null, catalog), { open: true });

    const panel = document.querySelector(".game-detail") as HTMLElement;
    const [ours] = await within(panel).findAllByRole("table");
    const shown = [
      within(panel).getByRole("list", { name: "Goal and badges" }),
      ours as HTMLElement,
      within(panel).getByRole("region", { name: "Game review" }),
    ];
    expect(shown.map((el) => [...panel.children].indexOf(el.closest(".game-detail > *") as Element))).toEqual([
      0, 1, 2,
    ]);
    expect(within(shown[0] as HTMLElement).getByText("Immortal"), "the game's own badges, offline").toBeTruthy();
    expect(within(shown[0] as HTMLElement).getByRole("listitem", { name: "Focus goal" }).textContent).not.toContain(
      "in a row",
    );
  });

  test("leaves Riot's record of the player's own game to the stats server", async () => {
    const asked = serve();
    row(recordLine(game({ game_id: 7_200_000_014 }), null, ahri, catalog), { open: true });
    const panel = document.querySelector(".game-detail") as HTMLElement;
    expect(within(panel).getByRole("region", { name: "Game review" })).toBeTruthy();
    await vi.waitFor(() => expect(asked, "only the client's match history").toEqual([{ matchId: "EUW1_7200000014" }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(within(panel).queryByRole("table")).toBeNull();
    expect(within(panel).queryByText(/No record/), "nothing said when only the client was asked").toBeNull();
  });

  test("starts open when asked, and leaves the teams out without a Riot ID to ask with", async () => {
    serve();
    row(recordLine(game(), null, null, catalog), { detail: detail({ owner: null }), open: true });
    const panel = document.querySelector(".game-detail") as HTMLElement;
    expect(panel.hidden).toBe(false);
    expect(within(panel).getByRole("region", { name: "Game review" })).toBeTruthy();
    expect(within(panel).queryByRole("table")).toBeNull();
  });

  test("opens someone else's game on its teams alone", async () => {
    serve();
    row(matchLine(ahri, "EUW1", catalog), { open: true });
    const panel = document.querySelector(".game-detail") as HTMLElement;
    expect(await within(panel).findAllByRole("table")).toHaveLength(2);
    expect(within(panel).queryByRole("region", { name: "Game review" })).toBeNull();
  });
});

import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { clock } from "./format";
import { PacePanel, RECENT_GAMES } from "./PacePanel";
import type { Benchmark, GameRecord, LengthStats, Role } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const spread = (mid: number) => ({ low: mid * 0.9, mid, high: mid * 1.1 });

/** Usually 7 CS a minute, with the middle half 10% either side; items done at 11:00, 18:00 and 24:00. */
function benchmark(minutes: number): Benchmark {
  return {
    champion: 103,
    role: "MIDDLE",
    patch: "16.23",
    rank: "ALL",
    games: 4210,
    cs: Array.from({ length: minutes }, (_, i) => spread((i + 1) * 7)),
    gold: Array.from({ length: minutes }, (_, i) => spread(500 + (i + 1) * 400)),
    core_item_times: [spread(660), spread(1080), spread(1440), spread(1800)],
  };
}

/** Ahri mid loses short games and wins long ones; too few games ran past 35:00 to say. */
const lengths: LengthStats = {
  champion: 103,
  role: "MIDDLE",
  games: [400, 1000, 1200, 800, 60],
  wins: [180, 490, 612, 440, 45],
};

/** A game with `at20` CS by 20:00, lasting `minutes`. */
function game(champion: string, role: Role, at20: number, won: boolean | null = true, minutes = 25): GameRecord {
  return {
    ended_at: 0,
    game_id: null,
    champion,
    skin: null,
    role,
    opponent: null,
    won,
    seconds: minutes * 60,
    cs: Array.from({ length: minutes }, (_, i) => Math.round((at20 * (i + 1)) / 20)),
    deaths: [],
    note: null,
    patch: "16.23",
    first_clear: [],
    player: null,
    teams: null,
    badges: null,
    goal: null,
  };
}

function serve(answer: Benchmark | null | string, games: GameRecord[] = []) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "games") return games;
    if (cmd !== "benchmark") throw new Error(`unexpected ${cmd}`);
    asked.push(args);
    if (typeof answer === "string") throw answer;
    return answer;
  });
  return asked;
}

const panel = (stats?: LengthStats) =>
  render(() => <PacePanel slug="Ahri" lane="MIDDLE" rank="GOLD" lengths={stats} />);

/** Each lower third of the row called `name` as its label block, then its value blocks. */
const thirds = async (name: string) =>
  within(await screen.findByRole("list", { name }))
    .getAllByRole("listitem")
    .map((li) => [...li.children].map((block) => block.textContent));

describe("PacePanel", () => {
  test("shows the champion's win rate by game length and when its items are usually done", async () => {
    const asked = serve(benchmark(30));
    panel(lengths);

    expect(await screen.findByRole("heading", { name: "Pace · Mid" })).toBeTruthy();
    expect(await thirds("Win rate by game length"), "a length with too few games is left out").toEqual([
      ["Before 20:00", "45.0%"],
      ["20:00 to 25:00", "49.0%"],
      ["25:00 to 30:00", "51.0%"],
      ["30:00 to 35:00", "55.0%"],
    ]);
    expect(await thirds("Items usually done by")).toEqual([
      ["First item", "11:00"],
      ["Second item", "18:00"],
      ["Third item", "24:00"],
    ]);
    expect(asked).toEqual([{ slug: "Ahri", role: "MIDDLE", rank: "GOLD" }]);
    expect(await thirds("Farm"), "the usual alone before you play it there").toEqual([["CS a minute", "Usual 7.0"]]);
  });

  test("sets your record and your CS a minute on the champion and role beside the usual", async () => {
    const latest = [
      game("Zed", "MIDDLE", 300),
      game("Ahri", "TOP", 300),
      ...Array.from({ length: RECENT_GAMES }, (_, i) => game("Ahri", "MIDDLE", 160, i < 6)),
      game("Ahri", "MIDDLE", 20, null),
      game("Ahri", "MIDDLE", 20, false),
    ];
    serve(benchmark(30), latest);
    panel();

    expect(await thirds("Your games"), "every decided game counts; the CS is from the latest").toEqual([
      ["Record", "6 Won 5 Lost", "54.5%"],
      ["CS a minute", "You 8.0", "Usual 7.0"],
    ]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Ahead");
  });

  test("calls your CS behind below the middle half of players, and makes no call inside it", async () => {
    serve(benchmark(30), [game("Ahri", "MIDDLE", 120, false)]);
    const { unmount } = panel();
    expect(await thirds("Your games")).toEqual([
      ["Record", "0 Won 1 Lost", "0.0%"],
      ["CS a minute", "You 6.0", "Usual 7.0"],
    ]);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Behind");
    unmount();

    serve(benchmark(30), [game("Ahri", "MIDDLE", 144)]);
    panel();
    expect(await thirds("Your games")).toContainEqual(["CS a minute", "You 7.2", "Usual 7.0"]);
    expect(screen.queryByRole("img")).toBeNull();
  });

  test("shows your CS alone when there is no usual, and leaves it out of games that ended early", async () => {
    serve(null, [game("Ahri", "MIDDLE", 132), game("Ahri", "MIDDLE", 300, true, 16)]);
    const { unmount } = panel();
    expect(await thirds("Your games")).toEqual([
      ["Record", "2 Won 0 Lost", "100.0%"],
      ["CS a minute", "You 6.6"],
    ]);
    expect(screen.queryByRole("list", { name: "Items usually done by" })).toBeNull();
    unmount();

    serve(benchmark(12), [game("Ahri", "MIDDLE", 300, true, 16)]);
    panel();
    expect(await thirds("Your games")).toEqual([["Record", "1 Won 0 Lost", "100.0%"]]);
  });

  test("shows nothing without any pace, and says when loading fails", async () => {
    const asked = serve(null);
    const { unmount } = panel();
    await new Promise((settled) => setTimeout(settled, 0));
    expect(asked).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "Pace" })).toBeNull();
    unmount();

    serve("network: offline");
    panel();
    expect(await screen.findByText("Could not load the pace.")).toBeTruthy();
  });

  test("clock", () => {
    expect([clock(59.6), clock(600), clock(725)]).toEqual(["1:00", "10:00", "12:05"]);
  });
});

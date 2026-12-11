import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { clock, PacePanel, RECENT_GAMES } from "./PacePanel";
import type { Benchmark, GameRecord, Role } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const spread = (mid: number) => ({ low: mid * 0.9, mid, high: mid * 1.1 });

/** Usually 70 CS at 10, 105 at 15 and 140 at 20, with the middle half 10% either side. */
function benchmark(minutes: number): Benchmark {
  return {
    champion: 103,
    role: "MIDDLE",
    patch: "16.23",
    rank: "ALL",
    games: 4210,
    cs: Array.from({ length: minutes }, (_, i) => spread((i + 1) * 7)),
    gold: Array.from({ length: minutes }, (_, i) => spread(500 + (i + 1) * 400)),
    core_item_times: [spread(660), spread(1080)],
  };
}

/** A game whose CS reads `at10`, `at15` and `at20` at those minutes, lasting `minutes`. */
function game(champion: string, role: Role, [at10, at15, at20]: number[], minutes = 25): GameRecord {
  const cs = Array.from({ length: minutes }, (_, i) => (i < 10 ? at10 : i < 15 ? at15 : at20) ?? 0);
  return {
    ended_at: 0,
    game_id: null,
    champion,
    skin: null,
    role,
    opponent: null,
    won: true,
    seconds: minutes * 60,
    cs,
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

const panel = () => render(() => <PacePanel slug="Ahri" lane="MIDDLE" rank="GOLD" />);

/** Each lower third as its label block, then its value blocks. */
const thirds = async () =>
  within(await screen.findByRole("list", { name: "CS by minute" }))
    .getAllByRole("listitem")
    .map((li) => [...li.children].map((block) => block.textContent));

describe("PacePanel", () => {
  test("sets your CS from your latest games on the champion and role beside the usual", async () => {
    const latest = [
      game("Zed", "MIDDLE", [300, 300, 300]),
      game("Ahri", "TOP", [300, 300, 300]),
      ...Array.from({ length: RECENT_GAMES }, (_, i) => game("Ahri", "MIDDLE", [i < 5 ? 80 : 90, 100, 120])),
      game("Ahri", "MIDDLE", [200, 200, 200]),
    ];
    const asked = serve(benchmark(30), latest);
    panel();

    expect(await screen.findByRole("heading", { name: "Pace · Mid" })).toBeTruthy();
    expect(await thirds()).toEqual([
      ["CS at 10:00", "You 85", "Usual 70"],
      ["CS at 15:00", "You 100", "Usual 105"],
      ["CS at 20:00", "You 120", "Usual 140"],
    ]);
    expect(asked).toEqual([{ slug: "Ahri", role: "MIDDLE", rank: "GOLD" }]);
    const calls = screen.getAllByRole("img").map((arrow) => arrow.getAttribute("aria-label"));
    expect(calls, "ahead above the middle half, behind below it, nothing within").toEqual(["Ahead", "Behind"]);
    expect(screen.queryByText(/games|–|gold|item/i)).toBeNull();
  });

  test("shows the usual alone before you play the champion in that role", async () => {
    serve(benchmark(30), [game("Ahri", "TOP", [60, 90, 120])]);
    panel();
    expect(await thirds()).toEqual([
      ["CS at 10:00", "Usual 70"],
      ["CS at 15:00", "Usual 105"],
      ["CS at 20:00", "Usual 140"],
    ]);
  });

  test("shows your CS alone, with no call, when there is no usual for this rank", async () => {
    serve(null, [game("Ahri", "MIDDLE", [61, 95, 131])]);
    panel();
    expect(await thirds()).toEqual([
      ["CS at 10:00", "You 61"],
      ["CS at 15:00", "You 95"],
      ["CS at 20:00", "You 131"],
    ]);
    expect(screen.queryByRole("img")).toBeNull();
  });

  test("leaves out minutes neither you nor the usual games reached", async () => {
    serve(benchmark(12), [game("Ahri", "MIDDLE", [61, 95, 131], 16)]);
    panel();
    expect(await thirds()).toEqual([
      ["CS at 10:00", "You 61", "Usual 70"],
      ["CS at 15:00", "You 95"],
    ]);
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
    expect(await screen.findByText("Could not load the pace: network: offline")).toBeTruthy();
  });

  test("clock", () => {
    expect([clock(59.6), clock(600), clock(725)]).toEqual(["1:00", "10:00", "12:05"]);
  });
});

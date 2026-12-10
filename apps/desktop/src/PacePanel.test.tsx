import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { clock, PacePanel } from "./PacePanel";
import type { Benchmark } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const spread = (mid: number) => ({ low: mid * 0.9, mid, high: mid * 1.1 });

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

function serve(answer: Benchmark | null | string) {
  mockIPC((cmd) => {
    if (cmd !== "benchmark") throw new Error(`unexpected ${cmd}`);
    if (typeof answer === "string") throw answer;
    return answer;
  });
}

const panel = () => render(() => <PacePanel slug="Ahri" lane="MIDDLE" rank="ALL" />);

/** Each lower third in a list as its label block, then its value blocks. */
const thirds = async (list: string) =>
  within(await screen.findByRole("list", { name: list }))
    .getAllByRole("listitem")
    .map((li) => [...li.children].map((block) => block.textContent));

describe("PacePanel", () => {
  test("shows the middle game's CS and gold at 10, 15 and 20 minutes, and when core items come", async () => {
    serve(benchmark(30));
    panel();

    expect(await thirds("Pace by minute")).toEqual([
      ["10 min", "CS 70", "Gold 4,500"],
      ["15 min", "CS 105", "Gold 6,500"],
      ["20 min", "CS 140", "Gold 8,500"],
    ]);
    expect(await thirds("Core item timings")).toEqual([
      ["First item", "11:00"],
      ["Second item", "18:00"],
    ]);
    expect(screen.queryByText(/games|–/)).toBeNull();
  });

  test("leaves out minutes the games did not reach", async () => {
    serve(benchmark(12));
    panel();
    expect(await thirds("Pace by minute")).toEqual([["10 min", "CS 70", "Gold 4,500"]]);
  });

  test("says when there is no pace for this rank, and when loading fails", async () => {
    serve(null);
    const { unmount } = panel();
    expect(await screen.findByText("No pace for this rank yet.")).toBeTruthy();
    unmount();

    serve("network: offline");
    panel();
    expect(await screen.findByText("Could not load the pace. network: offline")).toBeTruthy();
  });

  test("clock", () => {
    expect([clock(59.6), clock(600), clock(725)]).toEqual(["1:00", "10:00", "12:05"]);
  });
});

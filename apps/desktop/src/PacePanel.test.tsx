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

describe("PacePanel", () => {
  test("shows the usual CS and gold at 10, 15 and 20 minutes, and when core items come", async () => {
    serve(benchmark(30));
    panel();

    expect(await screen.findByText(/The middle half of 4,210 games/)).toBeTruthy();
    const rows = within(screen.getByRole("table"))
      .getAllByRole("row")
      .slice(1)
      .map((r) =>
        within(r)
          .getAllByRole("cell")
          .map((c) => c.textContent),
      );
    expect(rows).toEqual([
      ["10", "63–77", "4,050–4,950"],
      ["15", "95–116", "5,850–7,150"],
      ["20", "126–154", "7,650–9,350"],
    ]);
    const items = within(screen.getByRole("list", { name: "Core item timings" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "First item by 11:00 (9:54–12:06)",
      "Second item by 18:00 (16:12–19:48)",
    ]);
  });

  test("leaves out minutes the games did not reach", async () => {
    serve(benchmark(12));
    panel();
    await screen.findByRole("table");
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);
  });

  test("says when too few games are recorded, and when loading fails", async () => {
    serve(null);
    const { unmount } = panel();
    expect(await screen.findByText("Too few games recorded to show a pace yet.")).toBeTruthy();
    unmount();

    serve("network: offline");
    panel();
    expect(await screen.findByText("Could not load the pace. network: offline")).toBeTruthy();
  });

  test("clock", () => {
    expect([clock(59.6), clock(600), clock(725)]).toEqual(["1:00", "10:00", "12:05"]);
  });
});

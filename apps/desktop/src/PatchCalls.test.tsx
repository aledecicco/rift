import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import { describe, expect, it } from "vitest";
import { PatchCalls } from "./PatchCalls";
import { catalog } from "./testing/fixtures";
import type { PatchCalls as Calls } from "./types";

const calls: Calls = {
  from: "16.22",
  to: "16.23",
  champions: [
    {
      id: 103,
      slug: "Ahri",
      name: "Ahri",
      role: "MIDDLE",
      before: { games: 5_000, rate: 50.2 },
      direction: "up",
      predicted: 1.2,
      now: { games: 1_240, rate: 51.0 },
      margin: 0.5,
      track: [
        { day: 2, games: 220, rate: 52.2 },
        { day: 6, games: 1_240, rate: 51.0 },
      ],
    },
    {
      id: 62,
      slug: "MonkeyKing",
      name: "Wukong",
      role: "TOP",
      before: { games: 3_000, rate: 51.0 },
      direction: "down",
      predicted: null,
      now: null,
      margin: null,
      track: [],
    },
  ],
  record: [{ patch: "16.22", calls: 14, right: 11 }],
  miss: 0.6,
};
const answer = (value: Calls | null) =>
  mockIPC((cmd) => {
    if (cmd === "patch_calls") return value;
    throw new Error(`unexpected ${cmd}`);
  });

describe("PatchCalls", () => {
  it("sets each call beside the win rates around it, and tells how earlier calls went", async () => {
    answer(calls);
    const { getByRole, getAllByRole } = render(() => <PatchCalls catalog={catalog} onOpen={() => {}} />);
    const section = await waitFor(() => getByRole("region", { name: "Crit's predictions" }));
    const rows = getAllByRole("row").map((r) => [...r.children].map((cell) => cell.textContent?.trim()));
    expect(rows).toEqual([
      ["Champion", "On 16.22", "Predicted", "On 16.23", "Day by day", "Result"],
      ["AhriMid", "50.2%", "Up 1.251.4%", "51.0%1,240 games", "", "As predicted0.4 off"],
      ["WukongTop", "51.0%", "Down", "No games yet", "–", "–"],
    ]);
    expect(section.querySelector(".meta")?.textContent).toContain("usually land within 0.6 points");
    expect(section.querySelector("svg")?.getAttribute("aria-label")).toBe(
      "Day 2: 52.2%. Day 6: 51.0%. Predicted 51.4%.",
    );
    expect(section.querySelector(".calls-record")?.textContent).toBe(
      "11 of 14 clear moves on 16.22 went the way Crit said.",
    );
  });

  it("says a move too small to tell, a miss, and a call that goes either way", async () => {
    const [ahri] = calls.champions;
    if (!ahri) throw new Error("no call");
    answer({
      ...calls,
      miss: null,
      record: [],
      champions: [
        { ...ahri, margin: 0.9 },
        { ...ahri, id: 62, slug: "MonkeyKing", name: "Wukong", now: { games: 900, rate: 49.0 } },
        { ...ahri, id: 238, slug: "Zed", name: "Zed", direction: null, predicted: null, track: [] },
      ],
    });
    const { getByRole, getAllByRole } = render(() => <PatchCalls catalog={catalog} onOpen={() => {}} />);
    const section = await waitFor(() => getByRole("region", { name: "Crit's predictions" }));
    const cells = getAllByRole("row")
      .slice(1)
      .map((r) => [r.children[2]?.textContent, r.children[5]?.textContent]);
    expect(cells).toEqual([
      ["Up 1.251.4%", "Too close to tell0.4 off"],
      ["Up 1.251.4%", "Not as predicted2.4 off"],
      ["Either way", ""],
    ]);
    expect(section.querySelector(".meta")?.textContent).not.toContain("usually");
    expect(section.querySelector(".calls-record")).toBeNull();
  });

  it("is absent without the stats server and when no champion's numbers changed", async () => {
    answer(null);
    const first = render(() => <PatchCalls catalog={catalog} onOpen={() => {}} />);
    await Promise.resolve();
    expect(first.queryByRole("region", { name: "Crit's predictions" })).toBeNull();
    answer({ ...calls, champions: [] });
    const second = render(() => <PatchCalls catalog={catalog} onOpen={() => {}} />);
    await Promise.resolve();
    expect(second.queryByRole("region", { name: "Crit's predictions" })).toBeNull();
  });
});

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
    },
  ],
  record: [{ patch: "16.22", calls: 14, right: 11 }],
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
    const section = await waitFor(() => getByRole("region", { name: "Rift's calls" }));
    const rows = getAllByRole("row").map((r) => [...r.children].map((cell) => cell.textContent?.trim()));
    expect(rows).toEqual([
      ["Champion", "On 16.22", "Called", "On 16.23", "Off by"],
      ["AhriMid", "50.2%", "51.4% (+1.2)", "51.0% 1,240 games", "−0.4"],
      ["WukongTop", "51.0%", "Down", "–", "–"],
    ]);
    expect(section.querySelector(".calls-record")?.textContent).toBe(
      "Patch 16.22: 11 of 14 calls went the way called.",
    );
  });

  it("is absent without the stats server and when no champion's numbers changed", async () => {
    answer(null);
    const first = render(() => <PatchCalls catalog={catalog} onOpen={() => {}} />);
    await Promise.resolve();
    expect(first.queryByRole("region", { name: "Rift's calls" })).toBeNull();
    answer({ ...calls, champions: [] });
    const second = render(() => <PatchCalls catalog={catalog} onOpen={() => {}} />);
    await Promise.resolve();
    expect(second.queryByRole("region", { name: "Rift's calls" })).toBeNull();
  });
});

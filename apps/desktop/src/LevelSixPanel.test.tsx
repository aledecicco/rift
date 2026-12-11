import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import { describe, expect, it } from "vitest";
import { LevelSixPanel } from "./LevelSixPanel";
import { catalog } from "./testing/fixtures";

describe("LevelSixPanel", () => {
  it("tells who gains the most at level 6 on each team", async () => {
    const asked: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd !== "level_six") throw new Error(`unexpected ${cmd}`);
      asked.push((args as { champions: number[] }).champions);
      return [
        { champion: 103, combo: { before: 388.4, after: 633.1 } },
        { champion: 62, combo: { before: 410, after: 697 } },
      ];
    });
    const { getByRole } = render(() => <LevelSixPanel allies={[103, 64]} enemies={[62]} catalog={catalog} />);
    const section = await waitFor(() => getByRole("region", { name: "Level 6" }));
    expect([...section.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Their Wukong deals 410 at level 5, 697 at level 6 (+70%).",
      "Your Ahri deals 388 at level 5, 633 at level 6 (+63%).",
    ]);
    expect(asked).toEqual([[103, 64, 62]]);
  });

  it("shows nothing when no ultimate can be worked out", async () => {
    mockIPC(() => []);
    const { queryByRole } = render(() => <LevelSixPanel allies={[103]} enemies={[62]} catalog={catalog} />);
    await Promise.resolve();
    expect(queryByRole("region", { name: "Level 6" })).toBeNull();
  });
});

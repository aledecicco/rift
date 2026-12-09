import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DraftHelp } from "./DraftHelp";
import { catalog, midDraft } from "./testing/fixtures";
import type { ChampionId, Matchups, StatsSnapshot } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

// In the mid-draft fixture the player is top and the enemy has locked Wukong, a top laner. Its
// enemy ban on Ahri is lifted here.
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [],
  rows: [
    { champion: 103, role: "TOP", games: 900, wins: 450 },
    { champion: 62, role: "TOP", games: 3000, wins: 1500 },
  ],
};

const ahriIntoWukong: Matchups = {
  champion: 103,
  role: "TOP",
  patch: "16.23",
  rank: "ALL",
  opponents: [{ opponent: 62, games: 200, wins: 120 }],
};

function serve(pool: ChampionId[]) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "my_champions") return pool;
    if (cmd === "matchups") {
      asked.push(args);
      return [ahriIntoWukong];
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return asked;
}

const help = (onOpen = () => {}) =>
  render(() => (
    <DraftHelp
      select={{ ...midDraft(), enemy_bans: [999] }}
      catalog={catalog}
      snapshot={snapshot}
      rank="ALL"
      onOpen={onOpen}
    />
  ));

describe("DraftHelp", () => {
  test("suggests the player's own champions, with the record against the likely lane opponent", async () => {
    const asked = serve([103, 62]);
    const onOpen = vi.fn();
    help(onOpen);

    const section = await screen.findByRole("region", { name: "Picks from your champions" });
    expect(section.textContent).toContain("likely against Wukong");
    const items = await within(section).findAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual(["Ahri60.0% into Wukong over 200 games (likely 53.1%–66.5%)"]);
    expect(asked).toEqual([{ champions: [103, 62], role: "TOP", rank: "ALL" }]);

    within(section).getByRole("button", { name: "Ahri" }).click();
    expect(onOpen).toHaveBeenCalledWith("Ahri");
  });

  test("explains itself when the client has not said which champions the player plays", async () => {
    serve([]);
    help();
    expect(await screen.findByText(/once it can read them from the client/)).toBeTruthy();
  });

  test("says so when every recent champion is taken", async () => {
    serve([62]);
    help();
    expect(await screen.findByText("None of your recent champions is free for this role.")).toBeTruthy();
  });
});

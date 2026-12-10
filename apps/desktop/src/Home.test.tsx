import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { Home, mainRole, pool } from "./Home";
import { catalog, snapshot } from "./testing/fixtures";
import { game } from "./testing/games";
import { tierRows } from "./tier";
import type { Me, PatchNotes } from "./types";

afterEach(async () => {
  cleanup();
  // The goal card stops listening asynchronously; let it finish before the event mock goes.
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const NOW = new Date(2026, 0, 5, 18).getTime();
const notes: PatchNotes = {
  from: "16.22",
  to: "16.23",
  earlier: [],
  champions: [
    {
      id: 103,
      slug: "Ahri",
      name: "Ahri",
      new: false,
      changes: [{ what: "Q cooldown", before: "7", after: "6", verdict: "buff" }],
    },
    {
      id: 62,
      slug: "MonkeyKing",
      name: "Wukong",
      new: false,
      changes: [{ what: "Base armor", before: "34", after: "32", verdict: "nerf" }],
    },
  ],
  items: [],
};

function serve(me: Me | null, patch: PatchNotes | Error = notes) {
  mockIPC(
    (cmd) => {
      switch (cmd) {
        case "me":
          return me;
        case "patch_notes":
          if (patch instanceof Error) throw patch.message;
          return patch;
        case "goals":
          return { goal: null, results: [], streak: 0 };
        case "games":
          return [];
        case "queue_phase":
          return "idle";
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
}

const unranked: Me = { riot_id: { game_name: "Fennec", tag_line: "EUW" }, level: 31, profile_icon: 7, solo: null };

describe("pool and mainRole", () => {
  test("rank champions by games and find the most played role", () => {
    const games = [
      game({ champion: "Ahri", won: true }),
      game({ champion: "MonkeyKing", role: "TOP", won: false }),
      game({ champion: "MonkeyKing", role: "TOP", won: true }),
      game({ champion: "MonkeyKing", role: null, won: null }),
    ];
    expect(pool(games)).toEqual([
      { slug: "MonkeyKing", games: 3, wins: 1 },
      { slug: "Ahri", games: 1, wins: 1 },
    ]);
    expect(mainRole(games)).toBe("TOP");
    expect(mainRole([])).toBeNull();
  });
});

describe("Home", () => {
  test("shows the patch for the player's champions and links every section", async () => {
    serve(unranked);
    const onGo = vi.fn();
    const onOpen = vi.fn();
    const onOpenGame = vi.fn();
    const onOpenPlayer = vi.fn();
    const user = userEvent.setup();
    const games = [
      game({ ended_at: NOW - 30 * 60_000, champion: "Ahri", won: null, seconds: 1200 }),
      game({ ended_at: NOW - 3 * 24 * 3_600_000, champion: "MonkeyKing", role: "TOP", won: false }),
    ];
    render(() => (
      <Home
        catalog={catalog}
        games={games}
        rows={tierRows(catalog, snapshot)}
        online
        onOpen={onOpen}
        onOpenGame={onOpenGame}
        onOpenPlayer={onOpenPlayer}
        onGo={onGo}
        now={() => NOW}
      />
    ));

    expect(await screen.findByText("Unranked · level 31")).toBeTruthy();
    expect(await screen.findByTitle("Ahri: buff")).toBeTruthy();
    expect(screen.getByTitle("Wukong: nerf")).toBeTruthy();
    expect(screen.getByText("30m ago")).toBeTruthy();
    expect(screen.getByText("3d ago")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Best Mid picks" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Patch 16.23/ }));
    await user.click(screen.getByRole("button", { name: "All games" }));
    await user.click(screen.getByRole("button", { name: "Tier list" }));
    const more = within(screen.getByRole("navigation", { name: "More" }));
    for (const b of more.getAllByRole("button")) await user.click(b);
    expect(onGo.mock.calls.map((c) => c[0])).toEqual([
      "patch-notes",
      "games",
      "champions",
      "insights",
      "boards",
      "games",
      "games",
    ]);

    await user.click(screen.getByRole("button", { name: /Last game/ }));
    const recent = within(screen.getByRole("region", { name: "Recent games" }));
    await user.click(recent.getByRole("button", { name: /Wukong/ }));
    expect(onOpenGame.mock.calls).toEqual([[NOW - 30 * 60_000], [NOW - 3 * 24 * 3_600_000]]);

    await user.click(screen.getByRole("button", { name: /^Fennec#EUW/ }));
    expect(onOpenPlayer).toHaveBeenCalledWith("Fennec#EUW");

    await user.click(
      within(screen.getByRole("region", { name: "Your champions" })).getAllByRole("button")[1] as HTMLElement,
    );
    await user.click(
      within(screen.getByRole("region", { name: "Top champions" })).getByRole("button", { name: /Ahri/ }),
    );
    expect(onOpen.mock.calls).toEqual([["MonkeyKing"], ["Ahri"]]);
  });

  test("says when the player's champions did not change, and does without the patch", async () => {
    serve(unranked, { ...notes, champions: [] });
    const { unmount } = render(() => (
      <Home
        catalog={catalog}
        games={[game()]}
        rows={[]}
        online
        onOpen={() => {}}
        onOpenGame={() => {}}
        onOpenPlayer={() => {}}
        onGo={() => {}}
        now={() => NOW}
      />
    ));
    expect(await screen.findByText("Your champions are unchanged.")).toBeTruthy();
    unmount();

    serve(unranked, new Error("offline"));
    const onGo = vi.fn();
    render(() => (
      <Home
        catalog={catalog}
        games={[]}
        rows={[]}
        online={false}
        onOpen={() => {}}
        onOpenGame={() => {}}
        onOpenPlayer={() => {}}
        onGo={onGo}
      />
    ));
    expect(await screen.findByText("Unranked · level 31")).toBeTruthy();
    expect(screen.queryByText(/^Patch/)).toBeNull();
    expect(screen.getByRole("heading", { name: "Best picks" })).toBeTruthy();
    const boards = within(screen.getByRole("navigation", { name: "More" })).getByRole("button", { name: /Boards/ });
    expect((boards as HTMLButtonElement).disabled).toBe(true);
    expect(boards.textContent).toContain("Not open yet");
    await userEvent.setup().click(boards);
    expect(onGo).not.toHaveBeenCalled();
  });
});

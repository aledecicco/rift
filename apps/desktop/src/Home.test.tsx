import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { openConstruction } from "./construction";
import { ownLines } from "./gameline";
import { Home, pool } from "./Home";
import { catalog, snapshot } from "./testing/fixtures";
import { death, game } from "./testing/games";
import { tipOf } from "./testing/tips";
import { tierRows } from "./tier";
import type { GameRecord, Me, PatchNotes } from "./types";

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

function serve(patch: PatchNotes | Error = notes) {
  mockIPC(
    (cmd) => {
      switch (cmd) {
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
const lines = (games: GameRecord[]) =>
  ownLines({ region: "EUW1", records: games, timelines: [], matches: [] }, catalog);

describe("pool", () => {
  test("ranks champions by games", () => {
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
  });
});

describe("Home", () => {
  test("shows the patch for the player's champions and links every section", async () => {
    serve();
    const onGo = vi.fn();
    const onOpen = vi.fn();
    const onOpenGame = vi.fn();
    const onOpenPlayer = vi.fn();
    const user = userEvent.setup();
    const games = [
      game({ ended_at: NOW - 30 * 60_000, champion: "Ahri", won: null, seconds: 1200, deaths: [death()] }),
      game({ ended_at: NOW - 3 * 24 * 3_600_000, champion: "MonkeyKing", role: "TOP", won: false }),
    ];
    render(() => (
      <Home
        catalog={catalog}
        me={unranked}
        games={games}
        recent={lines(games)}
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
    expect(screen.queryByText(/Last seen/), "the client shows them now").toBeNull();
    await screen.findByText(/^Patch /);
    expect(await tipOf(document.querySelector(".patch-for-you .chip.buff"))).toBe("Ahri: buff");
    expect(await tipOf(document.querySelector(".patch-for-you .chip.nerf"))).toBe("Wukong: nerf");
    expect(screen.getByText("30 min ago")).toBeTruthy();
    expect(screen.getByText("3 d ago")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Last game/ }).textContent).toContain("1 death · ");
    expect(screen.getByRole("button", { name: /Last game/ }).textContent).toContain("CS/min · 30 min ago");
    expect(screen.getByRole("heading", { name: "Best Mid picks" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Patch 16.23/ }));
    await user.click(screen.getByRole("button", { name: "All games" }));
    await user.click(screen.getByRole("button", { name: "Tier list" }));
    const more = within(screen.getByRole("navigation", { name: "More" }));
    for (const b of more.getAllByRole("button")) await user.click(b);
    expect(onGo.mock.calls.map((c) => c[0])).toEqual([
      "patch-notes",
      "profile",
      "champions",
      "insights",
      "boards",
      "profile",
    ]);

    await user.click(screen.getByRole("button", { name: /Last game/ }));
    const recent = within(screen.getByRole("region", { name: "Recent games" }));
    await user.click(recent.getByRole("button", { name: /Wukong/ }));
    expect(onOpenGame.mock.calls).toEqual([[NOW - 30 * 60_000], [NOW - 3 * 24 * 3_600_000]]);

    await user.click(screen.getByRole("button", { name: /^Fennec#EUW/ }));
    expect(onOpenPlayer.mock.calls, "Your year, then the name").toEqual([["Fennec#EUW"], ["Fennec#EUW"]]);

    await user.click(
      within(screen.getByRole("region", { name: "Your champions" })).getAllByRole("button")[1] as HTMLElement,
    );
    await user.click(
      within(screen.getByRole("region", { name: "Top champions" })).getByRole("button", { name: /Ahri/ }),
    );
    expect(onOpen.mock.calls).toEqual([["MonkeyKing"], ["Ahri"]]);
  });

  test("keeps the player the client last showed while it is closed, and says since when", async () => {
    serve();
    const onOpenPlayer = vi.fn();
    render(() => (
      <Home
        catalog={catalog}
        me={{ ...unranked, seen_at: NOW - 2 * 3_600_000 }}
        games={[]}
        recent={[]}
        rows={[]}
        online={false}
        onOpen={() => {}}
        onOpenGame={() => {}}
        onOpenPlayer={onOpenPlayer}
        onGo={() => {}}
        now={() => NOW}
      />
    ));
    expect((await screen.findByText("Last seen")).parentElement?.textContent).toBe("Last seen2 h ago");
    await userEvent.setup().click(screen.getByRole("button", { name: /^Fennec#EUW/ }));
    expect(onOpenPlayer.mock.calls).toEqual([["Fennec#EUW"]]);
  });

  test("says when the player's champions did not change, and does without the patch", async () => {
    serve({ ...notes, champions: [] });
    const { unmount } = render(() => (
      <Home
        catalog={catalog}
        me={undefined}
        games={[game()]}
        recent={lines([game()])}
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
    expect(screen.queryByText(/League client/), "nothing until the client answers").toBeNull();
    unmount();

    serve(new Error("offline"));
    const onGo = vi.fn();
    render(() => (
      <Home
        catalog={catalog}
        me={null}
        games={[]}
        recent={[]}
        rows={[]}
        online={false}
        onOpen={() => {}}
        onOpenGame={() => {}}
        onOpenPlayer={() => {}}
        onGo={onGo}
      />
    ));
    expect(await screen.findByRole("heading", { name: "Best picks" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /#/ }), "no rank before the client shows a player").toBeNull();
    expect(screen.queryByText(/^Patch/)).toBeNull();
    const year = within(screen.getByRole("navigation", { name: "More" })).getByRole("button", { name: /Your year/ });
    expect((year as HTMLButtonElement).disabled, "no profile to open without the client").toBe(true);
    const boards = within(screen.getByRole("navigation", { name: "More" })).getByRole("button", { name: /Boards/ });
    expect(boards.textContent).toContain("Under construction");
    await userEvent.setup().click(boards);
    expect(onGo).toHaveBeenCalledWith("boards");
    cleanup();

    // With the boards open, they wait for real numbers.
    openConstruction();
    onGo.mockClear();
    render(() => (
      <Home
        catalog={catalog}
        me={null}
        games={[]}
        recent={[]}
        rows={[]}
        online={false}
        onOpen={() => {}}
        onOpenGame={() => {}}
        onOpenPlayer={() => {}}
        onGo={onGo}
      />
    ));
    const shut = within(screen.getByRole("navigation", { name: "More" })).getByRole("button", { name: /Boards/ });
    expect((shut as HTMLButtonElement).disabled).toBe(true);
    expect(shut.textContent, "shut without a word on why").toBe("Boards");
    const clips = within(screen.getByRole("navigation", { name: "More" })).getByRole("button", { name: /Highlights/ });
    expect(clips.textContent).toBe("Highlights");
    await userEvent.setup().click(shut);
    expect(onGo).not.toHaveBeenCalled();
    openConstruction(false);
  });
});

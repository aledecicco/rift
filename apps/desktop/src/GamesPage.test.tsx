import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { GamesPage } from "./GamesPage";
import { catalog, snapshot } from "./testing/fixtures";
import { death, game } from "./testing/games";
import type { GameRecord, ReplayOpened } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

let submitted: unknown = null;

function serve(served: GameRecord[], opened: ReplayOpened = "watching", clips: ReplayOpened | Error = "watching") {
  const games = [...served];
  const goals: unknown[] = [];
  const watched: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "games") return [...games];
      if (cmd === "set_note") {
        const { endedAt, note } = args as { endedAt: number; note: string };
        const i = games.findIndex((g) => g.ended_at === endedAt);
        games[i] = { ...(games[i] as GameRecord), note };
        return null;
      }
      if (cmd === "benchmark") return null;
      if (cmd === "set_goal") {
        goals.push((args as { goal: unknown }).goal);
        return { goal: null, results: [], streak: 0 };
      }
      if (cmd === "submit_clear") return submitted;
      if (cmd === "make_clips") {
        if (clips instanceof Error) throw clips.message;
        return clips;
      }
      if (cmd === "watch_moment") {
        watched.push(args);
        return opened;
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return { watched, games, goals };
}

const page = () => render(() => <GamesPage catalog={catalog} snapshot={snapshot} onBack={() => {}} />);

describe("GamesPage", () => {
  test("explains each death of the latest game and opens its replay before it", async () => {
    const { watched } = serve([
      game({ deaths: [death({ at: 405, enemies: 3 }), death({ at: 900, enemies: 2, unspent_gold: 2100 })] }),
      game({ ended_at: 1_600_000_000_000, champion: "MonkeyKing", won: false }),
    ]);
    page();

    const review = await screen.findByRole("region", { name: "Game review" });
    expect(review.textContent).toContain("Ahri vs Wukong Win · 30:34");
    expect(review.textContent).toContain("2 deaths came against two or more enemies");
    const deaths = within(review)
      .getAllByRole("listitem")
      .filter((li) => li.parentElement?.className === "deaths");
    expect(deaths.map((d) => d.querySelector(".time")?.textContent)).toEqual(["6:45", "15:00"]);
    expect(deaths[1]?.textContent).toContain("2,100 gold unspent");

    fireEvent.click(within(review).getByRole("button", { name: "Watch from 6:30" }));
    expect(await screen.findByText(/Opening the replay/)).toBeTruthy();
    expect(watched).toEqual([{ gameId: 42, at: 405 }]);
  });

  test("keeps a note for the next time against the same opponent", async () => {
    const { games } = serve([game()]);
    page();
    const box = await screen.findByLabelText("A line for next time against Wukong");
    fireEvent.input(box, { target: { value: "Dodge his E, then trade" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(await screen.findByText("Saved. It comes back in champion select.")).toBeTruthy();
    expect(games[0]?.note).toBe("Dodge his E, then trade");
  });

  test("offers the game's one thing as the next focus goal", async () => {
    const { goals } = serve([game({ deaths: [death({ at: 190 }), death({ at: 560 })] })]);
    page();
    const card = await screen.findByRole("region", { name: "The one thing" });
    expect(card.textContent).toContain("You died 2 times before 10:00, at 3:10, 9:20.");
    fireEvent.click(
      within(card).getByRole("button", { name: "Make “At most 1 death before 10 minutes” my focus goal" }),
    );
    expect(await within(card).findByText("Set. The overlay tracks it next game.")).toBeTruthy();
    expect(goals).toEqual([{ kind: "deaths_before_ten", max: 1 }]);
  });

  test("switches to an older game", async () => {
    serve([game(), game({ ended_at: 1_600_000_000_000, champion: "MonkeyKing", opponent: null, won: false })]);
    page();
    const list = await screen.findByRole("list", { name: "Recent games" });
    fireEvent.click(within(list).getByRole("button", { name: /Wukong/ }));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Game review" }).textContent).toBe(
        "Wukong Loss · 30:34Make highlight clipsNo deaths. A clean game.",
      ),
    );
  });

  test("says how games appear before there are any, and shows one as soon as it is recorded", async () => {
    const { games } = serve([]);
    page();
    expect(await screen.findByText(/Play a game with Rift open/)).toBeTruthy();

    games.push(game());
    await emit("games");
    expect((await screen.findByRole("region", { name: "Game review" })).textContent).toContain("Ahri vs Wukong");
  });

  test("without a game id there is no replay to open", async () => {
    serve([game({ game_id: null, deaths: [death()] })]);
    page();
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: /Watch from/ })).toBeNull();
  });

  test("shows a jungler's clear, camp by camp, to the tenth", async () => {
    serve([game({ champion: "MonkeyKing", role: "JUNGLE", clear: [103.3, 124.9, 141.1, 170, 181.6, 192.4, 230] })]);
    page();
    const review = await screen.findByRole("region", { name: "Game review" });
    expect(review.querySelector(".clear-splits")?.textContent).toBe(
      "Clear 1: 1:43.3 · 2: 2:04.9 · 3: 2:21.1 · 4: 2:50.0 · 5: 3:01.6 · 6: 3:12.4 · 7: 3:50.0 · full clear 3:12.4",
    );
  });

  test("films the game's highlights and follows the clips as they are made", async () => {
    serve([game()]);
    page();
    const clips = within(await screen.findByRole("region", { name: "Game review" }));
    fireEvent.click(clips.getByRole("button", { name: "Make highlight clips" }));
    expect(await clips.findByText(/Filming starts once it has loaded/)).toBeTruthy();

    await emit("clips", { game_id: 7, total: 3, made: [], error: null, done: false });
    await emit("clips", { game_id: 42, total: 2, made: ["C:/Videos/Rift/42-1.webm"], error: null, done: false });
    expect(await clips.findByText("1 of 2 clips made…")).toBeTruthy();
    expect(clips.getByText("C:/Videos/Rift/42-1.webm")).toBeTruthy();
    await emit("clips", { game_id: 42, total: 2, made: ["a", "b"], error: null, done: true });
    expect(await clips.findByText("2 of 2 clips made, in your Videos folder under Rift.")).toBeTruthy();
    await emit("clips", { game_id: 42, total: 2, made: ["a"], error: "the game took too long", done: true });
    expect(await clips.findByText("1 of 2 clips made. Stopped: the game took too long")).toBeTruthy();
  });

  test("says why clips could not start", async () => {
    serve([game()], "watching", "downloading");
    const { unmount } = page();
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText(/The client is downloading the replay/)).toBeTruthy();
    unmount();

    serve([game()], "watching", new Error("no kills in this game to make clips of"));
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText("Could not make clips. no kills in this game to make clips of")).toBeTruthy();
  });

  test("puts a full clear on the global board, and says why it could not", async () => {
    const clear = [103.3, 124.9, 141.1, 170, 181.6, 192.4];
    const board = { champion: 62, fastest: [181.2, 192.4], players: 2, yours: { time: 192.4, rank: 2 } };
    const answers: [unknown, RegExp][] = [
      [{ kind: "ranked", board }, /^Your best, 3:12.4, is #2 of 2 on Wukong\. The fastest is 3:01.2\. Checked/],
      [{ kind: "ranked", board: { ...board, fastest: [], yours: null } }, /^Checked against Riot's record/],
      [{ kind: "not_yet" }, /has not published this game yet/],
      [
        { kind: "rejected", reason: "faster than any clear Rift believes" },
        /^Not taken: faster than any clear Rift believes\.$/,
      ],
      [{ kind: "no_server" }, /need the Rift server/],
    ];
    for (const [answer, text] of answers) {
      submitted = answer;
      serve([game({ champion: "MonkeyKing", clear })]);
      const { unmount } = page();
      fireEvent.click(await screen.findByRole("button", { name: "Put it on the global board" }));
      await waitFor(() =>
        expect(document.querySelector(".global-board [role=status]")?.textContent?.trim()).toMatch(text),
      );
      unmount();
    }
    serve([game({ champion: "MonkeyKing", clear: clear.slice(0, 5) }), game({ ended_at: 1, clear, player: null })]);
    page();
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: "Put it on the global board" })).toBeNull();
  });

  test("owns up when a clear cannot be sent", async () => {
    serve([game({ champion: "MonkeyKing", clear: [1, 2, 3, 4, 5, 6] })]);
    mockIPC(
      (cmd) => {
        if (cmd === "games") return [game({ champion: "MonkeyKing", clear: [1, 2, 3, 4, 5, 6] })];
        if (cmd === "benchmark") return null;
        throw "network down";
      },
      { shouldMockEvents: true },
    );
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Put it on the global board" }));
    expect(await screen.findByText(/Could not send the clear\. network down/)).toBeTruthy();
  });
});

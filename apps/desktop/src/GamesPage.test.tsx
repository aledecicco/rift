import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { BadgeRuns, GamesPage } from "./GamesPage";
import { catalog, snapshot } from "./testing/fixtures";
import { death, game } from "./testing/games";
import { own } from "./testing/timelines";
import type { GameRecord, ReplayOpened } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

let submitted: unknown = null;
let timelines: unknown = { available: false, games: [], missing: 0 };
let rarity: unknown = [];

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
      if (cmd === "submit_game") return submitted;
      if (cmd === "timelines") return timelines;
      if (cmd === "badge_rarity") {
        if (rarity instanceof Error) throw rarity.message;
        return rarity;
      }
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

const page = (props: { online?: boolean; selected?: number } = {}) =>
  render(() => <GamesPage catalog={catalog} snapshot={snapshot} {...props} />);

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
    page({ online: true });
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
        "Wukong Loss · 30:34Put this game on the boardsMake highlight clipsNo deaths. A clean game.",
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
    const camps = within(review).getByRole("list", { name: "Clear" });
    expect(
      within(camps)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["11:43.3", "22:04.9", "32:21.1", "42:50.0", "53:01.6", "63:12.4", "73:50.0"]);
    expect(review.querySelector(".clear-splits .third")?.textContent).toBe("Full clear3:12.4");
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

  test("puts a game on the boards, and says why it could not", async () => {
    const board = {
      id: "jungle-cs-10",
      role: "JUNGLE",
      title: "Jungle CS by 10 minutes",
      unit: "count",
      better: "higher",
      players: 9,
      top: [],
      yours: { rank: 3, value: 71, champion: 62, name: null },
    };
    const answers: [unknown, RegExp][] = [
      [{ kind: "placed", boards: [board] }, /^On the boards: #3 of 9 for jungle cs by 10 minutes\./],
      [{ kind: "not_yet" }, /has not published this game yet/],
      [{ kind: "rejected", reason: "only ranked games go on the boards" }, /^Not taken: only ranked games/],
    ];
    for (const [answer, text] of answers) {
      submitted = answer;
      serve([game({ champion: "MonkeyKing" })]);
      const { unmount } = page({ online: true });
      fireEvent.click(await screen.findByRole("button", { name: "Put this game on the boards" }));
      await waitFor(() =>
        expect(document.querySelector(".game-boards [role=status]")?.textContent?.trim()).toMatch(text),
      );
      unmount();
    }
    serve([game({ player: null })]);
    page({ online: true });
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: "Put this game on the boards" })).toBeNull();
  });

  test("owns up when a game cannot be sent", async () => {
    mockIPC(
      (cmd) => {
        if (cmd === "games") return [game({ champion: "MonkeyKing" })];
        if (cmd === "benchmark") return null;
        throw "network down";
      },
      { shouldMockEvents: true },
    );
    page({ online: true });
    fireEvent.click(await screen.findByRole("button", { name: "Put this game on the boards" }));
    expect(await screen.findByText(/Could not send the game\. network down/)).toBeTruthy();
  });

  test("offline, keeps the boards button off and reads the game without usual numbers", async () => {
    const asked: string[] = [];
    mockIPC(
      (cmd) => {
        asked.push(cmd);
        if (cmd === "games") return [game({ cs: Array.from({ length: 30 }, (_, i) => (i + 1) * 3) })];
        if (cmd === "timelines") return { available: false, games: [], missing: 0 };
        throw new Error(`unexpected ${cmd}`);
      },
      { shouldMockEvents: true },
    );
    page();
    const button = await screen.findByRole("button", { name: "Put this game on the boards" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).not.toContain("submit_game");
    expect(asked).not.toContain("benchmark");
  });

  test("calls the player's patterns, and leaves them out until there are enough games", async () => {
    // Ten evening sessions of a win then three losses, a day apart.
    const sessions = Array.from({ length: 10 }, (_, d) =>
      [true, false, false, false]
        .map((won, i) => game({ ended_at: Date.UTC(2026, 0, 20 - d, 18) + (i + 1) * 1_800_000, seconds: 1800, won }))
        .reverse(),
    ).flat();
    serve(sessions);
    const { unmount } = page();
    const found = within(await screen.findByRole("region", { name: "Your patterns" }));
    const first = found.getAllByRole("listitem")[0] as HTMLElement;
    expect(first.textContent).toBe("First game of a session100%Better0% otherwiseYou start sessions strong.");
    expect(first.classList.contains("better")).toBe(true);
    expect(found.getAllByRole("listitem").map((li) => li.querySelector(".call")?.textContent)).toEqual([
      "Better",
      "Worse",
      "Worse",
    ]);
    unmount();

    serve(sessions.slice(0, 8));
    page();
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("region", { name: "Your patterns" })).toBeNull();
  });

  test("opens on the game it is given", async () => {
    serve([game(), game({ ended_at: 1_600_000_000_000, champion: "MonkeyKing", opponent: null, won: false })]);
    page({ selected: 1_600_000_000_000 });
    const review = await screen.findByRole("region", { name: "Game review" });
    expect(review.querySelector("h3")?.textContent).toBe("Wukong Loss · 30:34");
    const list = screen.getByRole("list", { name: "Recent games" });
    expect(within(list).getByRole("button", { pressed: true }).textContent).toContain("Wukong");
  });
  test("marks games with their badges and tallies them with their runs", async () => {
    const badge = (id: string, title: string) => ({ id, title, description: `${title} happened` });
    const [penta, dance, thief] = [badge("penta", "Penta"), badge("dance", "Dance Partner"), badge("thief", "Thief")];
    timelines = {
      available: true,
      missing: 0,
      games: [own(1, { badges: [penta] }), own(2, { badges: [penta, dance, thief] }), own(3, { badges: [penta] })],
    };
    serve([game({ ended_at: 3 }), game({ ended_at: 2, champion: "MonkeyKing" }), game({ ended_at: 1 })]);
    page();

    const list = await screen.findByRole("list", { name: "Recent games" });
    await waitFor(() => expect(within(list).getAllByText("Penta")).toHaveLength(3));
    expect(within(list).getByText("+1")).toBeTruthy();
    const yours = screen.getByRole("region", { name: "Your badges" });
    expect(
      within(yours)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Penta×3Penta happened3 in a row", "Dance Partner×1Dance Partner happened", "Thief×1Thief happened"]);
    const here = within(screen.getByRole("region", { name: "Game review" })).getByRole("list", {
      name: "Badges in this game",
    });
    expect(here.textContent).toBe("PentaPenta happened");

    fireEvent.click(within(list).getAllByRole("button")[1] as HTMLElement);
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Badges in this game" }).textContent).toContain("Thief happened"),
    );
    timelines = { available: false, games: [], missing: 0 };
  });

  test("names how rare each badge is, and the ones still to earn by tier", async () => {
    const badge = (id: string, title: string) => ({ id, title, description: `${title} happened` });
    const [penta, dance, thief, baron] = [
      badge("penta", "Penta"),
      badge("dance", "Dance Partner"),
      badge("thief", "Thief"),
      badge("solo-baron", "Solo Baron"),
    ];
    timelines = { available: true, missing: 0, games: [own(1, { badges: [dance] }), own(2, { badges: [penta] })] };
    rarity = [
      { badge: penta, games: 8, of: 12_000 },
      { badge: dance, games: 60, of: 12_000 },
      { badge: thief, games: 400, of: 12_000 },
      { badge: baron, games: 2, of: 12_000 },
    ];
    serve([game({ ended_at: 2 }), game({ ended_at: 1 })]);
    page();

    const yours = await screen.findByRole("region", { name: "Your badges" });
    await waitFor(() => expect(within(yours).getAllByText(/games$/).length).toBeGreaterThan(0));
    const shelf = within(yours).getAllByRole("list")[0] as HTMLElement;
    expect(
      within(shelf)
        .getAllByRole("listitem")
        .map((li) => li.querySelector(".rarity")?.textContent),
    ).toEqual(["epic1 in 200 games", "legendary1 in 1,500 games"]);
    const here = screen.getByRole("list", { name: "Badges in this game" });
    expect(here.querySelector(".rarity")?.textContent).toBe("legendary1 in 1,500 games");

    const toEarn = within(yours).getByRole("list", { name: "Badges still to earn" });
    expect([...toEarn.children].map((tier) => tier.textContent)).toEqual([
      "rareThief 1 in 30 games",
      "legendarySolo Baron 1 in 6,000 games",
    ]);
    expect(toEarn.querySelector(".to-earn-badge")?.getAttribute("title")).toBe("Thief happened");
    timelines = { available: false, games: [], missing: 0 };
    rarity = [];
  });

  test("shows no rarity when the stats server does not answer", async () => {
    const penta = { id: "penta", title: "Penta", description: "A pentakill" };
    timelines = { available: true, missing: 0, games: [own(1, { badges: [penta] })] };
    rarity = new Error("no server");
    serve([game({ ended_at: 1 })]);
    page();
    const yours = await screen.findByRole("region", { name: "Your badges" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(yours.querySelector(".rarity")).toBeNull();
    expect(within(yours).queryByRole("list", { name: "Badges still to earn" })).toBeNull();
    timelines = { available: false, games: [], missing: 0 };
    rarity = [];
  });

  test("shows a best run that has ended", async () => {
    const penta = { id: "penta", title: "Penta", description: "" };
    timelines = {
      available: true,
      missing: 0,
      games: [own(1, { badges: [penta] }), own(2, { badges: [penta] }), own(3, { badges: null })],
    };
    serve([game({ ended_at: 3 })]);
    page();
    const yours = await screen.findByRole("region", { name: "Your badges" });
    expect(yours.querySelector("li")?.textContent).toBe("Penta×2Best run 2");
    expect(screen.queryByRole("list", { name: "Badges in this game" })).toBeNull();
    timelines = { available: false, games: [], missing: 0 };
  });
});

describe("BadgeRuns", () => {
  const badge = (id: string) => ({ id, title: id, description: `${id} happened` });
  /** Six games, oldest first: each badge is earned in its run's length of last games; "Ended" only in the first two. */
  const runs: Record<string, number> = { Five: 5, Four: 4, Three: 3, Two: 2, One: 1 };
  const sixGames = () =>
    Array.from({ length: 6 }, (_, i) =>
      own(i + 1, {
        badges: [
          ...Object.entries(runs)
            .filter(([, length]) => i >= 6 - length)
            .map(([id]) => badge(id)),
          ...(i < 2 ? [badge("Ended")] : []),
        ],
      }),
    );

  test("shows the three longest runs up to the latest game", async () => {
    mockIPC((cmd) => {
      if (cmd === "timelines") return { available: true, missing: 0, games: sixGames() };
      throw new Error(`unexpected ${cmd}`);
    });
    render(() => <BadgeRuns />);
    const section = await screen.findByRole("region", { name: "Badge runs" });
    expect([...section.querySelectorAll(".third")].map((t) => t.textContent)).toEqual([
      "Five5 in a row",
      "Four4 in a row",
      "Three3 in a row",
    ]);
    expect(section.querySelector(".third")?.getAttribute("title")).toBe("Five happened");
  });

  test("stays away without a run, or without the Rift server", async () => {
    mockIPC((cmd) => {
      if (cmd === "timelines") return { available: true, missing: 0, games: [own(1, { badges: [badge("One")] })] };
      throw new Error(`unexpected ${cmd}`);
    });
    const { container } = render(() => <BadgeRuns />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe("");
    cleanup();

    mockIPC(() => {
      throw "no server";
    });
    const failed = render(() => <BadgeRuns />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(failed.container.textContent).toBe("");
  });
});

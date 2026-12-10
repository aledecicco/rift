import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type Rarity, rarities } from "./badges";
import { GameReview } from "./GameReview";
import { catalog } from "./testing/fixtures";
import { death, game } from "./testing/games";
import type { Badge, GameRecord, ReplayOpened } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

let submitted: unknown = null;

function serve(opened: ReplayOpened = "watching", clips: ReplayOpened | Error = "watching") {
  const calls = { goals: [] as unknown[], watched: [] as unknown[], notes: [] as unknown[] };
  mockIPC(
    (cmd, args) => {
      if (cmd === "set_note") return void calls.notes.push(args);
      if (cmd === "benchmark") return null;
      if (cmd === "set_goal") {
        calls.goals.push((args as { goal: unknown }).goal);
        return { goal: null, results: [], streak: 0 };
      }
      if (cmd === "submit_game") return submitted;
      if (cmd === "make_clips") {
        if (clips instanceof Error) throw clips.message;
        return clips;
      }
      if (cmd === "watch_moment") {
        calls.watched.push(args);
        return opened;
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return calls;
}

const name = (slug: string) => catalog.champions.find((c) => c.slug === slug)?.name ?? slug;

const review = (
  g: GameRecord,
  props: { online?: boolean; badges?: Badge[]; rarity?: Map<string, Rarity>; onChange?: () => void } = {},
) => render(() => <GameReview game={g} name={name} onChange={props.onChange ?? (() => {})} {...props} />);

describe("GameReview", () => {
  test("explains each death and opens the replay just before it", async () => {
    const { watched } = serve();
    review(game({ deaths: [death({ at: 405, enemies: 3 }), death({ at: 900, enemies: 2, unspent_gold: 2100 })] }));

    const shown = await screen.findByRole("region", { name: "Game review" });
    expect(shown.querySelector("h3")?.textContent).toBe("Ahri vs Wukong Win · 30:34");
    expect(shown.textContent).toContain("2 deaths came against two or more enemies");
    const deaths = within(shown)
      .getAllByRole("listitem")
      .filter((li) => li.parentElement?.className === "deaths");
    expect(deaths.map((d) => d.querySelector(".time")?.textContent)).toEqual(["6:45", "15:00"]);
    expect(deaths[1]?.textContent).toContain("2,100 gold unspent");

    fireEvent.click(within(shown).getByRole("button", { name: "Watch from 6:30" }));
    expect(await screen.findByText(/Opening the replay/)).toBeTruthy();
    expect(watched).toEqual([{ gameId: 42, at: 405 }]);
  });

  test("says when the replay cannot open", async () => {
    serve("unavailable");
    review(game({ deaths: [death()] }));
    fireEvent.click(await screen.findByRole("button", { name: /Watch from/ }));
    expect(await screen.findByText("This replay is no longer available.")).toBeTruthy();
  });

  test("keeps a note for the next time against the same opponent", async () => {
    const { notes } = serve();
    const onChange = vi.fn();
    review(game(), { onChange });
    const box = await screen.findByLabelText("A line for next time against Wukong");
    fireEvent.input(box, { target: { value: "Dodge his E, then trade" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(await screen.findByText("Saved. It comes back in champion select.")).toBeTruthy();
    expect(notes).toEqual([{ endedAt: 1_700_000_000_000, note: "Dodge his E, then trade" }]);
    expect(onChange).toHaveBeenCalledOnce();
  });

  test("offers the game's one thing as the next focus goal", async () => {
    const { goals } = serve();
    review(game({ deaths: [death({ at: 190 }), death({ at: 560 })] }), { online: true });
    const card = await screen.findByRole("region", { name: "The one thing" });
    expect(card.textContent).toContain("You died 2 times before 10:00, at 3:10, 9:20.");
    fireEvent.click(
      within(card).getByRole("button", { name: "Make “At most 1 death before 10 minutes” my focus goal" }),
    );
    expect(await within(card).findByText("Set. The overlay tracks it next game.")).toBeTruthy();
    expect(goals).toEqual([{ kind: "deaths_before_ten", max: 1 }]);
  });

  test("calls a game without deaths clean, and without a game id offers no replay", async () => {
    serve();
    review(game({ game_id: null, opponent: null, won: null }));
    const shown = await screen.findByRole("region", { name: "Game review" });
    expect(shown.textContent).toMatch(/^Ahri\s+· 30:34No deaths\. A clean game\.$/);
    cleanup();

    review(game({ game_id: null, deaths: [death()] }));
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: /Watch from/ })).toBeNull();
  });

  test("shows a jungler's clear, camp by camp, to the tenth", async () => {
    serve();
    review(game({ champion: "MonkeyKing", role: "JUNGLE", clear: [103.3, 124.9, 141.1, 170, 181.6, 192.4, 230] }));
    const shown = await screen.findByRole("region", { name: "Game review" });
    const camps = within(shown).getByRole("list", { name: "Clear" });
    expect(
      within(camps)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["11:43.3", "22:04.9", "32:21.1", "42:50.0", "53:01.6", "63:12.4", "73:50.0"]);
    expect(shown.querySelector(".clear-splits .third")?.textContent).toBe("Full clear3:12.4");
  });

  test("leads with the badges earned in the game, with how rare each is", async () => {
    serve();
    const penta = { id: "penta", title: "Penta", description: "A pentakill" };
    review(game(), { badges: [penta] });
    const here = await screen.findByRole("list", { name: "Badges in this game" });
    expect(here.textContent).toBe("PentaA pentakill");
    cleanup();

    review(game(), { badges: [penta], rarity: rarities([{ badge: penta, games: 8, of: 12_000 }]) });
    const rare = await screen.findByRole("list", { name: "Badges in this game" });
    expect(rare.querySelector(".rarity")?.textContent).toBe("legendary1 in 1,500 games");
  });

  test("films the game's highlights and follows the clips as they are made", async () => {
    serve();
    review(game());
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
    serve("watching", "downloading");
    review(game());
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText(/The client is downloading the replay/)).toBeTruthy();
    cleanup();

    serve("watching", new Error("no kills in this game to make clips of"));
    review(game());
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
      serve();
      review(game({ champion: "MonkeyKing" }), { online: true });
      fireEvent.click(await screen.findByRole("button", { name: "Put this game on the boards" }));
      await waitFor(() =>
        expect(document.querySelector(".game-boards [role=status]")?.textContent?.trim()).toMatch(text),
      );
      cleanup();
    }
    serve();
    review(game({ player: null }), { online: true });
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: "Put this game on the boards" })).toBeNull();
  });

  test("owns up when a game cannot be sent", async () => {
    mockIPC(
      (cmd) => {
        if (cmd === "benchmark") return null;
        throw "network down";
      },
      { shouldMockEvents: true },
    );
    review(game({ champion: "MonkeyKing" }), { online: true });
    fireEvent.click(await screen.findByRole("button", { name: "Put this game on the boards" }));
    expect(await screen.findByText(/Could not send the game\. network down/)).toBeTruthy();
  });

  test("offline, keeps the boards button off and reads the game without usual numbers", async () => {
    const asked: string[] = [];
    mockIPC(
      (cmd) => {
        asked.push(cmd);
        throw new Error(`unexpected ${cmd}`);
      },
      { shouldMockEvents: true },
    );
    review(game({ cs: Array.from({ length: 30 }, (_, i) => (i + 1) * 3) }));
    const button = await screen.findByRole("button", { name: "Put this game on the boards" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toEqual([]);
  });
});

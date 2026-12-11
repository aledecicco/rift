import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import type { Channel } from "@tauri-apps/api/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Rarity, rarities } from "./badges";
import { openConstruction } from "./construction";
import { GameHighlights, GameReview } from "./GameReview";
import { catalog } from "./testing/fixtures";
import { death, game } from "./testing/games";
import type { Badge, GameRecord, ReplayOpened, ReplayStep } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

let submitted: unknown = null;

/** One click on a replay as the app runs it: the steps it sends, then how it ends, once `until` settles. */
type Run = { steps?: ReplayStep[]; until?: Promise<void>; ends?: ReplayOpened | Error };

async function run(r: Run, args: unknown) {
  for (const step of r.steps ?? []) (args as { onStep: Channel<ReplayStep> }).onStep.onmessage(step);
  await r.until;
  if (r.ends instanceof Error) throw r.ends.message;
  return r.ends ?? "watching";
}

function gate() {
  let open = () => {};
  const until = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { until, open };
}

function serve(watch: Run = {}, clips: Run = {}) {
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
      if (cmd === "make_clips") return run(clips, args);
      if (cmd === "watch_moment") {
        const { gameId, at } = args as { gameId: number; at: number };
        calls.watched.push({ gameId, at });
        return run(watch, args);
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

// The boards and the clips are under construction: these tests open them to check what is behind.
beforeEach(() => openConstruction());
afterEach(() => openConstruction(false));

describe("GameReview", () => {
  test("under construction, says so in place of the clips and leaves the boards out", async () => {
    openConstruction(false);
    render(() => <GameReview game={game({ game_id: 7 })} name={(slug) => slug} onChange={() => {}} online />);
    expect(await screen.findByText("Highlight clips")).toBeTruthy();
    expect(screen.getByText("Under construction")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make highlight clips" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Put this game on the boards" })).toBeNull();
  });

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
    expect(await screen.findByText("Playing from 6:30")).toBeTruthy();
    expect(watched).toEqual([{ gameId: 42, at: 405 }]);
  });

  test("downloads the replay and plays from the moment in one click, saying each step", async () => {
    const download = gate();
    serve({ steps: [{ step: "downloading" }], until: download.until });
    review(game({ deaths: [death({ at: 405 }), death({ at: 900 })] }));
    const watch = await screen.findByRole("button", { name: "Watch from 6:30" });
    fireEvent.click(watch);

    expect(await screen.findByText("Downloading replay…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Watch from 14:45" }) as HTMLButtonElement).disabled).toBe(true);
    download.open();
    expect(await screen.findByText("Playing from 6:30")).toBeTruthy();
    expect((watch as HTMLButtonElement).disabled).toBe(false);
  });

  test("says plainly when the replay cannot open or jump", async () => {
    serve({ ends: "unavailable" });
    review(game({ deaths: [death()] }));
    fireEvent.click(await screen.findByRole("button", { name: /Watch from/ }));
    expect(await screen.findByText("Replay not available for this game")).toBeTruthy();
    cleanup();

    serve({ steps: [{ step: "opening" }], ends: new Error("the replay's API did not answer") });
    review(game({ deaths: [death()] }));
    fireEvent.click(await screen.findByRole("button", { name: /Watch from/ }));
    expect(await screen.findByText("Could not jump: the replay's API did not answer")).toBeTruthy();
  });

  test("keeps a note for the next time against the same opponent", async () => {
    const { notes } = serve();
    const onChange = vi.fn();
    review(game(), { onChange });
    const box = await screen.findByLabelText("A line for next time against Wukong");
    fireEvent.input(box, { target: { value: "Dodge his E, then trade" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(await screen.findByText("Saved. It shows in champion select against Wukong.")).toBeTruthy();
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
    expect(await within(card).findByText("Goal set. The overlay tracks it next game.")).toBeTruthy();
    expect(goals).toEqual([{ kind: "deaths_before_ten", max: 1 }]);
  });

  test("calls a game without deaths clean, and without a game id offers no replay", async () => {
    serve();
    review(game({ game_id: null, opponent: null, won: null }));
    const shown = await screen.findByRole("region", { name: "Game review" });
    expect(shown.textContent).toMatch(/^Ahri\s+· 30:34No deaths\.$/);
    cleanup();

    review(game({ game_id: null, deaths: [death()] }));
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByRole("button", { name: /Watch from/ })).toBeNull();
  });

  test("shows a jungler's clear, camp by camp, to the tenth", async () => {
    serve();
    review(game({ champion: "MonkeyKing", role: "JUNGLE", first_clear: [103.3, 124.9, 141.1, 170, 181.6, 192.4] }));
    const shown = await screen.findByRole("region", { name: "Game review" });
    const camps = within(shown).getByRole("list", { name: "First clear" });
    expect(
      within(camps)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["11:43.3", "22:04.9", "32:21.1", "42:50.0", "53:01.6", "63:12.4"]);
    expect(shown.querySelector(".clear-splits .third")?.textContent).toBe("Full clear3:12.4");
  });

  test("leaves the badges to the game's highlights", async () => {
    serve();
    review(game({ badges: [penta] }));
    await screen.findByRole("region", { name: "Game review" });
    expect(screen.queryByText("Penta")).toBeNull();
  });

  test("films the game's highlights from one click and lists each clip", async () => {
    const filmed = gate();
    const [first, second] = ["C:/Videos/Rift/42-1.webm", "C:/Videos/Rift/42-2.webm"];
    serve(
      {},
      {
        steps: [
          { step: "downloading" },
          { step: "opening" },
          { step: "filming", made: [], total: 2 },
          { step: "filming", made: [first], total: 2 },
        ],
        until: filmed.until,
      },
    );
    review(game());
    const clips = within(await screen.findByRole("region", { name: "Game review" }));
    const make = clips.getByRole("button", { name: "Make highlight clips" }) as HTMLButtonElement;
    fireEvent.click(make);

    expect(await clips.findByText("1 of 2 clips made…")).toBeTruthy();
    expect(clips.getByText(first)).toBeTruthy();
    expect(make.disabled).toBe(true);
    filmed.open();
    expect(await clips.findByText("1 of 2 clips made, in your Videos folder under Rift.")).toBeTruthy();
    expect(make.disabled).toBe(false);
    expect(clips.queryByText(second)).toBeNull();
  });

  test("says why clips stopped or could not start", async () => {
    const step = (made: string[]): ReplayStep => ({ step: "filming", made, total: 2 });
    serve({}, { steps: [step([]), step(["a"])], ends: new Error("the game took too long to record the clip") });
    review(game());
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(
      await screen.findByText("1 of 2 clips made. Stopped: the game took too long to record the clip"),
    ).toBeTruthy();
    cleanup();

    serve({}, { ends: new Error("no kills in this game to make clips of") });
    review(game());
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText("Could not make clips: no kills in this game to make clips of")).toBeTruthy();
    cleanup();

    serve({}, { steps: [{ step: "downloading" }], ends: "unavailable" });
    review(game());
    fireEvent.click(await screen.findByRole("button", { name: "Make highlight clips" }));
    expect(await screen.findByText("Replay not available for this game")).toBeTruthy();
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
    expect(await screen.findByText(/Could not send the game: network down/)).toBeTruthy();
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

const penta = { id: "penta", title: "Penta", description: "A pentakill" };
const highlights = (g: GameRecord, props: { badges?: Badge[]; rarity?: Map<string, Rarity>; streak?: number } = {}) =>
  render(() => <GameHighlights game={g} badges={props.badges ?? []} rarity={props.rarity} streak={props.streak} />);

describe("GameHighlights", () => {
  test("shows the badges earned in the game, with how rare each is", () => {
    highlights(game(), { badges: [penta] });
    expect(screen.getByRole("list", { name: "Goal and badges" }).textContent).toBe("PentaA pentakill");
    cleanup();

    highlights(game(), { badges: [penta], rarity: rarities([{ badge: penta, games: 8, of: 12_000 }]) });
    const rare = screen.getByRole("list", { name: "Goal and badges" });
    expect(rare.querySelector(".rarity")?.textContent).toBe("legendary1 in 1,500 games");
  });

  test("leads with how the focus goal went: the number, met or missed, the goal and the run it extends", () => {
    const met = { goal: { kind: "cs_at_ten", target: 70 }, value: 74, met: true } as const;
    highlights(game({ goal: met }), { badges: [penta], streak: 4 });
    const [goal, plate] = within(screen.getByRole("list", { name: "Goal and badges" })).getAllByRole("listitem");
    expect(goal?.getAttribute("aria-label")).toBe("Focus goal");
    expect(goal?.textContent).toBe("Focus goal74Met70 CS by 10 minutes4 in a row");
    expect(goal?.querySelector(".call")?.className).toBe("call better");
    expect(plate?.textContent).toBe("PentaA pentakill");
    cleanup();

    const missed = { goal: { kind: "cs_per_minute", target: 7 }, value: 6.44, met: false } as const;
    highlights(game({ goal: missed }), { streak: 0 });
    const tile = screen.getByRole("listitem", { name: "Focus goal" });
    expect(tile.textContent).toBe("Focus goal6.4Missed7 CS per minute");
    expect(tile.className).toContain("worse");
    cleanup();

    highlights(game({ goal: { ...met, value: 75 } }), { streak: 1 });
    expect(screen.getByRole("listitem", { name: "Focus goal" }).textContent, "a run of one is no run").not.toContain(
      "in a row",
    );
  });

  test("shows nothing for a game that earned neither, or holds no badges at all", () => {
    highlights(game({ badges: [] }));
    expect(screen.queryByRole("list")).toBeNull();
    cleanup();
    highlights(game({ badges: null }));
    expect(screen.queryByRole("list")).toBeNull();
  });
});

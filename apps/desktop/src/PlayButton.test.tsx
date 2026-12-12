import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { PlayButton } from "./PlayButton";
import { game } from "./testing/games";
import type { GameRecord, QueuePhase } from "./types";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  clearMocks();
});

const HALF_HOUR = 30 * 60_000;
const evening = (day: number, results: boolean[]) =>
  results.map((won, i) =>
    game({ ended_at: new Date(2026, 0, day, 18).getTime() + (i + 1) * HALF_HOUR, seconds: 1800, won }),
  );

function serve(start: QueuePhase | null) {
  let phase = start;
  const calls: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "queue_phase") return phase;
    if (cmd === "play") {
      calls.push(args);
      phase = "searching";
      return phase;
    }
    if (cmd === "accept_match") {
      calls.push("accept");
      phase = "accepted";
      return null;
    }
    if (cmd === "decline_match") {
      calls.push("decline");
      phase = "searching";
      return null;
    }
    if (cmd === "stop_queue") {
      calls.push("stop");
      phase = "lobby";
      return null;
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return calls;
}

const button = () => screen.findByRole("button", { name: /^(Play|Stop|In game|Accept|Accepted)$/ });
const label = async () => (await button()).textContent?.trim();

describe("PlayButton", () => {
  test("queues with the chosen roles, then stops", async () => {
    const calls = serve("idle");
    render(() => <PlayButton games={[]} now={() => new Date(2026, 0, 5, 18).getTime()} pollMs={60_000} />);
    expect(await screen.findByText("Fresh")).toBeTruthy();
    expect(screen.getByText("Game 1 this session")).toBeTruthy();
    await waitFor(async () => expect((await button()).className).toBe("play-button idle fresh"));

    const first = within(screen.getByRole("group", { name: "First role" }));
    expect(first.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(first.getByRole("button", { name: "Jungle" }));
    await waitFor(() =>
      expect(first.getByRole("button", { name: "Jungle" }).getAttribute("aria-pressed")).toBe("true"),
    );
    expect(first.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Stop"));
    expect((await button()).className, "the form shows only while ready to queue").toBe("play-button searching");
    expect(calls).toEqual([{ roles: ["JUNGLE", "TOP"] }]);
    expect(localStorage.getItem("crit.roles")).toBe('["JUNGLE","TOP"]');

    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Play"));
    expect(calls).toEqual([{ roles: ["JUNGLE", "TOP"] }, "stop"]);
  });

  test("starts on the player's main and second role until they pick their own", async () => {
    const played = (role: GameRecord["role"], n: number) => Array.from({ length: n }, () => game({ role }));
    serve("idle");
    const games = [...played("BOTTOM", 2), ...played("JUNGLE", 3), ...played(null, 4), ...played("MIDDLE", 1)];
    render(() => <PlayButton games={games} pollMs={60_000} />);
    const pressed = (slot: string) =>
      within(screen.getByRole("group", { name: slot }))
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-pressed") === "true")
        .map((b) => b.getAttribute("aria-label"));
    await screen.findByRole("group", { name: "First role" });
    expect([pressed("First role"), pressed("Second role")]).toEqual([["Jungle"], ["Bot"]]);

    fireEvent.click(
      within(screen.getByRole("group", { name: "Second role" })).getByRole("button", { name: "Support" }),
    );
    await waitFor(() => expect(pressed("Second role")).toEqual(["Support"]));
    cleanup();

    // A choice made once holds over the games; one role played tops up with Mid.
    render(() => <PlayButton games={played("TOP", 5)} pollMs={60_000} />);
    expect(pressed("Second role")).toEqual(["Support"]);
    cleanup();
    localStorage.clear();
    render(() => <PlayButton games={played("TOP", 5)} pollMs={60_000} />);
    expect([pressed("First role"), pressed("Second role")]).toEqual([["Top"], ["Mid"]]);
  });

  test("trades the two roles when the second is picked first", async () => {
    serve("idle");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    const second = within(await screen.findByRole("group", { name: "Second role" }));
    fireEvent.click(second.getByRole("button", { name: "Mid" }));
    expect(localStorage.getItem("crit.roles")).toBe('["TOP","MIDDLE"]');
    const first = within(screen.getByRole("group", { name: "First role" }));
    await waitFor(() => expect(first.getByRole("button", { name: "Top" }).getAttribute("aria-pressed")).toBe("true"));
    expect(second.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("true");
  });

  test("reads steady once the session has a game, with the game count as its own label", async () => {
    const won = evening(3, [true]);
    serve("idle");
    render(() => <PlayButton games={won} now={() => (won[0]?.ended_at ?? 0) + 60_000} pollMs={60_000} />);
    const form = await screen.findByText("Steady");
    expect(form.closest(".third")?.textContent).toBe("FormSteady");
    expect(screen.getByText("Game 2 this session").closest(".third"), "never the form's value").toBeNull();
    expect(document.querySelector(".session")?.className).toBe("session steady");
  });

  test("turns tilted, with the reason from the player's own record, on a streak that costs them", async () => {
    const games = [
      ...Array.from({ length: 10 }, (_, d) => evening(d + 1, [true, false, false, false])).flat(),
      ...evening(20, [true, false, false]),
    ];
    serve("idle");
    render(() => (
      <PlayButton games={[...games].reverse()} now={() => (games.at(-1)?.ended_at ?? 0) + 60_000} pollMs={60_000} />
    ));
    expect((await screen.findByText("Tilted")).className, "a form word, not a game count").toBe("form");
    expect(screen.getByText("Game 4 this session").className).toBe("session-game");
    expect(screen.getByText("You win less after a loss: 0% against 50%.")).toBeTruthy();
    expect(document.querySelector(".session")?.className).toBe("session tilted");
    await waitFor(async () => expect((await button()).className).toBe("play-button idle tilted"));
    expect(((await button()) as HTMLButtonElement).disabled, "a warning, never a block").toBe(false);
  });

  test("waits for the client, and is idle during a game", async () => {
    serve(null);
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    expect(await screen.findByText("Open the League client to queue.")).toBeTruthy();
    expect(((await button()) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    serve("playing");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    await waitFor(async () => expect(await label()).toBe("In game"));
  });

  test("accepts a match found from Crit, or declines it", async () => {
    const calls = serve("ready_check");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    await waitFor(async () => expect(await label()).toBe("Accept"));
    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Accepted"));
    expect(calls).toEqual(["accept"]);
    cleanup();

    const declined = serve("ready_check");
    render(() => <PlayButton games={[]} pollMs={60_000} />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(async () => expect(await label()).toBe("Stop"));
    expect(declined).toEqual(["decline"]);
  });
});

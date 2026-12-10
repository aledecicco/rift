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

function serve(games: GameRecord[], start: QueuePhase | null) {
  let phase = start;
  const calls: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "games") return [...games].reverse();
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
    const calls = serve([], "idle");
    render(() => <PlayButton now={() => new Date(2026, 0, 5, 18).getTime()} pollMs={60_000} />);
    expect(await screen.findByText("Fresh")).toBeTruthy();

    const first = within(screen.getByRole("group", { name: "First role" }));
    expect(first.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(first.getByRole("button", { name: "Jungle" }));
    await waitFor(() =>
      expect(first.getByRole("button", { name: "Jungle" }).getAttribute("aria-pressed")).toBe("true"),
    );
    expect(first.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Stop"));
    expect(calls).toEqual([{ roles: ["JUNGLE", "TOP"] }]);
    expect(localStorage.getItem("rift.roles")).toBe('["JUNGLE","TOP"]');

    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Play"));
    expect(calls).toEqual([{ roles: ["JUNGLE", "TOP"] }, "stop"]);
  });

  test("trades the two roles when the second is picked first", async () => {
    serve([], "idle");
    render(() => <PlayButton pollMs={60_000} />);
    const second = within(await screen.findByRole("group", { name: "Second role" }));
    fireEvent.click(second.getByRole("button", { name: "Mid" }));
    expect(localStorage.getItem("rift.roles")).toBe('["TOP","MIDDLE"]');
    const first = within(screen.getByRole("group", { name: "First role" }));
    await waitFor(() => expect(first.getByRole("button", { name: "Top" }).getAttribute("aria-pressed")).toBe("true"));
    expect(second.getByRole("button", { name: "Mid" }).getAttribute("aria-pressed")).toBe("true");
  });

  test("turns tired, with the player's own record, in a situation where they do worse", async () => {
    const games = [
      ...Array.from({ length: 10 }, (_, d) => evening(d + 1, [true, false, false, false])).flat(),
      ...evening(20, [true, false, false]),
    ];
    serve(games, "idle");
    render(() => <PlayButton now={() => (games.at(-1)?.ended_at ?? 0) + 60_000} pollMs={60_000} />);
    expect(await screen.findByText("Game 4 · hard spot")).toBeTruthy();
    expect(screen.getByText(/After 2 or more losses in a row you win 0.0%/)).toBeTruthy();
    expect(document.querySelector(".session")?.className).toBe("session tired");
  });

  test("waits for the client, and is idle during a game", async () => {
    serve([], null);
    render(() => <PlayButton pollMs={60_000} />);
    expect(await screen.findByText("Open the League client to queue.")).toBeTruthy();
    expect(((await button()) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    serve([], "playing");
    render(() => <PlayButton pollMs={60_000} />);
    await waitFor(async () => expect(await label()).toBe("In game"));
  });

  test("accepts a match found from Rift, or declines it", async () => {
    const calls = serve([], "ready_check");
    render(() => <PlayButton pollMs={60_000} />);
    await waitFor(async () => expect(await label()).toBe("Accept"));
    fireEvent.click(await button());
    await waitFor(async () => expect(await label()).toBe("Accepted"));
    expect(calls).toEqual(["accept"]);
    cleanup();

    const declined = serve([], "ready_check");
    render(() => <PlayButton pollMs={60_000} />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(async () => expect(await label()).toBe("Stop"));
    expect(declined).toEqual(["decline"]);
  });
});

import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { InsightsPage } from "./InsightsPage";
import { catalog } from "./testing/fixtures";
import { events, minute, own } from "./testing/timelines";
import type { OwnGame, Timelines } from "./types";

beforeEach(() => localStorage.clear());
afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

/** 40 games: wins farm 80 at 10 and never die early; losses farm 60 and die at 3:00. One loss was thrown. */
function history(): OwnGame[] {
  return Array.from({ length: 40 }, (_, i) => {
    const win = i % 2 === 0;
    const me = Array.from({ length: 30 }, (_, m) => minute(m === 9 ? (win ? 80 : 60) : (m + 1) * 7));
    const thrown = i === 1 ? { gold_lead: [0, 800, 1800, 2400, 900, -500, -1200, -1500] } : {};
    return own(1000 + i, {
      match_id: `EUW1_${100 + i}`,
      win,
      me,
      events: [...events("ward", 2), ...events("assist", 12), ...(win ? [] : events("death", 3))],
      ...thrown,
    });
  });
}

function serve(timelines: Timelines, failing = false) {
  const calls: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "timelines") return timelines;
    if (cmd === "watch_moment") {
      calls.push(args);
      if (failing) throw "the client is closed";
      return "watching";
    }
    if (cmd === "build") {
      if (failing) throw "no build yet";
      return {
        role: "MIDDLE",
        page: { primary_style: 8100, sub_style: 8200, perks: [8112] },
        primary: {
          id: 8100,
          name: "Domination",
          icon: "",
          runes: [{ id: 8112, name: "Electrocute", icon: "", summary: "" }],
        },
        skill_order: ["Q", "E", "W", "Q", "Q", "R", "Q", "E", "Q", "E", "R", "E", "E", "W", "W", "R", "W", "W"],
        core_items: [{ id: 6655, name: "Luden's Companion", gold: 2900 }],
      };
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return calls;
}

const page = () => render(() => <InsightsPage catalog={catalog} onBack={() => {}} now={() => 5000} />);
const region = (name: string) => within(screen.getByRole("region", { name }));

describe("InsightsPage", () => {
  test("reads what wins, the costly habits, the fingerprint and the thrown game", async () => {
    const calls = serve({ available: true, games: history(), missing: 2 });
    page();
    expect(await screen.findByText(/From 40 of your games/)).toBeTruthy();
    expect(screen.getByText(/2 more arrive once Riot publishes them/)).toBeTruthy();

    expect(region("What wins your games").getAllByRole("listitem")[0]?.textContent).toMatch(
      /^With CS at 10 above 70, your usual, you win 100.0% \(likely .*, 20 games\); otherwise 0.0%/,
    );
    expect(region("Habits").getByText("You die in the first five minutes")).toBeTruthy();
    expect(region("Fingerprint").getByRole("img", { name: "Your play style" })).toBeTruthy();
    expect(region("Fingerprint").getAllByRole("listitem")[0]?.textContent).toBe(
      "Farming 70 / 100 · full: 10 CS a minute to 15",
    );

    const thrown = region("Thrown games").getByRole("listitem");
    expect(thrown.textContent).toMatch(
      /^Ahri, \w+ \d+: your team led by 2,400 at 4:00\. From 4:00 to 7:00 the lead fell 3,600 gold/,
    );
    fireEvent.click(within(thrown).getByRole("button", { name: "Watch from 3:45" }));
    expect(await within(thrown).findByText(/Opening the replay/)).toBeTruthy();
    expect(calls).toEqual([{ gameId: 101, at: 240 }]);
  });

  test("runs an experiment from this patch's build, then ends it", async () => {
    serve({ available: true, games: history(), missing: 0 });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Start from this patch's build" }));
    const exp = await waitFor(() => region("Experiments").getByText(/Luden's Companion · max Q > E > W · Electrocute/));
    expect(exp).toBeTruthy();
    expect(region("Experiments").getByText(/Kept the plan in 0 games\. Before: 50.0% over 40\./)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("rift.experiments") ?? "[]")).toHaveLength(1);
    fireEvent.click(region("Experiments").getByRole("button", { name: "End" }));
    await waitFor(() => expect(region("Experiments").queryByText(/Luden's Companion/)).toBeNull());
  });

  test("explains itself without a server, and with too few games", async () => {
    serve({ available: false, games: [], missing: 0 });
    const { unmount } = page();
    expect(await screen.findByText(/which this build does not reach/)).toBeTruthy();
    unmount();

    serve({ available: true, games: [own(1)], missing: 0 });
    page();
    expect(await screen.findByText(/Needs 30 games with a clear difference/)).toBeTruthy();
    expect(screen.getByText("Needs ten games.")).toBeTruthy();
    expect(screen.getByText(/No lost game where your team led/)).toBeTruthy();
  });

  test("follows a running experiment game by game, and owns up to failures", async () => {
    const games = history();
    const late = (i: number, extra: Partial<OwnGame["timeline"]>) =>
      own(2000 + i, { match_id: `EUW1_${900 + i}`, ...extra });
    const lead = [0, 1000, 2000, 2200, 1500, 200, -900, -1200];
    const twoDeaths = [...events("death", 4.5), ...events("death", 5)];
    const objectives = [
      { kind: "monster" as const, at: 5 * 60_000, monster: "DRAGON", ours: false },
      { kind: "building" as const, at: 6 * 60_000, ours: false },
    ];
    games.push(
      late(1, { win: true, events: [{ kind: "bought", at: 400_000, item: 6655 }] }),
      late(2, { win: false, gold_lead: lead, events: [...twoDeaths, ...objectives] }),
      late(3, { win: false, gold_lead: [0, 1600, 1700, 1650, 1600, 1550], match_id: "nonsense" }),
    );
    localStorage.setItem(
      "rift.experiments",
      JSON.stringify([
        {
          id: "e",
          champion: 103,
          role: "MIDDLE",
          started: 1500,
          items: [{ id: 6655, name: "Luden's Companion" }],
          maxOrder: [],
          keystone: null,
        },
      ]),
    );
    serve({ available: true, games, missing: 0 }, true);
    page();

    const exp = await screen.findByText(/Kept the plan in 1 game, winning 100.0%\./);
    expect(exp).toBeTruthy();
    expect(region("Experiments").getAllByText("Loss: never bought Luden's Companion")).toHaveLength(2);

    const thrown = region("Thrown games")
      .getAllByRole("listitem")
      .map((li) => li.textContent ?? "");
    expect(thrown[1]).toMatch(/with 2 deaths of yours and 2 objectives lost\./);
    expect(
      thrown.some((t) => /lead fell 150 gold\. $/.test(t)),
      "no deaths, no replay",
    ).toBe(true);
    fireEvent.click(region("Thrown games").getAllByRole("button", { name: "Watch from 3:45" })[0] as HTMLElement);
    expect(await screen.findByText("Could not open the replay. the client is closed")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Start from this patch's build" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not read this patch's build. no build yet");
  });
});

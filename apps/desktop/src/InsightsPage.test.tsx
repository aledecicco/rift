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
      const { gameId, at } = args as { gameId: number; at: number };
      calls.push({ gameId, at });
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

const page = (online = true) => render(() => <InsightsPage catalog={catalog} now={() => 5000} online={online} />);
const region = (name: string) => within(screen.getByRole("region", { name }));
const tiles = (name: string) =>
  region(name)
    .getAllByRole("listitem")
    .map((li) => li.textContent);
/** An experiment on Ahri mid, started at 1500, that buys Luden's Companion. */
const ludens = (started = 1500) =>
  localStorage.setItem(
    "rift.experiments",
    JSON.stringify([
      {
        id: "e",
        champion: 103,
        role: "MIDDLE",
        started,
        items: [{ id: 6655, name: "Luden's Companion" }],
        maxOrder: [],
        keystone: null,
      },
    ]),
  );

describe("InsightsPage", () => {
  test("calls what wins, the costly habits, the fingerprint and the thrown game", async () => {
    const calls = serve({ available: true, games: history(), missing: 2 });
    page();
    expect((await screen.findByText("Games")).parentElement?.textContent).toBe("Games40");
    expect(screen.getByText("On the way").parentElement?.textContent).toBe("On the way2");

    expect(tiles("What wins your games")[0]).toBe(
      "CS at 10:00 over 70100%Better0% otherwiseWith CS at 10:00 above 70, your usual, you win more.",
    );
    expect(tiles("Habits that cost you")).toEqual([
      "Death before 5:000%Worse100% without itRespect level 2 and 3 spikes, and play the first waves for farm, not kills.In 20 of 40 games",
    ]);
    expect(region("How you play").getByRole("img", { name: "Your play style" })).toBeTruthy();
    expect(tiles("How you play")[0]).toBe("Farming70100 is 10 CS a minute to 15:00");

    const thrown = region("Where the lead slipped").getByRole("listitem");
    expect(thrown.textContent).toMatch(
      /^Ahri[A-Z][a-z]{2} \d+−3,600gold, 4:00 to 7:00Led by 2,400 at 4:00Watch from 3:45$/,
    );
    fireEvent.click(within(thrown).getByRole("button", { name: "Watch from 3:45" }));
    expect(await within(thrown).findByText("Playing from 3:45")).toBeTruthy();
    expect(calls).toEqual([{ gameId: 101, at: 240 }]);
  });

  test("picks a champion and role inline, runs an experiment from this patch's build, then ends it", async () => {
    serve({ available: true, games: history(), missing: 0 });
    page();
    const picker = within(await screen.findByRole("group", { name: "Champion and role" }));
    expect(picker.getAllByRole("button").map((b) => b.textContent)).toEqual(["Ahri · Mid"]);
    expect(picker.getByRole("button", { name: "Ahri · Mid" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(picker.getByRole("button", { name: "Ahri · Mid" }));
    fireEvent.click(screen.getByRole("button", { name: "Start from this patch's build" }));
    expect(await region("Experiments").findByText(/Luden's Companion · max Q > E > W · Electrocute/)).toBeTruthy();
    const thirds = [...(screen.getByRole("region", { name: "Experiments" }).querySelectorAll(".third") ?? [])];
    expect(thirds.map((t) => t.textContent)).toEqual(["Kept the plan0 games", "Before50%"]);
    expect(JSON.parse(localStorage.getItem("rift.experiments") ?? "[]")).toHaveLength(1);
    fireEvent.click(region("Experiments").getByRole("button", { name: "End" }));
    await waitFor(() => expect(region("Experiments").queryByText(/Luden's Companion/)).toBeNull());
  });

  test("calls an experiment once both sides have enough games", async () => {
    const games = history();
    for (let i = 0; i < 10; i++) {
      games.push(own(2000 + i, { win: true, events: [{ kind: "bought", at: 400_000, item: 6655 }] }));
    }
    ludens();
    serve({ available: true, games, missing: 0 });
    page();
    const exp = await screen.findByText("Kept the plan");
    const row = exp.closest(".thirds") as HTMLElement;
    expect(row.textContent).toBe("Kept the plan10 gamesWon100%Before50%Better");
  });

  test("offline, names its blocks switched off and asks for nothing", async () => {
    mockIPC((cmd) => {
      throw new Error(`unexpected ${cmd}`);
    });
    page(false);
    const off = within(screen.getByRole("list", { name: "Insights" }));
    expect(off.getAllByRole("listitem").map((li) => [li.textContent, li.getAttribute("aria-disabled")])).toEqual([
      ["What wins your games", "true"],
      ["Habits that cost you", "true"],
      ["How you play", "true"],
      ["Where the lead slipped", "true"],
      ["Experiments", "true"],
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  test("owns up when the games cannot be read", async () => {
    mockIPC(() => {
      throw "network down";
    });
    page();
    expect(await screen.findByText("Could not read your games: network down")).toBeTruthy();
  });

  test("switches off without timelines, and leaves out blocks with too few games", async () => {
    serve({ available: false, games: [], missing: 0 });
    const { unmount } = page();
    expect(await screen.findByRole("list", { name: "Insights" })).toBeTruthy();
    unmount();

    serve({ available: true, games: [own(1)], missing: 0 });
    page();
    expect((await screen.findByText("Games")).parentElement?.textContent).toBe("Games1");
    for (const name of ["What wins your games", "Habits that cost you", "How you play", "Where the lead slipped"]) {
      expect(screen.queryByRole("region", { name })).toBeNull();
    }
    expect(screen.getByRole("region", { name: "Experiments" })).toBeTruthy();
    expect(screen.queryByText(/Needs|games needed|likely|chance/)).toBeNull();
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
      late(4, {
        win: false,
        gold_lead: lead,
        events: [...events("death", 4.5), objectives[0] as OwnGame["timeline"]["events"][number]],
      }),
    );
    ludens();
    serve({ available: true, games, missing: 0 }, true);
    page();

    const kept = await screen.findByText("Kept the plan");
    expect(kept.closest(".thirds")?.textContent).toBe("Kept the plan1 gameWon100%Before50%");
    expect(region("Experiments").getAllByText("Loss: never bought Luden's Companion")).toHaveLength(3);

    const thrown = region("Where the lead slipped")
      .getAllByRole("listitem")
      .map((li) => li.querySelector(".throw-facts")?.textContent ?? "");
    expect(thrown).toContain("Led by 2,200 at 4:002 deaths2 objectives lost");
    expect(thrown).toContain("Led by 2,200 at 4:001 death1 objective lost");
    expect(thrown).toContain("Led by 1,700 at 3:00");
    fireEvent.click(
      region("Where the lead slipped").getAllByRole("button", { name: "Watch from 3:45" })[0] as HTMLElement,
    );
    expect(await screen.findByText("Could not jump: the client is closed")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Start from this patch's build" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not read this patch's build: no build yet");
  });
});

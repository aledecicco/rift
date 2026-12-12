import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import type { DuelHome } from "./types";
import { YourDuels } from "./YourDuels";

afterEach(cleanup);

const FENNEC = { puuid: "me", name: "Fennec" };

const home = (over: Partial<DuelHome> = {}): DuelHome => ({
  incoming: [],
  outgoing: [],
  active: null,
  last: null,
  queued: false,
  season: {
    id: "2026-12",
    starts_at: 1_796_083_200,
    ends_at: 1_798_502_400,
    state: "running",
    players: 40,
    needed: 20,
    joined: true,
  },
  standing: { player: FENNEC, points: 22, record: { wins: 9, losses: 5 }, rank: 4 },
  placements: [
    { season: "2026-11", rank: 3, players: 40, points: 12 },
    { season: "2026-10", rank: 1, players: 20, points: 1 },
  ],
  record: { wins: 14, losses: 8 },
  versus: [],
  ...over,
});

/** The thirds a part of the section shows, label and value run together. */
const thirds = (part: HTMLElement) => [...part.querySelectorAll(".third")].map((t) => t.textContent);

test("shows this month's points, place and record, then where past seasons ended", () => {
  render(() => <YourDuels home={home()} />);
  const duels = screen.getByRole("region", { name: "Your duels" });

  expect(
    within(duels)
      .getAllByRole("heading")
      .map((h) => h.textContent),
  ).toEqual(["Your duels", "Past seasons"]);
  expect(thirds(duels.querySelector(".thirds") as HTMLElement)).toEqual([
    "December points22",
    "Place#4",
    "Won–lost9–5",
  ]);
  expect(
    within(screen.getByRole("list", { name: "Past seasons" }))
      .getAllByRole("listitem")
      .map((li) => li.textContent),
  ).toEqual(["November 2026#3 of 40 · 12 points", "October 2026#1 of 20 · 1 point"]);
});

test("leaves out the place before a first duel of the season, and past seasons before there are any", () => {
  render(() => (
    <YourDuels
      home={home({
        standing: { player: FENNEC, points: 0, record: { wins: 0, losses: 0 }, rank: null },
        placements: [],
      })}
    />
  ));
  const duels = screen.getByRole("region", { name: "Your duels" });
  expect([...duels.querySelectorAll(".third b")].map((b) => b.textContent)).toEqual(["December points", "Won–lost"]);
  expect(within(duels).queryByRole("heading", { name: "Past seasons" })).toBeNull();
});

test("shows past seasons alone before the player joins this one, and nothing without either", () => {
  render(() => <YourDuels home={home({ standing: null })} />);
  const duels = screen.getByRole("region", { name: "Your duels" });
  expect(thirds(duels)).toEqual(["November 2026#3 of 40 · 12 points", "October 2026#1 of 20 · 1 point"]);
  cleanup();

  const { container } = render(() => <YourDuels home={home({ standing: null, placements: [] })} />);
  expect(container.textContent).toBe("");
});

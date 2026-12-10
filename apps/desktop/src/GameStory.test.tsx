import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import { describe, expect, it } from "vitest";
import { GameStory } from "./GameStory";
import { game } from "./testing/games";
import { events, minute, own } from "./testing/timelines";
import type { Timelines } from "./types";

const record = game({ ended_at: 5_000, champion: "Ahri", opponent: "Zed", game_id: 7 });
const lead = Array.from({ length: 30 }, (_, i) => (i + 1 >= 22 ? -900 : i + 1 >= 8 ? 2_400 : 300));
const told = own(5_000, {
  win: false,
  gold_lead: lead,
  me: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 7, (i + 1) * 400)),
  opponent: Array.from({ length: 30 }, (_, i) => minute((i + 1) * 7, (i + 1) * 358)),
  events: [
    ...events("kill", 7, 2),
    ...events("death", 21),
    { kind: "monster", at: 21.5 * 60_000, monster: "BARON_NASHOR", ours: false },
  ],
});
const answer = (timelines: Timelines) =>
  mockIPC((cmd) => {
    if (cmd === "timelines") return timelines;
    throw new Error(`unexpected ${cmd}`);
  });
const name = (slug: string) => slug;

describe("GameStory", () => {
  it("tells the game in a sentence, the lane, and each turning point with what happened", async () => {
    answer({ available: true, games: [told], missing: 0 });
    const { getByRole } = render(() => <GameStory game={record} name={name} online />);
    const section = await waitFor(() => getByRole("region", { name: "How the game went" }));
    expect(section.querySelector(".story-summary")?.textContent).toBe("You lost from 2,400 gold ahead at 8:00.");
    const rows = [...section.querySelectorAll(".story-moments > li")].map((li) => li.textContent);
    expect(rows).toEqual([
      "10:00Lane against Zed420 gold ahead, same CS, same level",
      "6:00Your team gained 2,100 gold on the enemy.You got 2 kills.Watch from 5:45",
      "20:00The enemy gained 3,300 gold on your team.You died once. The enemy took Baron.Watch from 19:45",
    ]);
    expect(section.querySelector(".story-usual")).toBeNull();
  });

  it("is absent without the stats server and for a game Riot's record does not hold yet", async () => {
    answer({ available: true, games: [own(1)], missing: 1 });
    const { queryByRole } = render(() => (
      <>
        <GameStory game={record} name={name} online />
        <GameStory game={record} name={name} />
      </>
    ));
    await Promise.resolve();
    expect(queryByRole("region", { name: "How the game went" })).toBeNull();
  });
});

import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { GamesPage } from "./GamesPage";
import { catalog } from "./testing/fixtures";
import { death, game } from "./testing/games";
import type { GameRecord, ReplayOpened } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

function serve(served: GameRecord[], opened: ReplayOpened = "watching") {
  const games = [...served];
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
      if (cmd === "watch_moment") {
        watched.push(args);
        return opened;
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return { watched, games };
}

const page = () => render(() => <GamesPage catalog={catalog} onBack={() => {}} />);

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

  test("switches to an older game", async () => {
    serve([game(), game({ ended_at: 1_600_000_000_000, champion: "MonkeyKing", opponent: null, won: false })]);
    page();
    const list = await screen.findByRole("list", { name: "Recent games" });
    fireEvent.click(within(list).getByRole("button", { name: /Wukong/ }));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Game review" }).textContent).toBe(
        "Wukong Loss · 30:34No deaths. A clean game.",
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
});

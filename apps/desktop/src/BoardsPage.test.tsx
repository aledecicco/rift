import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { BoardsPage } from "./BoardsPage";
import { catalog } from "./testing/fixtures";
import type { Board, Role } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const boards = (role: Role): Board[] => [
  {
    id: `${role}-cs`,
    role,
    title: `${role} CS at 10 minutes`,
    unit: "count",
    better: "higher",
    players: 2,
    top: [
      { rank: 1, value: 88, champion: 103, name: { game_name: "Caps", tag_line: "EUW" } },
      { rank: 2, value: 71, champion: 99999, name: null },
    ],
    yours: { rank: 2, value: 71, champion: 103, name: null },
  },
  {
    id: `${role}-first`,
    role,
    title: "Earliest dragon takedown",
    unit: "seconds",
    better: "lower",
    players: 1,
    top: [{ rank: 1, value: 341.2, champion: 103, name: null }],
    yours: null,
  },
  {
    id: `${role}-steals`,
    role,
    title: "Epic monsters stolen",
    unit: "count",
    better: "higher",
    players: 0,
    top: [],
    yours: null,
  },
];

function serve(answer: (role: Role) => Board[] | Error) {
  const asked: string[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "boards") throw new Error(`unexpected ${cmd}`);
    const { role, champion } = args as { role: Role; champion: number | null };
    asked.push(champion === null ? role : `${role} ${champion}`);
    const a = answer(role);
    if (a instanceof Error) throw a.message;
    return a;
  });
  return asked;
}

describe("BoardsPage", () => {
  test("shows each board of a role with the player's place, and switches roles", async () => {
    const asked = serve(boards);
    render(() => <BoardsPage catalog={catalog} onBack={() => {}} />);

    const cs = await screen.findByRole("region", { name: "JUNGLE CS at 10 minutes" });
    expect(
      within(cs)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["#1 Caps#EUW · Ahri 88", "#2 #99999 71"]);
    expect(within(cs).getByText(/2 players/).textContent).toBe("2 players · You: #2, 71 on Ahri");
    const dragon = screen.getByRole("region", { name: "Earliest dragon takedown" });
    expect(within(dragon).getByText("5:41.2")).toBeTruthy();
    expect(within(dragon).getByText("1 player").textContent).toBe("1 player");
    expect(within(screen.getByRole("region", { name: "Epic monsters stolen" })).getByText("Nobody yet.")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Support" }));
    expect(await screen.findByRole("region", { name: "UTILITY CS at 10 minutes" })).toBeTruthy();
    const picker = screen.getByRole("combobox", { name: /Champion/ });
    expect(
      within(picker)
        .getAllByRole("option")
        .map((o) => o.textContent)[0],
    ).toBe("All champions");
    fireEvent.change(picker, { target: { value: "103" } });
    await screen.findByRole("region", { name: "UTILITY CS at 10 minutes" });
    fireEvent.change(picker, { target: { value: "" } });
    await screen.findByRole("region", { name: "UTILITY CS at 10 minutes" });
    expect(asked).toEqual(["JUNGLE", "UTILITY", "UTILITY 103", "UTILITY"]);
  });

  test("says when there is no server, and when the boards fail", async () => {
    serve(() => []);
    const { unmount } = render(() => <BoardsPage catalog={catalog} onBack={() => {}} />);
    expect(await screen.findByText(/need the Rift server/)).toBeTruthy();
    unmount();

    serve(() => new Error("network down"));
    let back = false;
    render(() => (
      <BoardsPage
        catalog={catalog}
        onBack={() => {
          back = true;
        }}
      />
    ));
    expect(await screen.findByText("Could not load the boards. network down")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "← All champions" }));
    expect(back).toBe(true);
  });
});

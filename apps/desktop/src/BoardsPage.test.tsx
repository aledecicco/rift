import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { BoardsPage } from "./BoardsPage";
import { catalog } from "./testing/fixtures";
import type { BadgeBoard, Board, Role } from "./types";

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

const badgeBoards: BadgeBoard[] = [
  {
    badge: { id: "penta", title: "Penta", description: "A pentakill" },
    players: 3,
    top: [
      { rank: 1, games: 4, name: { game_name: "Caps", tag_line: "EUW" } },
      { rank: 2, games: 1, name: null },
    ],
    yours: { rank: 2, games: 1, name: null },
  },
  { badge: { id: "dance", title: "Dance Partner", description: "Danced" }, players: 0, top: [], yours: null },
];

function serve(answer: (role: Role) => Board[] | Error, mine: number[] | Error = [103]) {
  const asked: string[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "my_champions") {
      if (mine instanceof Error) throw mine.message;
      return mine;
    }
    if (cmd === "badge_boards") {
      const { champion } = args as { champion: number | null };
      asked.push(`BADGES ${champion}`);
      return badgeBoards;
    }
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
    render(() => <BoardsPage catalog={catalog} online />);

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
    const picker = within(screen.getByRole("group", { name: "Champion" }));
    expect(picker.getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["All champions", "true"],
      ["Ahri", "false"],
    ]);
    fireEvent.click(picker.getByRole("button", { name: "Ahri" }));
    await screen.findByRole("region", { name: "UTILITY CS at 10 minutes" });
    fireEvent.input(picker.getByRole("searchbox", { name: "Find a champion" }), { target: { value: "wu" } });
    await waitFor(() =>
      expect(picker.getAllByRole("button").map((b) => b.textContent)).toEqual(["All champions", "Wukong"]),
    );
    fireEvent.click(picker.getByRole("button", { name: "Wukong" }));
    await waitFor(() =>
      expect(picker.getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
        ["All champions", "false"],
        ["Ahri", "false"],
        ["Wukong", "true"],
      ]),
    );
    fireEvent.click(picker.getByRole("button", { name: "All champions" }));
    await waitFor(() => expect(asked).toEqual(["JUNGLE", "UTILITY", "UTILITY 103", "UTILITY 62", "UTILITY"]));

    fireEvent.click(screen.getByRole("tab", { name: "Badges" }));
    const penta = await screen.findByRole("region", { name: "Penta" });
    expect(
      within(penta)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["#1 Caps#EUW 4 games", "#2 A player 1 game"]);
    expect(within(penta).getByText(/3 players/).textContent).toBe("3 players · You: #2, 1 game");
    expect(within(screen.getByRole("region", { name: "Dance Partner" })).getByText("Nobody yet.")).toBeTruthy();
    expect(asked.at(-1)).toBe("BADGES null");
  });

  test("offline, shows its tabs switched off and asks for nothing", async () => {
    mockIPC((cmd) => {
      throw new Error(`unexpected ${cmd}`);
    });
    render(() => <BoardsPage catalog={catalog} />);
    const tabs = screen.getAllByRole("tab");
    expect(
      tabs.map((t) => [t.textContent, (t as HTMLButtonElement).disabled, t.getAttribute("aria-selected")]),
    ).toEqual(["Top", "Jungle", "Mid", "Bot", "Support", "Badges"].map((label) => [label, true, "false"]));
    expect(screen.queryByRole("group", { name: "Champion" })).toBeNull();
    expect(screen.queryByText(/server|signed in/i)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  test("says when there are no boards yet, and when they fail", async () => {
    serve(() => [], new Error("client closed"));
    const { unmount } = render(() => <BoardsPage catalog={catalog} online />);
    expect(await screen.findByText("No boards yet.")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Champion" })).getAllByRole("button")).toHaveLength(1);
    unmount();

    serve(() => new Error("network down"));
    render(() => <BoardsPage catalog={catalog} online />);
    expect(await screen.findByText("Could not load the boards. network down")).toBeTruthy();
  });
});

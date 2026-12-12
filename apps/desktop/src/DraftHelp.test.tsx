import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test, vi } from "vitest";
import { BanHelp, DraftHelp } from "./DraftHelp";
import { catalog, midDraft } from "./testing/fixtures";
import { game } from "./testing/games";
import type { ChampionId, GameRecord, Matchups, StatsSnapshot } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
  hovered.length = 0;
  inSelect = true;
  banned = [];
});

// In the mid-draft fixture the player is top and the enemy has locked Wukong, a top laner. Its
// enemy ban on Ahri is lifted here.
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [],
  rows: [
    { champion: 103, role: "TOP", games: 900, wins: 450 },
    { champion: 62, role: "TOP", games: 3000, wins: 1500 },
  ],
};

const ahriIntoWukong: Matchups = {
  champion: 103,
  role: "TOP",
  patch: "16.23",
  rank: "ALL",
  opponents: [{ opponent: 62, games: 200, wins: 120 }],
};

/** What the client was asked to hover, and whether it is in a champion select to hover it in. */
const hovered: unknown[] = [];
let inSelect = true;
let banned: ChampionId[] = [];

function serve(pool: ChampionId[], games: GameRecord[] = []) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "my_champions") return pool;
    if (cmd === "games") return games;
    if (cmd === "my_bans") return banned;
    if (cmd === "hover_champion") {
      hovered.push(args);
      return inSelect;
    }
    if (cmd === "matchups") {
      asked.push(args);
      return [ahriIntoWukong];
    }
    throw new Error(`unexpected ${cmd}`);
  });
  return asked;
}

const help = (onOpen = () => {}) =>
  render(() => (
    <DraftHelp
      select={{ ...midDraft(), enemy_bans: [999] }}
      catalog={catalog}
      snapshot={snapshot}
      rank="ALL"
      onOpen={onOpen}
    />
  ));

describe("DraftHelp", () => {
  test("suggests the player's own champions, with the record against the likely lane opponent", async () => {
    const asked = serve([103, 62]);
    const onOpen = vi.fn();
    help(onOpen);

    const section = await screen.findByRole("region", { name: "Picks for you" });
    expect(within(section).getByRole("heading").textContent).toBe("Picks for you");
    expect(within(section).getByText("Top")).toBeTruthy();
    const items = await within(section).findAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual(["AhriWin rate vs Wukong60.0%"]);
    expect(asked).toEqual([{ champions: [103, 62], role: "TOP", rank: "ALL" }]);

    within(section).getByRole("button", { name: "Ahri" }).click();
    await vi.waitFor(() => expect(hovered).toEqual([{ kind: "pick", champion: 103 }]));
    expect(onOpen, "hovered in the client for the player to lock in").not.toHaveBeenCalled();
  });

  test("gives a pick's win rate in the role when no lane opponent is known", async () => {
    serve([103]);
    const draft = midDraft();
    const select = { ...draft, enemies: draft.enemies.map((p) => ({ ...p, champion: null })), enemy_bans: [] };
    render(() => <DraftHelp select={select} catalog={catalog} snapshot={snapshot} rank="ALL" onOpen={() => {}} />);
    const picks = await screen.findByRole("region", { name: "Picks for you" });
    expect((await within(picks).findAllByRole("listitem")).map((i) => i.textContent)).toEqual([
      "AhriWin rate as Top50.0%",
    ]);
  });

  test("drops the picks once the player locks their champion, keeping the notes and team shapes", async () => {
    serve([103], [game({ won: true })]);
    const draft = midDraft();
    const select = {
      ...draft,
      allies: draft.allies.map((p) =>
        p.is_me ? { ...p, champion: 62, pick: "locked" as const } : { ...p, champion: 103 },
      ),
      ally_bans: [],
      enemy_bans: [],
    };
    render(() => <DraftHelp select={select} catalog={catalog} snapshot={snapshot} rank="ALL" onOpen={() => {}} />);
    expect(await screen.findByRole("region", { name: "Your notes against Wukong" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Team shapes" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Picks for you" })).toBeNull();
  });

  test("brings back the player's own record and notes against the likely opponent", async () => {
    serve([103], [game({ won: false, note: "Wukong wins early trades: farm until 6" }), game({ won: true })]);
    help();
    const notes = await screen.findByRole("region", { name: "Your notes against Wukong" });
    expect(notes.textContent).toBe("You vs Wukong1W 1LOn Ahri: Wukong wins early trades: farm until 6");
  });

  test("explains itself when the client has not said which champions the player plays", async () => {
    serve([]);
    help();
    expect(await screen.findByText("No champions of yours yet")).toBeTruthy();
  });

  test("suggests bans for the player's lane while they ban, leaving out champions too rare to meet", async () => {
    serve([]);
    const draft = midDraft();
    const select = {
      ...draft,
      phase: "BAN_PICK" as const,
      allies: draft.allies.map((p) => ({ ...p, champion: null, pick: "none" as const, acting: "ban" as const })),
      enemies: draft.enemies.map((p) => ({ ...p, champion: null, pick: "none" as const })),
      ally_bans: [],
      enemy_bans: [],
    };
    const onOpen = vi.fn();
    render(() => <BanHelp select={select} catalog={catalog} snapshot={snapshot} onOpen={onOpen} />);
    const bans = await screen.findByRole("list", { name: "Bans to consider" });
    expect(
      within(bans)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Wukong50.0%"]);
    within(bans).getByRole("button").click();
    await vi.waitFor(() => expect(hovered).toEqual([{ kind: "ban", champion: 62 }]));
    expect(onOpen, "hovered in the client, the page stays").not.toHaveBeenCalled();
    inSelect = false;
    within(bans).getByRole("button").click();
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledWith("MonkeyKing"));
  });

  test("says so when every recent champion is taken", async () => {
    serve([62]);
    help();
    expect(await screen.findByText("None of your recent champions fits Top and is still free.")).toBeTruthy();
  });

  test("on a patch with too few games, still suggests the player's champions and the lane's bans, without numbers", async () => {
    // Ahri is a top laner in these few games, Wukong a jungler; the player has played Wukong top themselves.
    serve([62, 103], [game({ champion: "MonkeyKing", role: "TOP" })]);
    const thin: StatsSnapshot = {
      ...snapshot,
      total_matches: 1_500,
      bans: [
        [103, 400],
        [62, 300],
      ],
      rows: [
        { champion: 103, role: "TOP", games: 40, wins: 22 },
        { champion: 62, role: "JUNGLE", games: 60, wins: 30 },
      ],
    };
    const draft = midDraft();
    const select = {
      ...draft,
      allies: draft.allies.map((p) => ({ ...p, champion: null, pick: "none" as const, acting: "ban" as const })),
      enemies: draft.enemies.map((p) => ({ ...p, champion: null, pick: "none" as const })),
      ally_bans: [],
      enemy_bans: [],
    };
    render(() => (
      <>
        <BanHelp select={select} catalog={catalog} snapshot={thin} onOpen={() => {}} />
        <DraftHelp select={select} catalog={catalog} snapshot={thin} rank="ALL" onOpen={() => {}} />
      </>
    ));
    const picks = await screen.findByRole("region", { name: "Picks for you" });
    expect((await within(picks).findAllByRole("listitem")).map((i) => i.textContent)).toEqual([
      "WukongNo win rate yet this patch",
      "AhriNo win rate yet this patch",
    ]);
    const bans = screen.getByRole("list", { name: "Bans to consider" });
    expect(
      within(bans)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Ahri"]);
  });

  test("reads the shape of both teams, and marks the pick that balances the player's damage", async () => {
    serve([62]);
    const draft = midDraft();
    const select = {
      ...draft,
      allies: draft.allies.map((p) => (p.is_me ? { ...p, champion: null } : { ...p, champion: 103 })),
      enemies: draft.enemies.map((p) => ({ ...p, champion: null })),
      ally_bans: [],
      enemy_bans: [],
    };
    render(() => <DraftHelp select={select} catalog={catalog} snapshot={snapshot} rank="ALL" onOpen={() => {}} />);
    const shapes = await screen.findByRole("list", { name: "Team shapes" });
    expect(
      within(shapes)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Your team so far deals mostly magic damage.", "No tank or fighter on your team yet."]);
    expect(await screen.findByText("Balances your damage")).toBeTruthy();
  });
});

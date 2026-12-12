import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test, vi } from "vitest";
import { BanHelp, DraftHelp } from "./DraftHelp";
import { catalog, midDraft } from "./testing/fixtures";
import { game } from "./testing/games";
import type { ChampionId, GameRecord, Matchups, Role, StatsSnapshot } from "./types";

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

function serve(pool: ChampionId[], games: GameRecord[] = [], records: Matchups = ahriIntoWukong) {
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
      return [records];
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

  test("names the teammate a pick wins with when that lifts it more than the lane does", async () => {
    // Ahri is even into Wukong in lane, and wins 58% of 1,000 games with the Wukong her team shows.
    serve([103], [], {
      ...ahriIntoWukong,
      opponents: [{ opponent: 62, games: 200, wins: 100 }],
      allies: [{ champion: 62, games: 1000, wins: 580 }],
    });
    help();
    const picks = await screen.findByRole("region", { name: "Picks for you" });
    expect((await within(picks).findAllByRole("listitem")).map((i) => i.textContent)).toEqual([
      "AhriWin rate with Wukong58.0%",
    ]);
  });

  test("suggests banning the lane opponent the planned champion wins the least against", async () => {
    serve([], [], { ...ahriIntoWukong, opponents: [{ opponent: 62, games: 200, wins: 80 }] });
    const draft = midDraft();
    const select = {
      ...draft,
      allies: draft.allies.map((p) => (p.is_me ? { ...p, acting: "ban" as const } : { ...p, champion: null })),
      enemies: draft.enemies.map((p) => ({ ...p, champion: null, pick: "none" as const })),
      ally_bans: [],
      enemy_bans: [],
    };
    render(() => <BanHelp select={select} catalog={catalog} snapshot={snapshot} rank="ALL" onOpen={() => {}} />);
    expect(await screen.findByText("Ahri wins 40.0% against")).toBeTruthy();
    const bans = screen.getByRole("list", { name: "Bans to consider" });
    expect(within(bans).getAllByRole("listitem")[0]?.textContent).toBe("WukongAhri wins 40.0% against");
  });

  test("shows how each team's damage splits, and marks the pick that deals what the team lacks", async () => {
    serve([103]);
    const draft = midDraft();
    // The player's three teammates deal mostly physical damage; Ahri deals magic.
    const mates = [11, 12, 13];
    const select = {
      ...draft,
      allies: draft.allies.map((p, i) => (p.is_me ? p : { ...p, champion: mates[i - 1] ?? null })),
      ally_bans: [],
      enemy_bans: [],
    };
    const dealing = (champion: number, role: Role, damage: [number, number, number]) => ({
      champion,
      role,
      games: 1_000,
      wins: 500,
      damage,
    });
    const rows = [
      dealing(103, "TOP", [2_000, 17_000, 1_000]),
      ...mates.map((id, i) =>
        dealing(id, (["JUNGLE", "MIDDLE", "BOTTOM"] as const)[i] ?? "TOP", [16_000, 3_000, 1_000]),
      ),
      ...snapshot.rows.filter((r) => r.champion !== 103),
    ];
    render(() => (
      <DraftHelp select={select} catalog={catalog} snapshot={{ ...snapshot, rows }} rank="ALL" onOpen={() => {}} />
    ));
    const picks = await screen.findByRole("region", { name: "Picks for you" });
    expect((await within(picks).findAllByRole("listitem")).map((i) => i.textContent)).toEqual([
      "AhriWin rate vs WukongBalances your damage60.0%",
    ]);
    expect(screen.getByText("Your team's damage").parentElement?.textContent).toBe(
      "Your team's damage80% physical15% magic5% true",
    );
    expect(screen.queryByText("Their damage"), "one enemy shown: no split yet").toBeNull();
    expect(screen.getByRole("list", { name: "Team shapes" }).textContent).toContain(
      "Your team so far deals 80% physical damage.",
    );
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
    render(() => <BanHelp select={select} catalog={catalog} snapshot={snapshot} rank="ALL" onOpen={onOpen} />);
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
        <BanHelp select={select} catalog={catalog} snapshot={thin} rank="ALL" onOpen={() => {}} />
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

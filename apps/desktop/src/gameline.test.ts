import { describe, expect, test } from "vitest";
import { matchLine, matchOf, ownLines, profileLines, recordLine } from "./gameline";
import { caps, catalog } from "./testing/fixtures";
import { death, game, scoreboard } from "./testing/games";
import { events, minute, timeline } from "./testing/timelines";

const NOW = 1_700_000_000_000;
const penta = { id: "penta", title: "Penta", description: "A pentakill" };

describe("matchOf", () => {
  test("names a recorded game as match-v5 does, when the client said which one it was", () => {
    expect(matchOf(game({ game_id: 7_200_000_014 }))).toEqual({ region: "EUW1", id: "EUW1_7200000014" });
    expect(matchOf(game({ game_id: null }))).toBeNull();
    expect(matchOf(game({ player: null }))).toBeNull();
  });
});

describe("recordLine", () => {
  test("reads a game on its own: its deaths, farm and length, nothing it does not know", () => {
    const line = recordLine(game({ deaths: [death(), death()], won: null }), null, null, catalog);
    expect(line).toEqual({
      match: { region: "EUW1", id: "EUW1_42" },
      champion: "Ahri",
      skin: null,
      role: "MIDDLE",
      level: null,
      won: null,
      remake: false,
      queue: null,
      kills: null,
      deaths: 2,
      assists: null,
      cs: 210,
      seconds: 1834,
      endedAt: NOW,
      items: null,
      trinket: null,
      spells: [],
      badges: [],
      mine: true,
      record: expect.objectContaining({ champion: "Ahri" }),
    });
    expect(recordLine(game({ cs: [] }), null, null, catalog).cs).toBeNull();
  });

  test("takes the level, takedowns and badges from the game's timeline", () => {
    const t = timeline({
      me: [minute(7), { ...minute(14), level: 16 }],
      events: [...events("kill", 3, 2), ...events("assist", 5, 3), ...events("death", 6)],
      badges: [penta],
    });
    expect(recordLine(game(), t, null, catalog)).toMatchObject({ level: 16, kills: 2, assists: 3, badges: [penta] });
    expect(recordLine(game(), timeline({ badges: null }), null, catalog).badges).toEqual([]);
    expect(recordLine(game({ skin: 7 }), null, null, catalog).skin, "the skin the player wore").toBe(7);
  });

  test("shows the badges the game itself proved until Riot's record of it comes", () => {
    const immortal = { id: "immortal", title: "Immortal", description: "Never died in a game of 20 minutes or more" };
    const proved = game({ badges: [immortal] });
    expect(recordLine(proved, null, null, catalog).badges).toEqual([immortal]);
    expect(recordLine(proved, timeline({ badges: null }), null, catalog).badges, "a timeline without badges").toEqual([
      immortal,
    ]);
    expect(recordLine(proved, timeline({ badges: [penta] }), null, catalog).badges, "Riot's record wins").toEqual([
      penta,
    ]);
  });

  test("takes the score and level from the scoreboard the game showed at its end", () => {
    const t = timeline({ me: [{ ...minute(14), level: 12 }], events: events("kill", 3, 1) });
    const line = recordLine(game({ teams: scoreboard(), deaths: [death()] }), t, null, catalog);
    expect(line).toMatchObject({ kills: 5, deaths: 2, assists: 9, level: 16, cs: 211 });
    expect(line.items, "the build comes with names, from the stats server").toBeNull();
  });

  test("takes Riot's score and build from the player's profile, and keeps the record", () => {
    const [m] = caps(NOW).matches;
    const r = game({ game_id: 7_200_000_014, ended_at: NOW - 5 });
    const line = recordLine(r, null, m ?? null, catalog);
    expect(line).toMatchObject({ kills: 5, deaths: 2, assists: 9, cs: 211, queue: 420, endedAt: NOW - 5, record: r });
    expect(recordLine({ ...r, skin: 3 }, null, m ?? null, catalog).skin, "the record's skin over the profile's").toBe(
      3,
    );
    expect(line.items?.map((i) => i.name)).toEqual(["Rabadon's Deathcap"]);
  });
});

describe("matchLine", () => {
  test("reads a profile's game, ending when it started plus its length", () => {
    const [, aram] = caps(NOW).matches;
    if (!aram) throw new Error("fixture");
    expect(matchLine(aram, "EUW1", catalog)).toMatchObject({
      match: { region: "EUW1", id: "EUW1_7200000007" },
      champion: "MonkeyKing",
      won: false,
      endedAt: aram.started_at + 1_200_000,
      record: null,
      badges: [],
      mine: false,
    });
    expect(matchLine({ ...aram, champion: 999 }, "EUW1", catalog).champion).toBeNull();
  });
});

describe("ownLines and profileLines", () => {
  const recorded = game({ game_id: 7_200_000_014, ended_at: NOW - 10 });
  const [ahri, aram] = caps(NOW).matches;
  if (!ahri || !aram) throw new Error("fixture");
  const own = {
    region: "EUW1" as const,
    records: [recorded, game({ ended_at: NOW - 99, game_id: null })],
    timelines: [{ ended_at: NOW - 10, timeline: timeline({ badges: [penta] }) }],
    // The client's match history and the Crit server both hold the recorded game.
    matches: [ahri, aram, ahri],
  };

  test("list the player's games newest first: each recorded one once, filled in, then each other one Riot holds", () => {
    const lines = ownLines(own, catalog);
    expect(lines.map((l) => [l.endedAt, l.match?.id ?? null])).toEqual([
      [NOW - 10, "EUW1_7200000014"],
      [NOW - 99, null],
      [aram.started_at + 1_200_000, "EUW1_7200000007"],
    ]);
    expect(lines[0]).toMatchObject({ kills: 5, queue: 420, badges: [penta], record: recorded, mine: true });
    expect(
      lines[0]?.items?.map((i) => i.name),
      "the build from Riot's record",
    ).toEqual(["Rabadon's Deathcap"]);
    expect(lines[1]).toMatchObject({ kills: null, badges: [], mine: true });
    expect(lines[2], "a game Crit did not record").toMatchObject({ champion: "MonkeyKing", record: null, mine: true });
  });

  test("show once a recorded game that does not say who played it, on the player's region", () => {
    const unnamed = game({ game_id: 7_200_000_007, ended_at: NOW - 50, player: null });
    const lines = ownLines({ ...own, region: "EUW1", records: [unnamed], matches: [aram] }, catalog);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ match: { region: "EUW1", id: "EUW1_7200000007" }, record: unnamed, queue: 450 });
    expect(matchOf(unnamed), "without a region to stand in").toBeNull();
  });

  test("list only the recorded games when Riot's record of them cannot be had", () => {
    const lines = ownLines({ ...own, matches: [] }, catalog);
    expect(lines.map((l) => l.record)).toEqual(own.records);
    expect(lines[0]).toMatchObject({ queue: null, items: null });
  });

  test("give the player's own profile the same games as every list of theirs", () => {
    expect(profileLines({ ...caps(NOW), matches: [] }, catalog, own)).toEqual(ownLines(own, catalog));
  });

  test("leave other players' profiles as Riot holds them", () => {
    const lines = profileLines(caps(NOW), catalog);
    expect(lines.map((l) => [l.record, l.mine])).toEqual([
      [null, false],
      [null, false],
    ]);
  });
});

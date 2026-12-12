import { describe, expect, test } from "vitest";
import {
  followSelection,
  likelyOpponent,
  mainRole,
  myRole,
  suggest,
  banSuggestions as suggestBans,
  unavailable,
} from "./draft";
import type { ChampSelect, ChampSelectPlayer, Matchups, StatsSnapshot } from "./types";

const player = (cell_id: number, overrides: Partial<ChampSelectPlayer> = {}): ChampSelectPlayer => ({
  cell_id,
  position: null,
  champion: null,
  pick: "none",
  is_me: false,
  acting: null,
  banning: null,
  summoner_spells: null,
  skin: null,
  ...overrides,
});

// Ahri 103, Zed 238, Orianna 61, Syndra 134, Lux 99, Yasuo 157, Wukong 62.
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [],
  rows: [
    { champion: 103, role: "MIDDLE", games: 5000, wins: 2550 },
    { champion: 61, role: "MIDDLE", games: 4000, wins: 2000 },
    { champion: 134, role: "MIDDLE", games: 3000, wins: 1560 },
    { champion: 99, role: "MIDDLE", games: 50, wins: 40 },
    { champion: 99, role: "UTILITY", games: 6000, wins: 3060 },
    { champion: 238, role: "MIDDLE", games: 6000, wins: 3000 },
    { champion: 157, role: "MIDDLE", games: 2000, wins: 980 },
    { champion: 157, role: "TOP", games: 2500, wins: 1250 },
    { champion: 62, role: "TOP", games: 3000, wins: 1500 },
  ],
};

function select(overrides: Partial<ChampSelect> = {}): ChampSelect {
  return {
    phase: "BAN_PICK",
    queue_id: 420,
    allies: [player(0, { position: "TOP" }), player(1, { position: "MIDDLE", is_me: true })],
    enemies: [player(5, { champion: 238, pick: "locked" }), player(6, { champion: 62, pick: "locked" })],
    ally_bans: [],
    enemy_bans: [],
    ...overrides,
  };
}

const matchups = (champion: number, opponents: Matchups["opponents"]): [number, Matchups] => [
  champion,
  { champion, role: "MIDDLE", patch: "16.23", rank: "ALL", opponents },
];

describe("draft help", () => {
  test("finds the player's role, and what is taken", () => {
    expect(myRole(select())).toBe("MIDDLE");
    const taken = unavailable(
      select({
        allies: [player(0, { champion: 134, pick: "hovering" }), player(1, { champion: 103, is_me: true })],
        ally_bans: [99],
        enemy_bans: [61],
      }),
    );
    expect([...taken].sort((a, b) => a - b)).toEqual([61, 62, 99, 134, 238]);
  });

  test("places hidden enemy roles by where each champion is played most", () => {
    expect(mainRole(snapshot, 157)).toBe("TOP");
    expect(mainRole(snapshot, 1)).toBeNull();
    expect(likelyOpponent(select(), "MIDDLE", snapshot)).toBe(238);
    expect(likelyOpponent(select(), "TOP", snapshot)).toBe(62);
    expect(likelyOpponent(select(), "JUNGLE", snapshot)).toBeNull();
    const shown = select({ enemies: [player(5, { champion: 62, position: "MIDDLE" })] });
    expect(likelyOpponent(shown, "MIDDLE", snapshot), "a role the client shows wins").toBe(62);
  });

  test("ranks the pool by its record against the lane opponent, blended with its record overall", () => {
    const table = new Map([
      matchups(103, [{ opponent: 238, games: 400, wins: 180 }]),
      matchups(61, [{ opponent: 238, games: 600, wins: 336 }]),
      matchups(134, [{ opponent: 157, games: 300, wins: 200 }]),
    ]);
    const picks = suggest(select(), [103, 61, 134, 99, 238, 1], snapshot, table);

    expect(picks.map((p) => p.champion)).toEqual([61, 134, 103]);
    expect(picks[0]?.reason).toEqual({ kind: "lane", champion: 238, games: 600, wins: 336 });
    expect(picks[0]?.estimate).toBeCloseTo((336 + 40 * 0.5) / 640, 6);
    expect(picks[1]?.reason, "no games into Zed: its overall record stands").toEqual({
      kind: "role",
      games: 3000,
      wins: 1560,
    });
    expect(picks.map((p) => p.recency)).toEqual([1, 2, 0]);
  });

  test("a record against an enemy in another lane or with a teammate moves a pick, and is told as its reason", () => {
    const draft = select({
      allies: [player(0, { position: "TOP", champion: 99 }), player(1, { position: "MIDDLE", is_me: true })],
    });
    const records = (champion: number, more: Partial<Matchups>): [number, Matchups] => [
      champion,
      { champion, role: "MIDDLE", patch: "16.23", rank: "ALL", opponents: [], ...more },
    ];
    const table = new Map([
      // Ahri is even into Zed in lane, and wins 58% of 1,000 games against Wukong.
      records(103, {
        opponents: [{ opponent: 238, games: 400, wins: 204 }],
        enemies: [
          { champion: 62, games: 1000, wins: 580 },
          { champion: 238, games: 400, wins: 204 },
        ],
      }),
      // Orianna wins 57% of 800 games beside Lux, and 60% of 20 against Wukong: too few to tell.
      records(61, {
        allies: [{ champion: 99, games: 800, wins: 456 }],
        enemies: [{ champion: 62, games: 20, wins: 12 }],
      }),
      // Syndra has nothing above her usual.
      records(134, { enemies: [{ champion: 62, games: 500, wins: 255 }] }),
    ]);
    const picks = suggest(draft, [134, 61, 103], snapshot, table);

    expect(picks.map((p) => p.champion)).toEqual([103, 61, 134]);
    expect(picks.map((p) => p.reason)).toEqual([
      { kind: "counter", champion: 62, games: 1000, wins: 580 },
      { kind: "synergy", champion: 99, games: 800, wins: 456 },
      { kind: "role", games: 3000, wins: 1560 },
    ]);
    // 51% in the role; the lane record leaves it there, Wukong lifts it by 1,200 games' worth of 58%.
    expect(picks[0]?.estimate).toBeCloseTo(0.51 + ((580 + 200 * 0.51) / 1200 - 0.51), 6);
    // The enemy in lane counts once: Zed is not counted again among the enemies.
    const twice = suggest(draft, [103], snapshot, new Map([table.entries().next().value as [number, Matchups]]));
    expect(twice[0]?.estimate).toBeCloseTo(picks[0]?.estimate ?? 0, 6);
  });

  test("leaves out the taken, the rarely played in this role, and modes without roles", () => {
    const picks = suggest(select({ enemy_bans: [61] }), [103, 61, 99], snapshot, new Map());
    expect(
      picks.map((p) => p.champion),
      "Orianna banned, Lux mid on 50 games",
    ).toEqual([103]);
    expect(suggest(select({ allies: [player(1, { is_me: true })] }), [103], snapshot, new Map())).toEqual([]);
  });

  test("equal estimates keep the most recently played first, and three at most", () => {
    const even: StatsSnapshot = {
      ...snapshot,
      rows: [1, 2, 3, 4].map((champion) => ({ champion, role: "MIDDLE", games: 1000, wins: 500 })),
    };
    expect(suggest(select({ enemies: [] }), [4, 3, 2, 1], even, new Map()).map((p) => p.champion)).toEqual([4, 3, 2]);
  });

  // A patch a few thousand games old: nothing has the games for a win rate yet.
  const thin: StatsSnapshot = {
    patch: "16.23",
    rank: "ALL",
    total_matches: 2_000,
    bans: [
      [238, 600],
      [157, 500],
      [61, 90],
      [134, 0],
    ],
    rows: [
      { champion: 103, role: "MIDDLE", games: 60, wins: 33 },
      { champion: 61, role: "MIDDLE", games: 40, wins: 30 },
      { champion: 134, role: "MIDDLE", games: 30, wins: 15 },
      { champion: 238, role: "MIDDLE", games: 80, wins: 40 },
      { champion: 157, role: "MIDDLE", games: 20, wins: 10 },
      { champion: 157, role: "TOP", games: 45, wins: 22 },
      { champion: 99, role: "MIDDLE", games: 4, wins: 3 },
      { champion: 99, role: "UTILITY", games: 70, wins: 35 },
    ],
  };

  test("still suggests the pool on a thin patch, without a win rate, by where each champion is played", () => {
    const open = select({ enemies: [] });
    const picks = suggest(open, [99, 134, 157, 103, 1], thin, new Map());
    expect(
      picks.map((p) => [p.champion, p.estimate]),
      "mid is the main role of Syndra and Ahri; not of Lux or Yasuo; champion 1 is unknown",
    ).toEqual([
      [134, null],
      [103, null],
    ]);
    const mine = suggest(open, [99, 134, 157, 103, 1], thin, new Map(), new Set([99, 1]));
    expect(
      mine.map((p) => p.champion),
      "the player's own games in the role count too",
    ).toEqual([99, 134, 103]);
    const mixed = { ...thin, rows: [...thin.rows, { champion: 1, role: "MIDDLE" as const, games: 400, wins: 180 }] };
    expect(
      suggest(open, [134, 1], mixed, new Map()).map((p) => p.champion),
      "a pick with a win rate comes first",
    ).toEqual([1, 134]);
  });

  test("suggests the lane's proven bans, then its most banned champions when too few are proven", () => {
    const banning = select({ enemies: [] });
    const banSuggestions = (...args: Parameters<typeof suggestBans>) => suggestBans(...args).map((b) => b.champion);
    // With Ahri shown as the plan: Yasuo, whom she wins 44% against, then the lane's own; an opponent
    // on few games, one she does as well against as usual, and another champion's records say nothing.
    const planning = { ...banning, allies: [player(0, { position: "MIDDLE", is_me: true, champion: 103 })] };
    const lane = matchups(103, [
      { opponent: 157, games: 300, wins: 132 },
      { opponent: 61, games: 40, wins: 10 },
      { opponent: 238, games: 900, wins: 455 },
    ])[1];
    expect(suggestBans(planning, snapshot, undefined, lane).slice(0, 2)).toEqual([
      { champion: 157, reason: { kind: "counter", mine: 103, games: 300, wins: 132 } },
      { champion: 134, reason: { kind: "lane" } },
    ]);
    expect(banSuggestions(planning, snapshot, undefined, { ...lane, champion: 61 })).not.toContain(157);
    expect(banSuggestions(banning, snapshot), "best proven win rate first").toEqual([134, 103, 238]);
    expect(banSuggestions(banning, thin), "Yasuo is a top laner here, Syndra is never banned").toEqual([238, 61]);
    const hovered = select({
      enemies: [],
      allies: [player(0, { banning: 238 }), player(1, { position: "MIDDLE", is_me: true })],
    });
    expect(banSuggestions(hovered, thin), "a teammate already hovers Zed").toEqual([61]);
    const one = { ...thin, rows: [...thin.rows, { champion: 1, role: "MIDDLE" as const, games: 300, wins: 170 }] };
    expect(banSuggestions(banning, one), "the proven one leads").toEqual([1, 238, 61]);
  });

  test("puts the player's own bans first: the ones they ban most, then the lane opponents they lose to", () => {
    const banning = select({ enemies: [] });
    const own = {
      // Yasuo twice and last, Zed twice, Lux once.
      banned: [238, 99, 157, 238, 157],
      against: [
        { champion: 61, won: false },
        { champion: 61, won: false },
        { champion: 61, won: true },
        { champion: 134, won: false },
        { champion: 103, won: true },
        { champion: 103, won: false },
        { champion: 103, won: false },
        { champion: 103, won: false },
      ],
    };
    expect(suggestBans(banning, snapshot, own)).toEqual([
      { champion: 157, reason: { kind: "usual", times: 2 } },
      { champion: 238, reason: { kind: "usual", times: 2 } },
      { champion: 103, reason: { kind: "record", wins: 1, losses: 3 } },
    ]);
    // The player hovers Yasuo, their usual ban: it stays named. A teammate hovering Zed takes Zed off.
    const hovering = select({
      enemies: [],
      allies: [player(0, { banning: 238 }), player(1, { position: "MIDDLE", is_me: true, banning: 157 })],
    });
    expect(suggestBans(hovering, snapshot, own).map((b) => b.champion)).toEqual([157, 103, 61]);
    expect(
      suggestBans(select({ enemies: [], ally_bans: [157, 238] }), snapshot, own).map((b) => [
        b.champion,
        b.reason.kind,
      ]),
      "what is banned gives way: Orianna lost to twice, then the lane's best",
    ).toEqual([
      [103, "record"],
      [61, "record"],
      [134, "lane"],
    ]);
  });

  test("notices a ban landing on the champion the player had selected, until they select another", () => {
    const me = (overrides: Partial<ChampSelectPlayer>) => [
      player(1, { position: "MIDDLE", is_me: true, ...overrides }),
    ];
    let seen = followSelection(undefined, select({ allies: me({ champion: 103, pick: "intent" }) }));
    expect(seen).toEqual({ selected: 103, banned: null });
    seen = followSelection(seen, select({ allies: me({ champion: 103, pick: "intent" }), ally_bans: [61] }));
    expect(seen, "another ban changes nothing").toEqual({ selected: 103, banned: null });
    seen = followSelection(seen, select({ allies: me({ champion: 103, pick: "intent" }), enemy_bans: [103] }));
    expect(seen, "the client may keep showing the banned champion").toEqual({ selected: null, banned: 103 });
    seen = followSelection(seen, select({ allies: me({}), enemy_bans: [103] }));
    expect(seen).toEqual({ selected: null, banned: 103 });
    seen = followSelection(seen, select({ allies: me({ champion: 61, pick: "hovering" }), enemy_bans: [103] }));
    expect(seen, "a new selection ends it").toEqual({ selected: 61, banned: null });

    const joined = followSelection(
      undefined,
      select({ allies: me({ champion: 103, pick: "hovering" }), enemy_bans: [103] }),
    );
    expect(joined, "a ban from before Crit was watching is no news").toEqual({ selected: null, banned: null });
    const locked = followSelection(
      { selected: 103, banned: null },
      select({ allies: me({ champion: 103, pick: "locked" }) }),
    );
    expect(locked, "a locked pick cannot be banned").toEqual({ selected: null, banned: null });
  });
});

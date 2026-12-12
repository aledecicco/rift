import { championById, championBySlug } from "../catalog";
// A browser preview of the app with made-up data, for working on the UI without the Tauri shell or
// League. Loaded only by `pnpm dev` in a plain browser (see main.tsx); it never ships.
//
// `?phase=home|draft|game|after` picks where the client is. `window.crit.phase(...)` moves it live.
// It answers as the Crit server would, so every screen has its numbers; `?online=0` shows Crit
// without its server. `?client=closed` closes the League client two hours ago, leaving the player
// it last showed; Open League brings it up six seconds after the click.
// `?form=steady|tilted|tired|cold|warm` sets the session the Play button reads. In the draft,
// `?stage=bans|declared|pick|locked` shows the ban phase, the ban phase with the player's champion
// declared, the player still to pick, or their pick locked in;
// `?stage=banned` has a ban take the champion they hover, three seconds in.
// In game, the live screen plays a made-up game from `?at=` seconds (15:00 by default) at `?speed=`
// game seconds a second (1 by default): `?at=1165` reaches the pentakill, `?at=870` a death.

import type { Channel } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { AFTER_MS } from "../phase";
import { DEFAULT_PREFS } from "../settings";
import { SESSION_BREAK_MS } from "../tilt";
import type {
  Badge,
  Benchmark,
  BuildChoice,
  BuildView,
  Catalog,
  ChampionDetail,
  ChampionSummary,
  ChampSelect,
  Death,
  Duel,
  DuelPlayer,
  DuelSeason,
  DuelStandings,
  DuelTerms,
  DuelView,
  GameRecord,
  GoalSummary,
  Groups,
  Item,
  ItemDetail,
  LivePlayer,
  LiveTrack,
  LiveView,
  MatchDetailView,
  MatchView,
  Me,
  Moment,
  NextItem,
  OwnGame,
  PatchNotes,
  PlayerView,
  Prefs,
  ProfileView,
  ReplayStep,
  Role,
  ScoreTeam,
  Spread,
  StatsSnapshot,
  SummonerSpell,
  Teams,
  WornRunes,
} from "../types";
import { ROLES } from "../types";

const DDRAGON = "https://ddragon.leagueoflegends.com";
type Phase = "home" | "draft" | "game" | "after";

/** A repeatable pseudo-random number in [0, 1) for `n`. */
/** Names the preview's player gave their groups. */
const groupNames = new Map<string, string>([["mako+juniper+pidge+sol", "The Thursday five"]]);

const DUEL_ME: DuelPlayer = { puuid: "preview-me", name: "Fennec" };
const RIVAL: DuelPlayer = { puuid: "preview-mako", name: "Mako" };

/**
 * The player's duels in the preview, moved by what they click: `?duel=challenge` has one waiting
 * for an answer, `?duel=active` one being played, `?duel=won` one just finished.
 */
function mockDuels(start: string | null, now: () => number) {
  const duel = (over: Partial<Duel>): Duel => ({
    id: "preview-duel",
    challenger: RIVAL,
    opponent: DUEL_ME,
    terms: { rule: "FIRST_BLOOD", champions: { kind: "each", challenger: 238, opponent: 103 }, runes: null },
    state: "pending",
    ranked: false,
    created_at: Math.floor(now() / 1000),
    winner: null,
    void_reason: null,
    points_change: null,
    ...over,
  });
  let incoming: Duel[] = start === "challenge" ? [duel({})] : [];
  let outgoing: Duel[] = [];
  let active: Duel | null = start === "active" ? duel({ state: "accepted" }) : null;
  const last: Duel | null =
    start === "won" ? duel({ state: "finished", ranked: true, winner: DUEL_ME.puuid, points_change: [-1, 3] }) : null;
  let queued = false;
  let joined = start !== "join";
  const view = (): DuelView => ({
    me: DUEL_ME.puuid,
    stage: active ? "picking" : null,
    home: {
      incoming,
      outgoing,
      active,
      last,
      queued,
      season: duelSeason(now, joined),
      standing: joined ? { player: DUEL_ME, points: 22, record: { wins: 9, losses: 5 }, rank: 41 } : null,
      placements: [
        { season: "2026-11", rank: 58, players: 310, points: 31 },
        { season: "2026-10", rank: 97, players: 244, points: 19 },
      ],
      record: { wins: 14, losses: 8 },
      versus: [
        { opponent: RIVAL, record: { wins: 2, losses: 1 }, last_at: 0 },
        { opponent: { puuid: "preview-juniper", name: "Juniper" }, record: { wins: 3, losses: 3 }, last_at: 0 },
        { opponent: { puuid: "preview-sol", name: "Sol" }, record: { wins: 0, losses: 2 }, last_at: 0 },
      ],
    },
  });
  const tell = () => void emit("duels", view());
  return {
    view,
    answer(_id: string, answer: string) {
      if (answer === "accept" && incoming[0]) active = { ...incoming[0], state: "accepted" };
      incoming = [];
      if (answer === "cancel") outgoing = [];
      tell();
    },
    challenge(terms: DuelTerms) {
      outgoing = [duel({ id: "preview-sent", challenger: DUEL_ME, opponent: RIVAL, terms })];
      tell();
    },
    queue(wait: boolean) {
      queued = wait;
      tell();
    },
    join() {
      joined = true;
      tell();
      return duelSeason(now, joined);
    },
    standings: (): DuelStandings => duelStandings(duelSeason(now, joined), joined),
  };
}

/** This month's season, well under way. */
function duelSeason(now: () => number, joined: boolean): DuelSeason {
  const today = new Date(now());
  const month = (offset: number) => Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset) / 1000;
  return {
    id: today.toISOString().slice(0, 7),
    starts_at: month(0),
    ends_at: month(1) - 3 * 86_400,
    state: "running",
    players: 326 + Number(joined),
    needed: 20,
    joined,
  };
}

function duelStandings(season: DuelSeason, joined: boolean): DuelStandings {
  const names = ["Pidge", "Sol", "Juniper", "Mako", "Wren", "Tamsin", "Okapi", "Linnet"];
  const top = names.map((name, i) => ({
    player: { puuid: `preview-${name.toLowerCase()}`, name },
    points: 118 - i * 7,
    record: { wins: 44 - i * 3, losses: 14 + i },
    rank: i + 1,
  }));
  return {
    season,
    top,
    me: joined ? { player: DUEL_ME, points: 22, record: { wins: 9, losses: 5 }, rank: 41 } : null,
  };
}

/** Three groups of made-up friends: a five, the trio inside it, and a duo. */
function groups(catalog: Catalog, now: number, names: Map<string, string>): Groups {
  const pick = (n: number) => catalog.champions[(n * 29) % catalog.champions.length]?.id ?? 0;
  const member = (name: string, role: Role, seed: number, games: number, me = false) => ({
    name,
    me,
    role,
    champions: [0, 1, 2].map((k) => {
      const played = Math.max(1, Math.round(games / (k + 1.6)));
      return { champion: pick(seed + k), games: played, wins: Math.round(played * (0.45 + noise(seed + k) * 0.3)) };
    }),
  });
  const cast: [string, Role][] = [
    ["Mako", "TOP"],
    ["Juniper", "JUNGLE"],
    ["Pidge", "BOTTOM"],
    ["Sol", "UTILITY"],
  ];
  const group = (others: number[], games: number, wins: number, streak: number, daysAgo: number) => {
    const key = others.map((i) => cast[i]?.[0].toLowerCase()).join("+");
    return {
      key,
      name: names.get(key) || null,
      members: [
        member("Fennec", "MIDDLE", 3, games, true),
        ...others.map((i) => member(cast[i]?.[0] ?? "", cast[i]?.[1] ?? "TOP", 11 + i * 7, games)),
      ],
      record: { games, wins },
      lineups: [
        { picks: [pick(3), ...others.map((i) => pick(11 + i * 7))], games: 4, wins: 3 },
        { picks: [pick(4), ...others.map((i) => pick(12 + i * 7))], games: 2, wins: 1 },
      ],
      last_played: now - daysAgo * 86_400_000,
      streak,
    };
  };
  return {
    groups: [group([0, 1], 41, 24, 3, 1), group([0, 1, 2, 3], 18, 12, 3, 1), group([2], 9, 3, -2, 6)],
    alone: { games: 62, wins: 30 },
  };
}

const noise = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

async function loadCatalog(): Promise<{ catalog: Catalog; raw: Record<string, { key: string }> }> {
  const versions: string[] = await fetch(`${DDRAGON}/api/versions.json`).then((r) => r.json());
  const version = versions[0] ?? "15.1.1";
  const data = await fetch(`${DDRAGON}/cdn/${version}/data/en_US/champion.json`).then((r) => r.json());
  const champions: ChampionSummary[] = Object.values(
    data.data as Record<
      string,
      { key: string; id: string; name: string; title: string; tags: string[]; info: Record<string, number> }
    >,
  ).map((c) => ({
    id: Number(c.key),
    slug: c.id,
    name: c.name,
    title: c.title,
    tags: c.tags,
    ratings: { attack: c.info.attack ?? 0, magic: c.info.magic ?? 0, defense: c.info.defense ?? 0 },
  }));
  return { catalog: { version, patch: version.split(".").slice(0, 2).join("."), champions }, raw: data.data };
}

const plain = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();

const SHARDS: Record<number, string> = {
  5001: "+10-180 Health (based on level)",
  5005: "+10% Attack Speed",
  5007: "+8 Ability Haste",
  5008: "+9 Adaptive Force",
  5010: "+2.5% Move Speed",
  5011: "+65 Health",
  5013: "+15% Tenacity and Slow Resist",
};

/** A build with each rune saying what it does, as the app reads it from Data Dragon, and each shard what it gives. */
async function described(view: BuildView, version: string): Promise<BuildView> {
  const styles: { slots: { runes: { id: number; shortDesc: string }[] }[] }[] = await fetch(
    `${DDRAGON}/cdn/${version}/data/en_US/runesReforged.json`,
  ).then((r) => r.json());
  const says = new Map(
    styles.flatMap((s) => s.slots.flatMap((slot) => slot.runes.map((r) => [r.id, plain(r.shortDesc)]))),
  );
  const rune = (r: BuildChoice["shards"][number]) => ({ ...r, summary: says.get(r.id) ?? SHARDS[r.id] ?? "" });
  const choice = <T extends BuildChoice>(b: T): T => ({
    ...b,
    primary: { ...b.primary, runes: b.primary.runes.map(rune) },
    secondary: { ...b.secondary, runes: b.secondary.runes.map(rune) },
    shards: b.shards.map(rune),
  });
  return { ...choice(view), alternatives: view.alternatives.map(choice) };
}

/** The store's items as the app's `items` command describes them, read from Data Dragon the same way. */
async function loadItems(version: string): Promise<ItemDetail[]> {
  const file = await fetch(`${DDRAGON}/cdn/${version}/data/en_US/item.json`).then((r) => r.json());
  const raw = file.data as Record<
    string,
    { name: string; plaintext?: string; description: string; gold: { total: number } }
  >;
  return Object.entries(raw).map(([id, item]) => {
    const [, stats = "", rest = item.description] = item.description.match(/<stats>(.*?)<\/stats>(.*)/s) ?? [];
    const passives: ItemDetail["passives"] = [];
    for (const line of rest.replaceAll("<li>", "<br>").split("<br>")) {
      const named = line.trim().match(/^<(passive|active)>(.*?)<\/\1>(.*)$/s);
      const text = plain(named?.[3] ?? line);
      const last = passives.at(-1);
      if (named) passives.push({ name: plain(named[2] ?? ""), active: named[1] === "active", text });
      else if (text && last) last.text = last.text ? `${last.text} ${text}` : text;
      else if (text) passives.push({ name: "", active: false, text });
    }
    return {
      id: Number(id),
      name: item.name,
      gold: item.gold.total,
      blurb: plain(item.plaintext ?? ""),
      stats: stats.split("<br>").map(plain).filter(Boolean),
      passives,
    };
  });
}

const MAIN_ROLE: Record<string, Role> = {
  Fighter: "TOP",
  Tank: "TOP",
  Mage: "MIDDLE",
  Assassin: "MIDDLE",
  Marksman: "BOTTOM",
  Support: "UTILITY",
};
/** Champions the preview plays in the jungle, so the draft has picks and a lane opponent there. */
const JUNGLERS = ["LeeSin", "Viego", "Kindred", "Sylas", "Briar"];

function snapshot(catalog: Catalog, rank: string): StatsSnapshot {
  const rows = catalog.champions.flatMap((c) => {
    const main = MAIN_ROLE[c.tags[0] ?? ""] ?? "TOP";
    const roles: Role[] = JUNGLERS.includes(c.slug) ? ["JUNGLE"] : noise(c.id) > 0.8 ? [main, "JUNGLE"] : [main];
    return roles.map((role, i) => {
      const games = Math.round(300 + noise(c.id * 7 + i) ** 2 * 9000);
      const rate = 0.45 + noise(c.id * 3 + i + rank.length) * 0.1;
      // About 20,000 damage a game, split as the champion's ratings lean, a little of it true.
      const magic = c.ratings.magic / Math.max(1, c.ratings.magic + c.ratings.attack);
      const damage: [number, number, number] = [
        Math.round(19_000 * (1 - magic)),
        Math.round(19_000 * magic),
        Math.round(400 + noise(c.id * 13) * 1_200),
      ];
      return { champion: c.id, role, games, wins: Math.round(games * rate), damage };
    });
  });
  const bans = catalog.champions
    .filter((c) => noise(c.id * 5) > 0.85)
    .map((c): [number, number] => [c.id, Math.round(noise(c.id) * 30_000)]);
  // Each champion leans early or late: up to 4 points of win rate between its shortest and longest games.
  const lengths = rows.map((row) => {
    const rate = row.wins / row.games;
    const slope = (noise(row.champion * 11) - 0.5) * 0.04;
    const games = [0.08, 0.22, 0.33, 0.24, 0.13].map((share) => Math.round(row.games * share));
    return {
      champion: row.champion,
      role: row.role,
      games,
      wins: games.map((n, i) => Math.round(n * (rate + slope * (i - 2)))),
    };
  });
  return { patch: catalog.patch, rank: rank as StatsSnapshot["rank"], total_matches: 120_000, bans, rows, lengths };
}

const id = (slug: string, catalog: Catalog) => championBySlug(catalog, slug)?.id ?? 0;

const POOL = ["LeeSin", "Ahri", "Viego", "Sylas", "Jinx"];
/** The skin the preview player wears most on each pool champion, then one they wear now and then. */
const SKINS: Record<string, [number, number]> = {
  LeeSin: [11, 31],
  Ahri: [27, 15],
  Viego: [10, 0],
  Sylas: [13, 1],
  Jinx: [4, 0],
};
const skin = (champion: string, i: number) => SKINS[champion]?.[i % 3 === 2 ? 1 : 0] ?? 0;

function games(now: number, justEnded: boolean): GameRecord[] {
  const out: GameRecord[] = [];
  for (let i = 0; i < 24; i++) {
    const champion = POOL[i % 3 === 0 ? 0 : i % POOL.length] ?? "LeeSin";
    const jungle = champion === "LeeSin" || champion === "Viego";
    const perMin = 5.2 + noise(i) * 2.6;
    const seconds = 1500 + Math.round(noise(i + 40) * 900);
    const won = noise(i + 3) > 0.45;
    const deaths = Array.from({ length: Math.round(noise(i + 9) * 7) }, (_, d) => ({
      at: 200 + d * 210 + Math.round(noise(i * d) * 100),
      killer: ["Zed", "Kindred", "Graves", null][d % 4] ?? null,
      killer_level: 6 + d,
      level: 5 + d,
      enemies: 1 + (d % 3),
      unspent_gold: Math.round(noise(d + i) * 1400),
    }));
    out.push({
      ended_at: now - (justEnded ? 4 * 60_000 : 3 * 3_600_000) - i * 2.3 * 3_600_000,
      game_id: 7_400_000_000 + i,
      champion,
      skin: skin(champion, i),
      role: jungle ? "JUNGLE" : champion === "Jinx" ? "BOTTOM" : "MIDDLE",
      opponent: ["Kindred", "Zed", "Graves", "Syndra", "Caitlyn"][i % 5] ?? null,
      won,
      seconds,
      cs: Array.from({ length: Math.floor(seconds / 60) }, (_, m) => Math.round((m + 1) * perMin)),
      deaths,
      note: i === 2 ? "Kindred invades level 3, ward the raptors." : null,
      patch: "16.23",
      first_clear: jungle ? [92, 118, 141, 168, 195, 221] : [],
      player: { puuid: "puuid-me", region: "EUW1" },
      teams: null,
      // What the game itself proved: the newest game was won after losing an inhibitor.
      badges: i === 0 && won ? [BADGES.inhibitor] : [],
      // The newest game met the CS goal, the third in a row, as the goal card says.
      goal: i === 0 ? { goal: { kind: "cs_at_ten", target: 70 }, value: 75, met: true } : null,
    });
  }
  return out;
}

/**
 * The newest games replayed as the session the next game joins, with `results`, oldest first. The
 * last one ended after the after-game stage closed, but before the session did.
 */
function inSession(records: GameRecord[], now: number, results: boolean[]): GameRecord[] {
  let end = now - (AFTER_MS + SESSION_BREAK_MS) / 2;
  const recent = results.toReversed().map((won, i) => {
    const g = { ...(records[i] as GameRecord), ended_at: end, won };
    end -= g.seconds * 1000 + 3 * 60_000;
    return g;
  });
  return [...recent, ...records.slice(results.length)];
}

/** The games, newest first, with the first of every session lost. */
function coldStarts(records: GameRecord[]): GameRecord[] {
  return records.map((g, i) => {
    const before = records[i + 1];
    const first = !before || g.ended_at - g.seconds * 1000 - before.ended_at > SESSION_BREAK_MS;
    return first ? { ...g, won: false } : g;
  });
}

/** Each session's results, oldest game first: strong first games, worse after two losses and late in a session. */
const SESSIONS = [
  [true, false, false, false, false, true],
  [true, true, false, false, false, false],
  [true, false, false, false, true, true],
  [false, false, false, true, false, false],
  [true, false, false, false, false, false],
  [true, true, true, false, false, true],
  [true, false, false, true, false, false],
  [true, false, false, false, true, false],
];
/** The local hour each session starts at, so mornings, afternoons and evenings each hold enough games. */
const SESSION_HOURS = [10, 14, 19, 21];

/**
 * Older games in sessions of six, one session a day from four days back, for Your form and
 * Insights: wins farm well and die late, losses farm less and die early.
 */
function history(now: number): GameRecord[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return SESSIONS.flatMap((results, s) => {
    let start = today.getTime() - (4 + s) * 86_400_000 + (SESSION_HOURS[s % SESSION_HOURS.length] ?? 19) * 3_600_000;
    return results
      .map((won, i) => {
        const n = 100 + s * 10 + i;
        const champion = POOL[n % POOL.length] ?? "LeeSin";
        const jungle = champion === "LeeSin" || champion === "Viego";
        const perMin = (won ? 7.2 : 5.4) + noise(n) * 0.6;
        const seconds = 1600 + Math.round(noise(n + 40) * 700);
        const deaths = Array.from({ length: won ? 1 + (n % 3) : 4 + (n % 4) }, (_, d) => ({
          at: (won ? (n % 3 === 0 ? 250 : 540) : n % 4 === 0 ? 420 : 170) + d * 260,
          killer: ["Zed", "Kindred", "Graves", null][d % 4] ?? null,
          killer_level: 6 + d,
          level: 5 + d,
          enemies: 1 + (d % 3),
          unspent_gold: Math.round(noise(d + n) * 1400),
        }));
        const game: GameRecord = {
          ended_at: start + seconds * 1000,
          game_id: 7_300_000_000 + n,
          champion,
          // Recorded before Crit kept skins.
          skin: null,
          role: jungle ? "JUNGLE" : champion === "Jinx" ? "BOTTOM" : "MIDDLE",
          opponent: ["Kindred", "Zed", "Graves", "Syndra", "Caitlyn"][n % 5] ?? null,
          won,
          seconds,
          cs: Array.from({ length: Math.floor(seconds / 60) }, (_, m) => Math.round((m + 1) * perMin)),
          deaths,
          note: null,
          patch: "16.23",
          first_clear: jungle ? [94, 120, 143, 171, 198, 226] : [],
          player: { puuid: "puuid-me", region: "EUW1" },
          teams: null,
          // Recorded before Crit read badges from the game or kept the goal with it.
          badges: null,
          goal: null,
        };
        start = game.ended_at + 5 * 60_000;
        return game;
      })
      .reverse();
  });
}

const BADGES = {
  matrix: { id: "matrix", title: "Matrix", description: "Dodged 10 skillshots at the last moment" },
  ninja: { id: "ninja-recall", title: "Ninja Recall", description: "Recalled unseen five times" },
  yeet: { id: "plant-yeet", title: "Plant Yeet", description: "Used a Blast Cone to jump away from an enemy" },
  immortal: { id: "immortal", title: "Immortal", description: "Never died in a game of 20 minutes or more" },
  hp: { id: "one-hp", title: "1 HP Club", description: "Lived through a fight on single-digit health" },
  penta: { id: "penta", title: "Penta", description: "A pentakill" },
  inhibitor: {
    id: "lost-inhibitor",
    title: "Lost an Inhibitor, Still Won",
    description: "Won after losing an inhibitor",
  },
  main: {
    id: "main-character",
    title: "Main Character",
    description: "Took damage from the whole enemy team, got a kill, and lived",
  },
};

/** Skill points in the order a Q-max champion takes them, one a level. */
const SKILL_SLOTS = [1, 2, 3, 1, 1, 4, 1, 2, 1, 2, 4, 2, 2, 3, 3, 4, 3, 3];

function events(g: GameRecord, n: number): OwnGame["timeline"]["events"] {
  const minutes = Math.floor(g.seconds / 60);
  const every = (step: number, from: number) =>
    Array.from({ length: Math.max(0, Math.floor((minutes * 60 - from) / step)) }, (_, i) => (from + i * step) * 1000);
  const takedowns = every(Math.round((g.won ? 170 : 220) + noise(n) * 60), 240).map((at, i) => ({
    kind: noise(n + i) > 0.55 ? ("kill" as const) : ("assist" as const),
    at,
    x: 7000,
    y: 7000,
  }));
  return [
    ...g.deaths.map((d) => ({ kind: "death" as const, at: d.at * 1000, x: 0, y: 0, killer: null })),
    ...every(Math.round((g.won ? 85 : 105) + noise(n + 7) * 40), 100).map((at) => ({ kind: "ward" as const, at })),
    ...takedowns,
    ...SKILL_SLOTS.slice(0, Math.min(18, minutes)).map((slot, i) => ({
      kind: "skill" as const,
      at: (i + 1) * 80_000,
      slot,
    })),
  ].sort((a, b) => a.at - b.at);
}

function timelines(catalog: Catalog, records: GameRecord[]): OwnGame[] {
  return records
    .slice()
    .reverse()
    .map((g, n) => ({
      ended_at: g.ended_at,
      timeline: {
        match_id: `EUW1_${g.game_id}`,
        champion: id(g.champion, catalog),
        role: g.role,
        win: g.won ?? false,
        duration: g.seconds,
        runes: [8010, 9111, 9104, 8299, 8345, 8347, 5005, 5008, 5001],
        me: g.cs.map((cs, m) => ({
          gold: 500 + m * 380,
          xp: m * 420,
          level: Math.min(18, 1 + Math.floor(m / 1.6)),
          cs,
          x: 7000,
          y: 7000,
        })),
        opponent: g.cs.map((cs, m) => ({
          gold: 500 + m * 360,
          xp: m * 400,
          level: Math.min(18, 1 + Math.floor(m / 1.7)),
          cs: Math.round(cs * 0.95),
          x: 7000,
          y: 7000,
        })),
        // Level at the start, as games are, then swinging around a lead that grows for the winner.
        gold_lead: g.cs.map((_, m) =>
          Math.round(Math.min(1, m / 8) * Math.sin(m / 4 + n) * 1800 + (g.won ? m * 120 : -m * 120)),
        ),
        events: events(g, n),
        // A run of four Ninja Recalls and two Plant Yeets up to the latest game, and a shelf of others.
        badges: [
          ...(n % 7 === 0 ? [BADGES.matrix] : []),
          ...(n >= records.length - 4 ? [BADGES.ninja] : []),
          ...(n >= records.length - 2 ? [BADGES.yeet] : []),
          ...(g.deaths.length === 0 && g.seconds >= 1200 ? [BADGES.immortal] : []),
          ...(n % 9 === 4 ? [BADGES.hp] : []),
          ...(n % 11 === 5 ? [BADGES.main] : []),
          ...(n === 20 ? [BADGES.penta] : []),
        ],
      },
    }));
}

/** Boards for the preview, with made-up players. */
function boards(role: Role, catalog: Catalog) {
  const player = (game_name: string) => ({ game_name, tag_line: "EUW" });
  const row = (rank: number, value: number, slug: string, name: string | null) => ({
    rank,
    value,
    champion: id(slug, catalog),
    name: name ? player(name) : null,
  });
  return [
    {
      id: `${role}-cs-10`,
      role,
      title: "CS by 10 minutes",
      unit: "count" as const,
      better: "higher" as const,
      players: 1240,
      top: [row(1, 96, "Viego", "Northwind"), row(2, 94, "LeeSin", null), row(3, 91, "Sylas", "Quillon")],
      yours: row(212, 74, "LeeSin", "Fennec"),
    },
    {
      id: `${role}-clear`,
      role,
      title: "Fastest full clear",
      unit: "seconds" as const,
      better: "lower" as const,
      players: 860,
      top: [row(1, 188.4, "LeeSin", "Bramble"), row(2, 190.1, "Viego", null), row(3, 191.9, "Kindred", "Larkspur")],
      yours: row(57, 199.8, "LeeSin", "Fennec"),
    },
    {
      id: `${role}-steals`,
      role,
      title: "Epic monsters stolen",
      unit: "count" as const,
      better: "higher" as const,
      players: 0,
      top: [],
      yours: null,
    },
  ];
}

function badgeBoards() {
  const player = (game_name: string) => ({ game_name, tag_line: "EUW" });
  return [
    {
      badge: BADGES.ninja,
      players: 412,
      top: [
        { rank: 1, games: 38, name: player("Tidecaller") },
        { rank: 2, games: 31, name: null },
      ],
      yours: { rank: 64, games: 4, name: player("Fennec") },
    },
    {
      badge: BADGES.penta,
      players: 57,
      top: [{ rank: 1, games: 3, name: player("Saltmarsh") }],
      yours: { rank: 12, games: 1, name: player("Fennec") },
    },
  ];
}

/**
 * How often ranked players earn each of the server's badges, made up for the preview while it
 * answers as the server would (not with `?online=0`): one in this many games, across every tier.
 */
function badgeRarity() {
  const of = 48_000;
  const badge = (id: string, title: string, description: string): Badge => ({ id, title, description });
  const every: [Badge, number][] = [
    [BADGES.penta, 1_400],
    [BADGES.hp, 14],
    [BADGES.main, 70],
    [badge("unstoppable", "Unstoppable", "Lived through three crowd control effects in one fight"), 45],
    [BADGES.immortal, 30],
    [badge("gray-screen", "Gray Screen Enjoyer", "Spent a quarter of the game dead"), 8],
    [BADGES.matrix, 6],
    [badge("one-button", "One Button", "A multikill with a single spell"), 120],
    [badge("flash-forward", "Flash Forward", "A multikill right after an aggressive Flash"), 160],
    [badge("delivery", "Delivery Service", "Knocked an enemy into your team, and they died"), 18],
    [badge("one-v-x", "1vX", "Three kills while outnumbered"), 95],
    [badge("level-1", "Level 1 Menace", "A takedown before the jungle camps spawned"), 40],
    [badge("fountain", "Fountain Diver", "A takedown in the enemy fountain"), 900],
    [badge("smiteless", "Smiteless", "Stole an epic monster without Smite"), 2_400],
    [badge("solo-baron", "Solo Baron", "Killed Baron alone"), 6_000],
    [badge("backdoor", "Backdoor", "Killed the Nexus while outnumbered"), 3_100],
    [badge("open-nexus", "Open Nexus, Still Won", "Won after your Nexus was open"), 220],
    [badge("kill-deficit", "Down 15, Still Won", "Won after trailing by 15 kills"), 380],
    [badge("lost-inhibitor", "Lost an Inhibitor, Still Won", "Won after losing an inhibitor"), 11],
    [badge("four-v-five", "4v5 Victory", "Won with a teammate away"), 120],
    [badge("dance", "Dance Partner", "Danced with the Rift Herald"), 260],
    [BADGES.ninja, 9],
    [BADGES.yeet, 22],
    [badge("wave-eater", "Wave Eater", "Killed 20 minions in 3 seconds"), 600],
    [badge("turret-hugger", "Turret Hugger", "Three kills under your own turret"), 75],
    [badge("thief", "Thief", "Stole two enemy buffs"), 28],
    [badge("mejais", "Full Mejai's", "Fully stacked Mejai's Soulstealer in time"), 700],
    [badge("assist-machine", "Assist Machine", "12 assists in a row without dying"), 330],
    [badge("sweeper", "Sweeper", "Cleared three wards with one Oracle Lens sweep"), 150],
    [badge("ping-spammer", "Ping Spammer", "Pinged 150 times"), 12],
  ];
  return every.map(([b, n]) => ({ badge: b, games: Math.round(of / n), of }));
}

/** A Conqueror bruiser build, with Lethal Tempo and a Sundered Sky first as alternatives. */
function build(role: Role): BuildView {
  const main = mainBuild(role);
  const tempo = {
    id: 8008,
    name: "Lethal Tempo",
    icon: "perk-images/Styles/Precision/LethalTempo/LethalTempoTemp.png",
    summary: "Lethal Tempo",
  };
  return {
    role,
    rank: "ALL",
    ...main,
    alternatives: [
      {
        ...main,
        games: 1730,
        wins: 893,
        page: { ...main.page, perks: [8008, ...main.page.perks.slice(1)] },
        primary: { ...main.primary, runes: [tempo, ...main.primary.runes.slice(1)] },
      },
      {
        ...main,
        games: 960,
        wins: 474,
        core_items: [{ id: 6610, name: "Sundered Sky", gold: 3100 }, ...main.core_items.slice(1)],
      },
    ],
  };
}

function mainBuild(role: Role): BuildChoice {
  const rune = (rid: number, name: string, icon: string) => ({ id: rid, name, icon, summary: name });
  return {
    games: 4120,
    wins: 2179,
    page: { primary_style: 8000, sub_style: 8300, perks: [8010, 9111, 9104, 8299, 8345, 8347, 5005, 5008, 5001] },
    primary: {
      id: 8000,
      name: "Precision",
      icon: "perk-images/Styles/7201_Precision.png",
      runes: [
        rune(8010, "Conqueror", "perk-images/Styles/Precision/Conqueror/Conqueror.png"),
        rune(9111, "Triumph", "perk-images/Styles/Precision/Triumph.png"),
        rune(9104, "Legend: Alacrity", "perk-images/Styles/Precision/LegendAlacrity/LegendAlacrity.png"),
        rune(8299, "Last Stand", "perk-images/Styles/Sorcery/LastStand/LastStand.png"),
      ],
    },
    secondary: {
      id: 8300,
      name: "Inspiration",
      icon: "perk-images/Styles/7203_Whimsy.png",
      runes: [
        rune(8345, "Biscuit Delivery", "perk-images/Styles/Inspiration/BiscuitDelivery/BiscuitDelivery.png"),
        rune(8347, "Cosmic Insight", "perk-images/Styles/Inspiration/CosmicInsight/CosmicInsight.png"),
      ],
    },
    shards: [
      rune(5005, "Attack Speed", "perk-images/StatMods/StatModsAttackSpeedIcon.png"),
      rune(5008, "Adaptive Force", "perk-images/StatMods/StatModsAdaptiveForceIcon.png"),
      rune(5001, "Health Scaling", "perk-images/StatMods/StatModsHealthPlusIcon.png"),
    ],
    summoner_spells: [
      {
        id: 4,
        name: "Flash",
        image: "SummonerFlash.png",
        summary: "Teleports your champion a short distance toward your cursor.",
        cooldown: "300",
      },
      role === "JUNGLE"
        ? {
            id: 11,
            name: "Smite",
            image: "SummonerSmite.png",
            summary: "Deals true damage to a monster or minion.",
            cooldown: "15",
          }
        : {
            id: 14,
            name: "Ignite",
            image: "SummonerDot.png",
            summary: "Sets an enemy champion on fire, dealing true damage over 5 seconds and reducing their healing.",
            cooldown: "180",
          },
    ],
    skill_order: ["Q", "W", "E", "Q", "Q", "R", "Q", "W", "Q", "W", "R", "W", "W", "E", "E", "R", "E", "E"],
    starting_items: [
      { id: 1101, name: "Scorchclaw Pup", gold: 450 },
      { id: 2003, name: "Health Potion", gold: 50 },
    ],
    core_items: [
      { id: 6692, name: "Eclipse", gold: 2900 },
      { id: 3047, name: "Plated Steelcaps", gold: 1200 },
      { id: 3071, name: "Black Cleaver", gold: 3000 },
      { id: 6333, name: "Death's Dance", gold: 3300 },
    ],
  };
}

/**
 * The ban phase of ranked: everyone bans at once; the player and a teammate hover theirs. With
 * `declared`, the player still shows the champion they declared before the bans.
 */
function bans(catalog: Catalog, declared = false): ChampSelect {
  const select = draft(catalog);
  const hovered: Record<number, number> = { 1: id("Viego", catalog), 3: id("Yasuo", catalog) };
  const all = (team: ChampSelect["allies"]) =>
    team.map((p) => ({
      ...p,
      champion: declared && p.is_me ? p.champion : null,
      pick: declared && p.is_me ? ("intent" as const) : ("none" as const),
      acting: "ban" as const,
      banning: hovered[p.cell_id] ?? null,
    }));
  return { ...select, allies: all(select.allies), enemies: all(select.enemies), ally_bans: [], enemy_bans: [] };
}

/** The draft as the player picks: their champion hovered, or with `stage` still to pick or locked in. */
function draft(catalog: Catalog, stage: string | null = null): ChampSelect {
  const p = (cell_id: number, o: Partial<ChampSelect["allies"][number]>) => ({
    cell_id,
    position: null,
    champion: null,
    pick: "none" as const,
    is_me: false,
    acting: null,
    banning: null,
    summoner_spells: null,
    skin: null,
    ...o,
  });
  const c = (slug: string) => id(slug, catalog);
  return {
    phase: "BAN_PICK",
    queue_id: 420,
    allies: [
      p(0, { position: "TOP", champion: c("Darius"), pick: "locked", skin: 15 }),
      p(1, {
        position: "JUNGLE",
        champion: stage === "pick" ? null : c("LeeSin"),
        pick: stage === "pick" ? "none" : stage === "locked" ? "locked" : "hovering",
        is_me: true,
        acting: stage === "locked" ? null : "pick",
        summoner_spells: [4, 11],
        skin: 31,
      }),
      p(2, { position: "MIDDLE", champion: c("Ahri"), pick: "intent" }),
      p(3, { position: "BOTTOM", acting: "pick" }),
      p(4, { position: "UTILITY", champion: c("Thresh"), pick: "intent" }),
    ],
    enemies: [
      p(5, { champion: c("Kindred"), pick: "locked" }),
      p(6, { champion: c("Zed"), pick: "locked" }),
      // A third enemy once the player has locked in, so the clock has both teams to read.
      p(7, stage === "locked" ? { champion: c("Ornn"), pick: "locked" } : {}),
      p(8, {}),
      p(9, {}),
    ],
    ally_bans: [c("Yone"), c("Briar"), c("Smolder")],
    enemy_bans: [c("Viego"), c("Kaisa"), c("Yasuo")],
  };
}

function live(): LivePlayer[] {
  const r = (game_name: string) => ({ game_name, tag_line: "EUW" });
  return [
    { riot_id: r("Fennec"), champion: "LeeSin", position: "JUNGLE", ally: true, is_me: true, skin: 11 },
    { riot_id: r("Hollowpoint"), champion: "Darius", position: "TOP", ally: true, is_me: false, skin: 15 },
    { riot_id: r("Marisol"), champion: "Ahri", position: "MIDDLE", ally: true, is_me: false, skin: 15 },
    { riot_id: r("Tidecaller"), champion: "Jinx", position: "BOTTOM", ally: true, is_me: false, skin: 4 },
    { riot_id: null, champion: "Thresh", position: "UTILITY", ally: true, is_me: false, skin: 0 },
    { riot_id: r("Northwind"), champion: "Kindred", position: "JUNGLE", ally: false, is_me: false, skin: 3 },
    { riot_id: r("Quillon"), champion: "Zed", position: "MIDDLE", ally: false, is_me: false, skin: 0 },
    { riot_id: r("Bramble"), champion: "Ornn", position: "TOP", ally: false, is_me: false, skin: 11 },
    { riot_id: r("Saltmarsh"), champion: "Caitlyn", position: "BOTTOM", ally: false, is_me: false, skin: 28 },
    { riot_id: r("Larkspur"), champion: "Lulu", position: "UTILITY", ally: false, is_me: false, skin: 6 },
  ];
}

function benchmark(role: Role, rank: string, patch: string): Benchmark {
  return {
    champion: 0,
    role,
    patch,
    rank: rank as Benchmark["rank"],
    games: 3200,
    cs: Array.from({ length: 30 }, (_, m) => ({ low: (m + 1) * 5.6, mid: (m + 1) * 6.1, high: (m + 1) * 6.5 })),
    gold: Array.from({ length: 30 }, (_, m) => ({ low: 500 + m * 330, mid: 500 + m * 380, high: 500 + m * 430 })),
    core_item_times: [
      { low: 720, mid: 810, high: 930 },
      { low: 1080, mid: 1200, high: 1380 },
    ],
  };
}

/** The made-up game the preview plays: Lee Sin in the jungle, each moment at its second. */
const GAME_LENGTH = 30 * 60;
const SCRIPT: Moment[] = [
  { kind: "kill", at: 204, victim: "Zed", streak: 1, ace: false },
  { kind: "assist", at: 290, victim: "Kindred" },
  { kind: "objective", at: 358, objective: "voidgrub", ours: true, stolen: false, count: 3 },
  { kind: "objective", at: 520, objective: "cloud_dragon", ours: true, stolen: false, count: 1 },
  { kind: "kill", at: 605, victim: "Caitlyn", streak: 1, ace: false },
  { kind: "kill", at: 609, victim: "Lulu", streak: 2, ace: false },
  { kind: "objective", at: 690, objective: "tower", ours: true, stolen: false, count: 1 },
  { kind: "objective", at: 782, objective: "herald", ours: false, stolen: false, count: 1 },
  { kind: "objective", at: 940, objective: "tower", ours: false, stolen: false, count: 1 },
  { kind: "objective", at: 970, objective: "ocean_dragon", ours: true, stolen: true, count: 1 },
  { kind: "assist", at: 1065, victim: "Ornn" },
  { kind: "kill", at: 1160, victim: "Zed", streak: 1, ace: false },
  { kind: "kill", at: 1162, victim: "Kindred", streak: 2, ace: false },
  { kind: "kill", at: 1164, victim: "Caitlyn", streak: 3, ace: false },
  { kind: "kill", at: 1167, victim: "Lulu", streak: 4, ace: false },
  { kind: "kill", at: 1170, victim: "Ornn", streak: 5, ace: true },
  { kind: "objective", at: 1230, objective: "baron", ours: true, stolen: false, count: 1 },
  { kind: "objective", at: 1260, objective: "inhibitor", ours: true, stolen: false, count: 1 },
  { kind: "objective", at: 1475, objective: "tower", ours: true, stolen: false, count: 1 },
  { kind: "objective", at: 1560, objective: "elder_dragon", ours: false, stolen: false, count: 1 },
];
const DEATHS: Death[] = [
  { at: 432, killer: "Kindred", killer_level: 7, level: 5, enemies: 2, unspent_gold: 640 },
  { at: 860, killer: "Zed", killer_level: 11, level: 9, enemies: 1, unspent_gold: 1450 },
  { at: 1390, killer: null, killer_level: null, level: 14, enemies: 0, unspent_gold: 310 },
];
/** Lee Sin's path, as the mock build gives it, with when each item came. */
const BOUGHT: [Item, number | null][] = [
  [{ id: 6692, name: "Eclipse", gold: 2900 }, 680],
  [{ id: 3047, name: "Plated Steelcaps", gold: 1200 }, 890],
  [{ id: 3071, name: "Black Cleaver", gold: 3000 }, 1300],
  [{ id: 6333, name: "Death's Dance", gold: 3300 }, null],
];
/** Gold still missing for each item while it is next. */
const GOLD_TO_GO: Record<number, number> = { 3047: 0, 3071: 1050, 6333: 1975 };
/** Each item's parts while it is next, as the shop would price them then. */
const NEXT_PARTS: Record<number, NextItem["parts"]> = {
  3047: [
    { item: { id: 1029, name: "Cloth Armor", gold: 300 }, price: 300, affordable: true },
    { item: { id: 1029, name: "Cloth Armor", gold: 300 }, price: 300, affordable: true },
    { item: { id: 1001, name: "Boots", gold: 300 }, price: null, affordable: false },
  ],
  3071: [
    { item: { id: 3044, name: "Phage", gold: 1100 }, price: 750, affordable: true },
    { item: { id: 1037, name: "Pickaxe", gold: 875 }, price: 875, affordable: false },
    { item: { id: 3067, name: "Kindlegem", gold: 800 }, price: null, affordable: false },
  ],
  6333: [
    { item: { id: 1037, name: "Pickaxe", gold: 875 }, price: 875, affordable: true },
    { item: { id: 3133, name: "Caulfield's Warhammer", gold: 1100 }, price: 1100, affordable: false },
    { item: { id: 2019, name: "Steel Sigil", gold: 1100 }, price: null, affordable: false },
  ],
};

/** The made-up game at `at` seconds, as the live screen gets it. `?at=` starts it elsewhere. */
const worn = ({ primary, secondary, shards }: BuildChoice): WornRunes => ({ primary, secondary, shards });

function liveView(at: number): LiveView {
  const t = Math.min(Math.max(0, Math.round(at)), GAME_LENGTH);
  const feed = SCRIPT.filter((m) => m.at <= t);
  const deaths = DEATHS.filter((d) => d.at <= t);
  const kills = feed.filter((m) => m.kind === "kill").length;
  const assists = feed.filter((m) => m.kind === "assist").length;
  const level = Math.min(18, 1 + Math.floor(t / 95));
  const cs = (s: number) => Math.floor((s / 60) * 5.4 + noise(Math.floor(s / 60)) * 3);
  const gold = (s: number) =>
    Math.round(500 + s * 6.4) + 300 * SCRIPT.filter((m) => m.kind === "kill" && m.at <= s).length;
  const minutes = Array.from({ length: Math.floor(t / 60) }, (_, m) => (m + 1) * 60);
  const marks = t >= 60 ? [...minutes, t] : [];
  const mark = benchmark("JUNGLE", "ALL", "");
  const usualAt = (spreads: Spread[], s: number) => {
    const minute = s / 60;
    const before = spreads[Math.floor(minute) - 1];
    const after = spreads[Math.floor(minute)] ?? before;
    if (!before || !after) return null;
    const f = minute % 1;
    const mix = (k: keyof Spread) => before[k] + (after[k] - before[k]) * f;
    return { low: mix("low"), mid: mix("mid"), high: mix("high") };
  };
  const track = (value: (s: number) => number, spreads: Spread[]): LiveTrack => {
    const usual = usualAt(spreads, t);
    const now = value(t);
    return {
      you: marks.map((s) => ({ at: s, value: value(s) })),
      usual: marks.flatMap((s) => {
        const u = usualAt(spreads, s);
        return u ? [{ at: s, value: Math.round(u.mid) }] : [];
      }),
      standing: t < 180 || !usual ? null : now > usual.high ? "ahead" : now < usual.low ? "behind" : "even",
    };
  };
  const dead = deaths.findLast((d) => t < d.at + 10 + d.level * 2);
  const path = BOUGHT.map(([item, got]) => ({
    item,
    owned: got !== null && got <= t,
    at: got !== null && got <= t ? got : null,
  }));
  const next = path.find((s) => !s.owned);
  return {
    at: t,
    respawn: dead ? dead.at + 10 + dead.level * 2 - t : null,
    score: {
      level,
      kills,
      deaths: deaths.length,
      assists,
      cs: cs(t),
      vision: Math.floor((t / 60) * 0.9),
      gold: gold(t),
    },
    pace: { cs: track(cs, mark.cs), gold: track(gold, mark.gold) },
    feed,
    built: path.flatMap((s) => (s.at === null ? [] : [{ at: s.at, item: s.item }])),
    deaths,
    badges: t >= 1170 ? [{ id: "penta", title: "Penta", description: "A pentakill" }] : [],
    path,
    next: next ? { gold: GOLD_TO_GO[next.item.id] ?? 0, parts: NEXT_PARTS[next.item.id] ?? [] } : null,
    // The player took the build's second page into the game, not its main one.
    runes: worn(build("JUNGLE").alternatives[0] ?? build("JUNGLE")),
    // Their five grow tougher as the game runs, so each item lands on more armor.
    against: {
      armor: Math.round(38 + t / 30),
      magic_resist: Math.round(32 + t / 60),
      options: path
        .filter((s) => !s.owned)
        .slice(0, 4)
        .map((s, i) => {
          const landed = 90 + t / 20;
          return {
            item: s.item,
            effect: {
              // Lee Sin's abilities and attacks, as they land on that armor.
              physical_dealt: i % 2 === 0 ? { before: landed, after: landed * (1.14 + i * 0.03) } : null,
              magic_dealt: null,
              physical_taken: i % 2 === 1 ? { before: 420, after: 420 * 0.86 } : null,
              magic_taken: i === 3 ? { before: 310, after: 310 * 0.8 } : null,
              health: i % 2 === 1 ? { before: 1_400 + t, after: 1_850 + t } : null,
            },
          };
        }),
    },
  };
}

function profile(riotId: string, catalog: Catalog, now: number): ProfileView {
  const [game_name = "Fennec", tag_line = "EUW"] = riotId.split("#");
  return {
    mocked: true,
    riot_id: { game_name, tag_line },
    region: "EUW1",
    level: 287,
    profile_icon: 5367,
    ranked: [{ queue: "RANKED_SOLO_5x5", tier: "EMERALD", division: 2, league_points: 64, wins: 88, losses: 79 }],
    matches: games(now, false).map((g, i) => ({
      id: `EUW1_${g.game_id}`,
      queue_id: 420,
      started_at: g.ended_at - g.seconds * 1000,
      duration_seconds: g.seconds,
      champion: id(g.champion, catalog),
      role: g.role,
      win: g.won ?? false,
      remake: false,
      kills: Math.round(noise(i) * 12),
      deaths: g.deaths.length,
      assists: Math.round(noise(i + 1) * 14),
      creep_score: g.cs[g.cs.length - 1] ?? 0,
      items: [
        { id: 6692, name: "Eclipse", gold: 2900 },
        { id: 3047, name: "Plated Steelcaps", gold: 1200 },
      ],
      trinket: { id: 3340, name: "Stealth Ward", gold: 0 },
      summoner_spells: [FLASH, ROLE_SPELL[g.role ?? "MIDDLE"]],
    })),
  };
}

/** Games the player played without Crit open, each some time after the recent recorded game it follows. */
const UNRECORDED: { follows: number; champion: string; role: Role; queue: number; won: boolean; remake?: true }[] = [
  { follows: 0, champion: "Kindred", role: "JUNGLE", queue: 420, won: true },
  { follows: 1, champion: "Ahri", role: "MIDDLE", queue: 440, won: false },
  { follows: 3, champion: "Syndra", role: "MIDDLE", queue: 420, won: true },
  { follows: 4, champion: "LeeSin", role: "JUNGLE", queue: 420, won: false, remake: true },
  { follows: 6, champion: "Viego", role: "JUNGLE", queue: 420, won: false },
  { follows: 8, champion: "Graves", role: "JUNGLE", queue: 440, won: true },
  { follows: 9, champion: "Sylas", role: "MIDDLE", queue: 420, won: true },
];

/** Riot's record of the games the player played without Crit open. */
function unrecorded(catalog: Catalog, now: number): MatchView[] {
  const recent = games(now, false);
  return UNRECORDED.flatMap((u, n) => {
    const follows = recent[u.follows];
    if (!follows) return [];
    const seconds = u.remake ? 200 : 1500 + Math.round(noise(n + 70) * 800);
    const minutes = seconds / 60;
    const ended = follows.ended_at - 70 * 60_000;
    return [
      {
        id: `EUW1_${7_450_000_000 + n}`,
        queue_id: u.queue,
        started_at: ended - seconds * 1000,
        duration_seconds: seconds,
        champion: id(u.champion, catalog),
        role: u.role,
        win: u.won,
        remake: u.remake ?? false,
        kills: u.remake ? 0 : Math.round(noise(n + 71) * 11),
        deaths: u.remake ? 0 : Math.round(noise(n + 72) * 8),
        assists: u.remake ? 0 : Math.round(noise(n + 73) * 13),
        creep_score: Math.round(minutes * (u.role === "JUNGLE" ? 5.6 : 6.8)),
        items: u.remake ? [] : DETAIL_ITEMS.slice(n % 4, (n % 4) + 2 + Math.round(minutes / 12)),
        trinket: { id: 3340, name: "Stealth Ward", gold: 0 },
        summoner_spells: [FLASH, ROLE_SPELL[u.role]],
      },
    ];
  });
}

/**
 * The client's match history: its page of the player's latest games, the ones Crit recorded and the
 * ones it did not, as Riot's record of them reads.
 */
const clientHistory = (catalog: Catalog, now: number): MatchView[] =>
  [...profile("Fennec#EUW", catalog, now).matches, ...unrecorded(catalog, now)]
    .sort((a, b) => b.started_at - a.started_at)
    .slice(0, 20);

const DETAIL_ITEMS = [
  { id: 6692, name: "Eclipse", gold: 2900 },
  { id: 3071, name: "Black Cleaver", gold: 3000 },
  { id: 6333, name: "Death's Dance", gold: 3300 },
  { id: 3089, name: "Rabadon's Deathcap", gold: 3500 },
  { id: 6655, name: "Luden's Echo", gold: 2850 },
  { id: 3031, name: "Infinity Edge", gold: 3450 },
  { id: 3157, name: "Zhonya's Hourglass", gold: 3250 },
  { id: 3047, name: "Plated Steelcaps", gold: 1200 },
];
const FLASH = {
  id: 4,
  name: "Flash",
  image: "SummonerFlash.png",
  summary: "Teleports your champion a short distance toward your cursor.",
  cooldown: "300",
};
const ROLE_SPELL: Record<Role, SummonerSpell> = {
  TOP: {
    id: 12,
    name: "Teleport",
    image: "SummonerTeleport.png",
    summary: "After channeling, teleports your champion to an allied tower, minion or ward.",
    cooldown: "300",
  },
  JUNGLE: {
    id: 11,
    name: "Smite",
    image: "SummonerSmite.png",
    summary: "Deals true damage to a monster or minion.",
    cooldown: "15",
  },
  MIDDLE: {
    id: 14,
    name: "Ignite",
    image: "SummonerDot.png",
    summary: "Sets an enemy champion on fire, dealing true damage over 5 seconds and reducing their healing.",
    cooldown: "180",
  },
  BOTTOM: {
    id: 7,
    name: "Heal",
    image: "SummonerHeal.png",
    summary: "Restores health and grants move speed to you and an allied champion.",
    cooldown: "240",
  },
  UTILITY: {
    id: 3,
    name: "Exhaust",
    image: "SummonerExhaust.png",
    summary: "Slows an enemy champion and reduces their damage.",
    cooldown: "240",
  },
};
/** Made-up names for the other nine players of a game. */
const DETAIL_NAMES = [
  "Bramble",
  "Saltmarsh",
  "Larkspur",
  "Thornfield",
  "Ashgrove",
  "Quillon",
  "Marrowby",
  "Fennick",
  "Driftwood",
];

/**
 * Both teams of one of the preview profile's games, or one the player played without Crit open: the
 * player's own line and nine made-up players.
 */
function matchDetail(riotId: string, matchId: string, catalog: Catalog, now: number): MatchDetailView | null {
  const owner = profile(riotId, catalog, now);
  const all = [...owner.matches, ...unrecorded(catalog, now)];
  const n = all.findIndex((m) => m.id === matchId);
  const m = all[n];
  if (!m) return null;
  const minutes = m.duration_seconds / 60;
  const ours = n % 2;
  let made = 0;
  const player = (role: Role): PlayerView => {
    const k = made++;
    const seed = n * 10 + k;
    const kills = Math.round(noise(seed) * 11);
    const items = Array.from({ length: 2 + Math.round(noise(seed + 1) * 4) }, (_, i) => i).flatMap(
      (i) => DETAIL_ITEMS[(seed + i * 3) % DETAIL_ITEMS.length] ?? [],
    );
    return {
      owner: false,
      riot_id: { game_name: DETAIL_NAMES[k] ?? "Bramble", tag_line: "EUW" },
      champion: catalog.champions[(n * 13 + k * 17) % catalog.champions.length]?.id ?? 0,
      skin: null,
      role,
      champion_level: Math.min(18, Math.round(7 + minutes / 5 + noise(seed + 2) * 3)),
      kills,
      deaths: Math.round(noise(seed + 3) * 9),
      assists: Math.round(noise(seed + 4) * 15),
      creep_score: Math.round(minutes * ((role === "UTILITY" ? 1 : role === "JUNGLE" ? 5 : 6) + noise(seed + 6) * 2)),
      gold: Math.round(minutes * 390 + kills * 300),
      damage: Math.round(minutes * (500 + noise(seed + 5) * 700)),
      damage_taken: Math.round(minutes * (550 + noise(seed + 8) * 500)),
      damage_turrets: Math.round(minutes * (60 + noise(seed + 9) * 220)),
      damage_objectives: Math.round(minutes * (150 + noise(seed + 10) * 500)),
      vision: Math.round(minutes * (role === "UTILITY" ? 2.1 : role === "JUNGLE" ? 1.2 : 0.7) + noise(seed + 9) * 8),
      wards_placed: Math.round(minutes * (role === "UTILITY" ? 0.8 : 0.3) + noise(seed + 10) * 4),
      wards_killed: Math.round(minutes * (role === "UTILITY" ? 0.25 : 0.1) + noise(seed + 11) * 3),
      items,
      trinket: { id: 3340, name: "Stealth Ward", gold: 0 },
      summoner_spells: [
        {
          id: 4,
          name: "Flash",
          image: "SummonerFlash.png",
          summary: "Teleports your champion a short distance toward your cursor.",
          cooldown: "300",
        },
        ROLE_SPELL[role],
      ],
    };
  };
  const team = (side: number) => ({
    win: side === ours ? m.win : !m.win,
    players: ROLES.map((role) =>
      side === ours && role === m.role
        ? {
            ...player(role),
            owner: true,
            riot_id: owner.riot_id,
            champion: m.champion,
            kills: m.kills,
            deaths: m.deaths,
            assists: m.assists,
            creep_score: m.creep_score,
            items: m.items,
            trinket: m.trinket,
            summoner_spells: m.summoner_spells,
          }
        : player(role),
    ),
  });
  return {
    id: m.id,
    queue_id: m.queue_id,
    started_at: m.started_at,
    duration_seconds: m.duration_seconds,
    teams: [team(0), team(1)],
  };
}

/**
 * The scoreboard one of the player's recent games showed at its end: the same teams as Riot's
 * record of it, the player in the skin they wore. Every fourth game the client never showed its
 * end-of-game stats, so the scoreboard is the live game's last, without gold, damage or spells.
 * Older games were recorded before Crit kept scoreboards.
 */
function recordedTeams(r: GameRecord, catalog: Catalog, now: number): Teams | null {
  const detail = matchDetail("Fennec#EUW", `EUW1_${r.game_id}`, catalog, now);
  if (!detail) return null;
  const live = (r.game_id ?? 0) % 4 === 3;
  const side = (team: Teams[number]) => ({
    win: team.win,
    players: team.players.map((p) => ({
      ...p,
      skin: p.owner ? r.skin : null,
      ...(live
        ? {
            gold: null,
            damage: null,
            damage_taken: null,
            damage_turrets: null,
            damage_objectives: null,
            wards_placed: null,
            wards_killed: null,
            summoner_spells: [],
          }
        : {}),
    })),
  });
  return [side(detail.teams[0]), side(detail.teams[1])];
}

/** A scoreboard as the player's record keeps it, by ids. */
function kept(teams: Teams, catalog: Catalog): [ScoreTeam, ScoreTeam] {
  const side = (team: Teams[number]): ScoreTeam => ({
    won: team.win,
    players: team.players.map((p) => {
      const [one, two] = p.summoner_spells;
      return {
        riot_id: p.riot_id,
        champion: championById(catalog, p.champion)?.slug ?? "",
        role: p.role,
        level: p.champion_level,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        cs: p.creep_score,
        gold: p.gold,
        damage: p.damage,
        damage_taken: p.damage_taken,
        damage_turrets: p.damage_turrets,
        damage_objectives: p.damage_objectives,
        vision: p.vision,
        wards_placed: p.wards_placed,
        wards_killed: p.wards_killed,
        items: [...Array.from({ length: 6 }, (_, i) => p.items[i]?.id ?? 0), p.trinket?.id ?? 0],
        spells: one && two ? [one.id, two.id] : null,
        skin: p.skin,
        me: p.owner,
      };
    }),
  });
  return [side(teams[0]), side(teams[1])];
}

/** The patch before `patch`: `16.23` before `16.24`, `15.24` before `16.1`. */
const patchBefore = (patch: string) => {
  const [major = 16, minor = 1] = patch.split(".").map(Number);
  return minor > 1 ? `${major}.${minor - 1}` : `${major - 1}.24`;
};

function notes(catalog: Catalog, patch: string): PatchNotes {
  const c = (slug: string) => championBySlug(catalog, slug);
  const entry = (slug: string, changes: PatchNotes["champions"][number]["changes"]) => {
    const ch = c(slug);
    return { id: ch?.id ?? 0, slug, name: ch?.name ?? slug, new: false, changes };
  };
  const earlier = [patchBefore(patch)];
  while (earlier.length < 10) earlier.push(patchBefore(earlier.at(-1) ?? patch));
  if (patch !== catalog.patch) {
    // An older patch: a handful of champions, picked by the patch number.
    const seed = Number(patch.replace(".", ""));
    const picked = catalog.champions.filter((_, i) => noise(seed + i) > 0.93).slice(0, 7);
    return {
      from: patchBefore(patch),
      to: patch,
      earlier,
      champions: picked.map((ch, i) => {
        const up = noise(seed * 3 + i) > 0.5;
        const base = 20 + Math.round(noise(seed + i * 7) * 40);
        return entry(ch.slug, [
          {
            what: "Base armor",
            before: String(base),
            after: String(base + (up ? 2 : -2)),
            verdict: up ? "buff" : "nerf",
          },
        ]);
      }),
      items: [],
    };
  }
  return {
    from: patchBefore(patch),
    to: patch,
    earlier,
    champions: [
      entry("LeeSin", [{ what: "Q cooldown", before: "11/10/9/8/7", after: "10/9/8/7/6", verdict: "buff" }]),
      entry("Ahri", [
        { what: "Base attack damage", before: "53", after: "51", verdict: "nerf" },
        // Ability damage comes from the stats server, which reads the game's own files.
        { what: "W damage per 100 ability power", before: "30", after: "25", verdict: "nerf" },
      ]),
      entry("Zed", [{ what: "E cost", before: "50", after: "40", verdict: "buff" }]),
      entry("Jinx", [{ what: "Base armor", before: "26", after: "28", verdict: "buff" }]),
    ],
    items: [
      {
        id: 6692,
        name: "Eclipse",
        new: false,
        changes: [{ what: "Cost", before: "2800", after: "2900", verdict: "nerf" }],
      },
    ],
  };
}

export async function installPreview() {
  const params = new URLSearchParams(location.search);
  let phase = (params.get("phase") ?? "home") as Phase;
  let gameAt = Number(params.get("at") ?? 900);
  const now = Date.now();
  const { catalog } = await loadCatalog();
  // The Crit server answers, with stats, boards and the games put on them, unless `?online=0`.
  const online = params.get("online") !== "0";
  let closed = params.get("client") === "closed";
  const loading = params.get("phase") === "loading";
  let prefs: Prefs = DEFAULT_PREFS;
  const duels = mockDuels(params.get("duel"), () => Date.now());
  const withTeams = (records: GameRecord[]) =>
    records.map((r) => {
      const teams = recordedTeams(r, catalog, now);
      return { ...r, teams: teams && kept(teams, catalog) };
    });
  // The session the Play button reads: steady after a win, tilted after two losses, tired five
  // games in; cold and warm before and after the first game of a player whose first games go worse.
  const form = params.get("form") ?? "";
  const older = history(now);
  let records = withTeams([...games(now, phase === "after"), ...older]);
  if (form === "cold" || form === "warm") records = coldStarts(records);
  const played: Record<string, boolean[]> = {
    steady: [true],
    warm: [true],
    tilted: [false, false],
    tired: [true, false, true, true],
  };
  if (played[form]) records = inSession(records, now, played[form]);
  let goals: GoalSummary = {
    goal: { kind: "cs_at_ten", target: 70 },
    // Met in the last three games, so the dots agree with the streak.
    results: [false, true, false, true, true, false, false, true, true, true].map((met, i) => ({
      goal: { kind: "cs_at_ten", target: 70 },
      value: met ? 71 + (i % 5) : 58 + i,
      met,
    })),
    streak: 3,
  };
  const me: Me = {
    puuid: DUEL_ME.puuid,
    riot_id: { game_name: "Fennec", tag_line: "EUW" },
    level: 287,
    profile_icon: 5367,
    solo: { tier: "EMERALD", division: 2, league_points: 64, wins: 88, losses: 79 },
  };

  mockWindows(params.get("window") ?? "main");
  mockIPC(
    async (cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>;
      switch (cmd) {
        case "catalog":
          return catalog;
        case "stats":
          return { mocked: !online, snapshot: snapshot(catalog, String(a.rank)) };
        case "champion": {
          const slug = String(a.slug);
          const d = await fetch(`${DDRAGON}/cdn/${catalog.version}/data/en_US/champion/${slug}.json`).then((r) =>
            r.json(),
          );
          const c = d.data[slug];
          // As the app reads Data Dragon text: line breaks kept, other markup dropped.
          const plain = (markup: string) => markup.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "");
          const detail: ChampionDetail = {
            id: Number(c.key),
            slug,
            name: c.name,
            title: c.title,
            tags: c.tags,
            blurb: c.blurb,
            resource: c.partype,
            passive: { name: c.passive.name, description: plain(c.passive.description), image: c.passive.image.full },
            spells: c.spells.map((s: Record<string, unknown>, i: number) => ({
              key: "QWER"[i],
              name: s.name,
              description: plain(s.description as string),
              cooldown: s.cooldownBurn,
              cost: s.costBurn,
              range: s.rangeBurn,
              image: (s.image as { full: string }).full,
            })),
          };
          return detail;
        }
        case "build":
          return described(build(a.role as Role), catalog.version);
        case "benchmark":
          return benchmark(a.role as Role, String(a.rank), catalog.patch);
        case "matchups":
          return (a.champions as number[]).map((champion) => ({
            champion,
            role: a.role,
            patch: catalog.patch,
            rank: a.rank,
            opponents: catalog.champions.map((o) => {
              const n = Math.round(80 + noise(o.id + champion) * 600);
              return { opponent: o.id, games: n, wins: Math.round(n * (0.44 + noise(o.id * champion) * 0.12)) };
            }),
            // Every champion has a record with and against every other, in any lane.
            ...Object.fromEntries(
              (["allies", "enemies"] as const).map((side, salt) => [
                side,
                catalog.champions
                  .filter((o) => o.id !== champion)
                  .map((o) => {
                    const n = Math.round(60 + noise(o.id * 3 + champion + salt) * 900);
                    const rate = 0.44 + noise(o.id * champion + 17 * (salt + 1)) * 0.12;
                    return { champion: o.id, games: n, wins: Math.round(n * rate) };
                  }),
              ]),
            ),
          }));
        case "my_champions":
          return POOL.map((s) => id(s, catalog));
        case "my_bans":
          return ["Zed", "Yasuo", "Zed"].map((s) => id(s, catalog));
        case "hover_champion":
          return false;
        case "me":
          return closed ? { ...me, seen_at: Date.now() - 2 * 3_600_000 } : me;
        case "profile":
          return profile(String(a.riotId), catalog, now);
        case "match_detail":
          return matchDetail(String(a.riotId), String(a.matchId), catalog, now);
        case "items":
          return loadItems(catalog.version);
        case "patch_notes":
          return notes(catalog, typeof a.patch === "string" ? a.patch : catalog.patch);
        case "patch_calls": {
          // The stats server sizes calls from earlier patches; here every numeric change gets one.
          if (!online) return null;
          const patch = notes(catalog, typeof a.patch === "string" ? a.patch : catalog.patch);
          const changed = patch.champions.filter((c) => c.changes.some((change) => change.before !== null));
          return {
            from: patch.from,
            to: patch.to,
            champions: changed.map((c, i) => {
              const up = c.changes.every((change) => change.verdict !== "nerf");
              const predicted = (up ? 1 : -1) * (0.4 + noise(c.id) * 1.6);
              const before = 48 + noise(c.id * 13) * 5;
              const games = Math.round(400 + noise(c.id * 17) * 3000);
              const now = before + predicted + (noise(c.id * 19) - 0.5) * 1.4;
              return {
                id: c.id,
                slug: c.slug,
                name: c.name,
                role: MAIN_ROLE[championById(catalog, c.id)?.tags[0] ?? ""] ?? "TOP",
                before: { games: games * 4, rate: before },
                direction: up ? "up" : "down",
                predicted,
                now: i % 3 === 2 ? null : { games, rate: now },
                // What the games leave to chance, with 0.3 points of the patch's own drift.
                margin: i % 3 === 2 ? null : Math.hypot(100 * Math.sqrt(0.25 * (1 / (games * 4) + 1 / games)), 0.3),
                // Early days swing wide, then settle on the patch's win rate.
                track:
                  i % 3 === 2
                    ? []
                    : [1, 2, 3, 4, 5, 6].map((day) => ({
                        day,
                        games: Math.round((games * day) / 6),
                        rate: now + ((noise(c.id * 23 + day) - 0.5) * 6) / day ** 1.5,
                      })),
              };
            }),
            record: [
              { patch: patch.from, calls: 14, right: 11 },
              { patch: patchBefore(patch.from), calls: 9, right: 6 },
            ],
            miss: 0.6,
          };
        }
        case "champ_select":
          // `?phase=loading`: champion select as it ended, then the game loading.
          if (loading) return draft(catalog, "locked");
          if (phase !== "draft") return null;
          {
            const stage = params.get("stage");
            if (stage === "bans" || stage === "declared") return bans(catalog, stage === "declared");
            return draft(catalog, stage);
          }
        case "live_view":
          return phase === "game" ? liveView(gameAt) : null;
        case "live_game":
          return phase === "game" ? live() : null;
        case "games":
          return records;
        // The client answers with or without the Crit server.
        case "match_history":
          return clientHistory(catalog, now);
        case "history_teams":
          return matchDetail("Fennec#EUW", String(a.matchId), catalog, now)?.teams ?? null;
        case "recorded_teams": {
          const r = records.find((g) => g.ended_at === a.endedAt);
          return r?.teams ? recordedTeams(r, catalog, now) : null;
        }
        case "timelines":
          // Riot's timelines come through the Crit server.
          return online
            ? { available: true, games: timelines(catalog, records), missing: 1 }
            : { available: false, games: [], missing: 0 };
        case "duel_view":
          return duels.view();
        case "duel_answer":
          duels.answer(String(a.id), String(a.answer));
          return null;
        case "duel_challenge":
          duels.challenge(a.terms as DuelTerms);
          return null;
        case "duel_queue":
          duels.queue(Boolean(a.wait));
          return null;
        case "duel_season":
          return duels.standings();
        case "duel_join":
          return duels.join();
        case "duel_target":
          return {
            player: RIVAL,
            champion: 238,
            mine: 64,
            presence: { on_crit: true, online: true, record: { wins: 2, losses: 1 } },
          };
        case "duel_runes":
          return [8112, 8139, 8138, 8135, 8226, 8210, 5008, 5008, 5011];
        case "groups":
          return groups(catalog, now, groupNames);
        case "name_group":
          groupNames.set(String(a.key), String(a.name).trim());
          return null;
        case "settings":
          return prefs;
        case "set_settings":
          prefs = a.prefs as Prefs;
          return prefs;
        case "reset_overlay":
          return null;
        case "goals":
          return goals;
        case "set_goal":
          goals = { ...goals, goal: a.goal as GoalSummary["goal"] };
          return goals;
        case "queue_phase":
          return closed ? null : (params.get("queue") ?? (phase === "game" || loading ? "in_game" : "idle"));
        case "open_league":
          // The client takes a while to start, as League's does.
          setTimeout(() => {
            closed = false;
          }, 6000);
          return null;
        case "play":
          return "searching";
        case "stop_queue":
        case "set_note":
        case "sign_out":
          return null;
        case "account":
          return null;
        case "sign_in":
          return { puuid: "puuid-me", riot_id: me.riot_id };
        case "check_update":
          return null;
        case "watch_moment":
          return "watching";
        case "make_clips": {
          const made = [
            `C:\\Users\\you\\Videos\\Crit\\${a.gameId}-1.webm`,
            `C:\\Users\\you\\Videos\\Crit\\${a.gameId}-2.webm`,
          ];
          (a.onStep as Channel<ReplayStep>).onmessage({ step: "filming", made, total: made.length });
          return "watching";
        }
        case "submit_game":
          return online ? { kind: "placed", boards: boards("JUNGLE", catalog).slice(0, 2) } : { kind: "no_server" };
        case "boards":
          return online ? boards(a.role as Role, catalog) : [];
        case "badge_boards":
          return online ? badgeBoards() : [];
        case "badge_rarity":
          return online ? badgeRarity() : [];
        case "plugin:event|listen":
        case "plugin:event|unlisten":
          return 0;
        default:
          console.warn(`preview: no mock for ${cmd}`, a);
          return null;
      }
    },
    { shouldMockEvents: true },
  );

  // The made-up game runs on, `?speed=` game seconds each second, while the client is in it.
  const speed = Number(params.get("speed") ?? 1);
  setInterval(() => {
    if (phase !== "game") return;
    gameAt += speed;
    void emit("live-view", liveView(gameAt));
  }, 1000);

  const setPhase = async (next: Phase) => {
    phase = next;
    if (next === "after") records = withTeams([...games(Date.now(), true), ...older]);
    await emit("champ-select", next === "draft" ? draft(catalog) : null);
    await emit("live-game", next === "game" ? live() : null);
    await emit("live-view", next === "game" ? liveView(gameAt) : null);
    if (next === "after") await emit("games", null);
  };
  (window as unknown as { crit: unknown }).crit = { phase: setPhase };
  if (loading) setTimeout(() => void emit("champ-select", null), 500);

  if (phase === "draft" && params.get("stage") === "banned") {
    setTimeout(() => {
      const select = draft(catalog);
      const mine = select.allies.find((p) => p.is_me)?.champion;
      void emit("champ-select", { ...select, enemy_bans: [...select.enemy_bans, ...(mine ? [mine] : [])] });
    }, 3000);
  }

  // `?window=overlay-pace`, `-lane`, `-jungle`, `-build`, `-death` or `-spikes`: one widget of the overlay.
  if (params.get("window")?.startsWith("overlay-")) {
    const item = (id: number, name: string, owned: boolean) => ({ item: { id, name, gold: 0 }, owned });
    const camp = Number(params.get("camp") ?? 6);
    // `?dead=1` shows the player dead: killed by the enemy jungler two levels up, with two enemies on
    // them and gold unspent, and a focus goal about deaths.
    const dead = params.get("dead") === "1";
    const level = dead ? 6 : 5;
    setTimeout(
      () =>
        void emit("overlay", {
          version: catalog.version,
          champion: "LeeSin",
          role: "JUNGLE",
          // 3:33, ten seconds after the first clear: the first camp is back in 40 seconds.
          time: 213,
          cs: 21,
          cs_per_minute: 5.8,
          next_skill: { ability: "Q", now: true },
          skill_order: ["Q", "W", "E", "Q", "Q", "R", "Q", "W", "Q", "W", "R", "W", "W", "E", "E", "R", "E", "E"],
          items: [
            item(6692, "Eclipse", true),
            item(3047, "Plated Steelcaps", true),
            item(3071, "Black Cleaver", false),
            item(6333, "Death's Dance", false),
          ],
          // Black Cleaver, holding a Long Sword and the Kindlegem, with 800 gold in hand.
          next_item: {
            gold: 1050,
            parts: [
              { item: { id: 3044, name: "Phage", gold: 1100 }, price: 750, affordable: true },
              { item: { id: 1037, name: "Pickaxe", gold: 875 }, price: 875, affordable: false },
              { item: { id: 3067, name: "Kindlegem", gold: 800 }, price: null, affordable: false },
            ],
          },
          goal: dead
            ? { goal: { kind: "deaths", max: 4 }, value: 3, pace: null, state: "on_track" }
            : { goal: { kind: "cs_at_ten", target: 70 }, value: 50, pace: 68, state: "behind" },
          pace: { cs: 50, typical: { low: 52, mid: 57.6, high: 63 }, standing: "behind" },
          level,
          vision: { score: 9, usual: { typical: { low: 8, mid: 11.4, high: 14 }, standing: "even" } },
          // The enemy jungler a level up; Kraken Slayer just finished and their ultimate just come.
          opponent: { champion: "Kindred", level: level + (dead ? 2 : 1), cs: null },
          spikes: [
            { kind: "item", champion: "Kindred", item: { id: 6672, name: "Kraken Slayer", gold: 3000 } },
            { kind: "ultimate", champion: "Kindred", level: 6 },
          ],
          dead: dead
            ? {
                respawn: 23.7,
                death: { at: 754, killer: "Kindred", killer_level: 8, level: 6, enemies: 2, unspent_gold: 1450 },
                killer: "Kindred",
              }
            : null,
          // `?camp=0` to `?camp=5` shows the first clear running; by default it is done, at 3:23.4,
          // and its camps' respawns show, as they do from eight seconds after the sixth camp.
          ...(camp < 6
            ? {
                clear: {
                  camp,
                  at: [91, 118, 145, 169.4, 190.7][camp - 1] ?? 0,
                  best: camp ? 168.9 : null,
                  goal: 205.1,
                  over: false,
                },
                respawns: [],
              }
            : {
                clear: { camp: 6, at: 203.4, best: 205.1, goal: 205.1, over: true },
                respawns: [
                  { at: 253, buff: false },
                  { at: 280, buff: false },
                  { at: 304, buff: false },
                  { at: 338, buff: false },
                  { at: 391, buff: true },
                  { at: 490, buff: true },
                ],
              }),
        }),
      300,
    );
    // Holding Tab in the preview holds the overlay forward, as in game.
    for (const [type, down] of [
      ["keydown", true],
      ["keyup", false],
    ] as const) {
      window.addEventListener(type, (event) => {
        if (event.key !== "Tab") return;
        event.preventDefault();
        void emit("overlay-held", down);
      });
    }
  }
  void ROLES;
}

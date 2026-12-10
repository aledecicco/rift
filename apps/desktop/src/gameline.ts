import type {
  Badge,
  Catalog,
  GameRecord,
  Item,
  MatchView,
  OwnGame,
  PlayerTimeline,
  ProfileView,
  Region,
  Role,
  SummonerSpell,
} from "./types";

/**
 * One game as every list in Rift shows it, from the player's own record or a profile's history.
 * A number Rift does not know for the game is null, and its row leaves it out.
 */
export interface GameLine {
  /** Riot's record of the game, which holds both teams; null when the client could not say which game it was. */
  match: { region: Region; id: string } | null;
  /** Data Dragon id; null for a champion this patch does not have. */
  champion: string | null;
  /** The skin the player wore, by Data Dragon skin number; null for the default, as in every profile's games. */
  skin: number | null;
  role: Role | null;
  /** Champion level at the end. */
  level: number | null;
  /** Null when the game's end was not seen. */
  won: boolean | null;
  /** Ended early without counting, as after an AFK at the start. */
  remake: boolean;
  queue: number | null;
  kills: number | null;
  deaths: number;
  assists: number | null;
  cs: number | null;
  seconds: number;
  /** Unix time in milliseconds. */
  endedAt: number;
  /** The six slots in order, empty slots left out; null when not known. */
  items: Item[] | null;
  trinket: Item | null;
  spells: SummonerSpell[];
  badges: Badge[];
  /** The player's own record of the game, which carries its review; null for a game they did not record. */
  record: GameRecord | null;
}

/** What Rift knows of the player's own games: their records, and from the Rift server their timelines and profile. */
export interface Own {
  records: GameRecord[];
  timelines: OwnGame[];
  /** The player's profile history; empty without the server. */
  matches: MatchView[];
}

/** A recorded game's match-v5 id, `EUW1_7400000001`, when the client said which game it was. */
export const matchOf = (r: GameRecord): GameLine["match"] =>
  r.game_id !== null && r.player ? { region: r.player.region, id: `${r.player.region}_${r.game_id}` } : null;

const slugOf = (catalog: Catalog, id: number) => catalog.champions.find((c) => c.id === id)?.slug ?? null;

/** A game from a profile's history. */
export function matchLine(m: MatchView, region: Region, catalog: Catalog): GameLine {
  return {
    match: { region, id: m.id },
    champion: slugOf(catalog, m.champion),
    skin: null,
    role: m.role,
    level: null,
    won: m.win,
    remake: m.remake,
    queue: m.queue_id,
    kills: m.kills,
    deaths: m.deaths,
    assists: m.assists,
    cs: m.creep_score,
    seconds: m.duration_seconds,
    endedAt: m.started_at + m.duration_seconds * 1000,
    items: m.items,
    trinket: m.trinket,
    spells: m.summoner_spells,
    badges: [],
    record: null,
  };
}

/**
 * One of the player's recorded games. Riot's numbers from their profile win where the profile has the
 * game; else the game's own scoreboard at its end gives the score, or its timeline the takedowns.
 * The badges are Riot's from the timeline, else the few the game itself proved.
 */
export function recordLine(
  r: GameRecord,
  timeline: PlayerTimeline | null,
  match: MatchView | null,
  catalog: Catalog,
): GameLine {
  const count = (kind: "kill" | "assist") => timeline?.events.filter((e) => e.kind === kind).length ?? null;
  const mine = r.teams?.flatMap((t) => t.players).find((p) => p.me) ?? null;
  const known = {
    skin: r.skin,
    level: mine?.level ?? timeline?.me.at(-1)?.level ?? null,
    badges: timeline?.badges ?? r.badges ?? [],
    record: r,
    endedAt: r.ended_at,
  };
  if (match && r.player) return { ...matchLine(match, r.player.region, catalog), ...known, champion: r.champion };
  return {
    match: matchOf(r),
    champion: r.champion,
    role: r.role,
    won: r.won,
    remake: false,
    queue: null,
    kills: mine?.kills ?? count("kill"),
    deaths: mine?.deaths ?? r.deaths.length,
    assists: mine?.assists ?? count("assist"),
    cs: mine?.cs ?? r.cs.at(-1) ?? null,
    seconds: r.seconds,
    items: null,
    trinket: null,
    spells: [],
    ...known,
  };
}

/** The player's recorded games, newest first, each filled in from what the Rift server knows of it. */
export function ownLines(own: Own, catalog: Catalog): GameLine[] {
  const timelines = new Map(own.timelines.map((g) => [g.ended_at, g.timeline]));
  const matches = new Map(own.matches.map((m) => [m.id, m]));
  return own.records.map((r) =>
    recordLine(r, timelines.get(r.ended_at) ?? null, matches.get(matchOf(r)?.id ?? "") ?? null, catalog),
  );
}

/**
 * A profile's history. On the player's own profile it is the same games the Games page lists:
 * every game they recorded, each with its record and review, then the games Riot holds that Rift
 * did not record. A made-up history (no stats server) says nothing about their real games, so it
 * adds none.
 */
export function profileLines(profile: ProfileView, catalog: Catalog, own?: Own): GameLine[] {
  if (!own) return profile.matches.map((m) => matchLine(m, profile.region, catalog));
  const matches = profile.mocked ? [] : profile.matches;
  const yours = ownLines({ ...own, matches }, catalog);
  const recorded = new Set(yours.flatMap((l) => (l.match ? [l.match.id] : [])));
  const rest = matches.filter((m) => !recorded.has(m.id)).map((m) => matchLine(m, profile.region, catalog));
  return [...yours, ...rest].sort((a, b) => b.endedAt - a.endedAt);
}

import { championById } from "./catalog";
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
 * One game as every list in Crit shows it, from the player's own record or a profile's history.
 * A number Crit does not know for the game is null, and its row leaves it out.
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
  /** One of the player's own games, whose teams the client's match history keeps; false for anyone else's. */
  mine: boolean;
  /** The player's own record of the game, which carries its review; null for a game they did not record. */
  record: GameRecord | null;
}

/**
 * What Crit knows of the player's own games: the ones recorded on this computer, Riot's record of
 * their latest games, and from the Crit server the recorded games' timelines.
 */
export interface Own {
  /** Where the player plays, so where Riot keeps their games. */
  region: Region;
  records: GameRecord[];
  timelines: OwnGame[];
  /**
   * Riot's record of their latest games, from the client's match history and the Crit server,
   * the same game possibly from both; empty without either.
   */
  matches: MatchView[];
}

/**
 * A recorded game's match-v5 id, `EUW1_7400000001`, when the client said which game it was, on the
 * region of who played it, else `region`.
 */
export const matchOf = (r: GameRecord, region = r.player?.region): GameLine["match"] =>
  r.game_id !== null && region ? { region, id: `${region}_${r.game_id}` } : null;

const slugOf = (catalog: Catalog, id: number) => championById(catalog, id)?.slug ?? null;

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
    mine: false,
    record: null,
  };
}

/**
 * One of the player's recorded games. Riot's numbers win where Riot's record of their games has
 * it; else the game's own scoreboard at its end gives the score, or its timeline the takedowns.
 * The badges are Riot's from the timeline, else the few the game itself proved. `region` stands in
 * for a game recorded without who played it.
 */
export function recordLine(
  r: GameRecord,
  timeline: PlayerTimeline | null,
  match: MatchView | null,
  catalog: Catalog,
  region = r.player?.region,
): GameLine {
  const count = (kind: "kill" | "assist") => timeline?.events.filter((e) => e.kind === kind).length ?? null;
  const scored = r.teams?.flatMap((t) => t.players).find((p) => p.me) ?? null;
  const known = {
    skin: r.skin,
    level: scored?.level ?? timeline?.me.at(-1)?.level ?? null,
    badges: timeline?.badges ?? r.badges ?? [],
    mine: true,
    record: r,
    endedAt: r.ended_at,
  };
  if (match && region) return { ...matchLine(match, region, catalog), ...known, champion: r.champion };
  return {
    match: matchOf(r, region),
    champion: r.champion,
    role: r.role,
    won: r.won,
    remake: false,
    queue: null,
    kills: scored?.kills ?? count("kill"),
    deaths: scored?.deaths ?? r.deaths.length,
    assists: scored?.assists ?? count("assist"),
    cs: scored?.cs ?? r.cs.at(-1) ?? null,
    seconds: r.seconds,
    items: null,
    trinket: null,
    spells: [],
    ...known,
  };
}

/**
 * The player's games, newest first, as every list of theirs shows them: each game they recorded,
 * filled in from its timeline and Riot's record of it, and each other game of theirs Riot holds.
 * A game shows once.
 */
export function ownLines(own: Own, catalog: Catalog): GameLine[] {
  const timelines = new Map(own.timelines.map((g) => [g.ended_at, g.timeline]));
  const matches = new Map(own.matches.map((m) => [m.id, m]));
  const recorded = own.records.map((r) => {
    const region = r.player?.region ?? own.region;
    const match = matches.get(matchOf(r, region)?.id ?? "") ?? null;
    return recordLine(r, timelines.get(r.ended_at) ?? null, match, catalog, region);
  });
  const kept = new Set(recorded.flatMap((l) => (l.match ? [l.match.id] : [])));
  const others = [...matches.values()]
    .filter((m) => !kept.has(m.id))
    .map((m) => ({ ...matchLine(m, own.region, catalog), mine: true }));
  return [...recorded, ...others].sort((a, b) => b.endedAt - a.endedAt);
}

/** A profile's history: the player's own games on their own profile, the same as every list of theirs. */
export function profileLines(profile: ProfileView, catalog: Catalog, own?: Own): GameLine[] {
  return own ? ownLines(own, catalog) : profile.matches.map((m) => matchLine(m, profile.region, catalog));
}

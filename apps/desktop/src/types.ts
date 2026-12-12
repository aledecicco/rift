// Mirrors crates/crit-types and the desktop commands in src-tauri/src/main.rs.

export type ChampionId = number;

export const ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;
export type Role = (typeof ROLES)[number];

export const RANKS = [
  "ALL",
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
] as const;
export type RankFilter = (typeof RANKS)[number];

export interface ChampionSummary {
  id: ChampionId;
  slug: string;
  name: string;
  title: string;
  /** Classes, primary first, e.g. ["Mage", "Assassin"]. */
  tags: string[];
  /** Data Dragon's 0–10 ratings of the kit. */
  ratings: { attack: number; magic: number; defense: number };
}

export interface Catalog {
  version: string;
  patch: string;
  champions: ChampionSummary[];
}

export interface ChampionRoleStats {
  champion: ChampionId;
  role: Role;
  games: number;
  wins: number;
}

export interface StatsSnapshot {
  patch: string;
  rank: RankFilter;
  total_matches: number;
  bans: [ChampionId, number][];
  rows: ChampionRoleStats[];
  /** Each row's games again, split by how long the game ran; absent when game lengths are not kept. */
  lengths?: LengthStats[];
}

/** A champion's games and wins in one role by game length, shortest first: one entry per length of `LENGTH_EDGES`. */
export interface LengthStats {
  champion: ChampionId;
  role: Role;
  games: number[];
  wins: number[];
}

export interface StatsResponse {
  mocked: boolean;
  snapshot: StatsSnapshot;
}

export type Ability = "Q" | "W" | "E" | "R";

export interface Passive {
  name: string;
  description: string;
  image: string;
}

export interface Spell {
  key: Ability;
  name: string;
  description: string;
  cooldown: string;
  cost: string | null;
  range: string | null;
  image: string;
}

export interface ChampionDetail {
  id: ChampionId;
  slug: string;
  name: string;
  title: string;
  tags: string[];
  blurb: string;
  resource: string;
  passive: Passive;
  spells: Spell[];
}

export interface Rune {
  id: number;
  name: string;
  /** Path under Data Dragon's unversioned `img/`. */
  icon: string;
  summary: string;
}

export interface RuneStyleView {
  id: number;
  name: string;
  icon: string;
  runes: Rune[];
}

export interface RunePage {
  primary_style: number;
  sub_style: number;
  perks: number[];
}

export interface Item {
  id: number;
  name: string;
  gold: number;
}

/** One passive or active of an item, as the store words it. */
export interface ItemPassive {
  /** Empty where the store gives it no name. */
  name: string;
  active: boolean;
  text: string;
}

/** An item as the store describes it. */
export interface ItemDetail extends Item {
  blurb: string;
  /** Its stat lines: "130 Ability Power". */
  stats: string[];
  passives: ItemPassive[];
}

export interface SummonerSpell {
  id: number;
  name: string;
  image: string;
  /** What it does, in plain text. */
  summary: string;
  /** Its cooldown in seconds, as the game writes it: "300". */
  cooldown: string;
}

/** A champion's builds in a role: the main build, whose fields sit at the top, and its alternatives, most played first. */
export interface BuildView extends BuildChoice {
  role: Role;
  rank: RankFilter;
  /** Each differs from the main build in its keystone or its first legendary item. */
  alternatives: BuildChoice[];
}

/** One build with every ID resolved; `page` keeps the IDs for importing into the client. */
export interface BuildChoice {
  games: number;
  wins: number;
  page: RunePage;
  primary: RuneStyleView;
  secondary: RuneStyleView;
  shards: Rune[];
  summoner_spells: SummonerSpell[];
  /** One ability per champion level, 1 to 18. */
  skill_order: Ability[];
  starting_items: Item[];
  core_items: Item[];
}

export type ChampSelectPhase = "PLANNING" | "BAN_PICK" | "FINALIZATION" | "GAME_STARTING" | "UNKNOWN";
export type PickState = "none" | "intent" | "hovering" | "locked";

export interface ChampSelectPlayer {
  cell_id: number;
  position: Role | null;
  champion: ChampionId | null;
  pick: PickState;
  is_me: boolean;
  /** The ban or pick in progress. In ranked every player bans at once. */
  acting: "ban" | "pick" | null;
  /** A teammate's hovered ban, before it locks. */
  banning: ChampionId | null;
  summoner_spells: [number, number] | null;
  /** A teammate's chosen skin, by Data Dragon skin number; null for enemies, whose skins the client hides. */
  skin: number | null;
}

export interface ChampSelect {
  phase: ChampSelectPhase;
  queue_id: number;
  allies: ChampSelectPlayer[];
  enemies: ChampSelectPlayer[];
  ally_bans: ChampionId[];
  enemy_bans: ChampionId[];
  /** The champion the player banned, once their ban is locked. */
  my_ban?: ChampionId | null;
}

/** What the in-game overlay shows, sent every second while a game runs. */
export interface Overlay {
  version: string;
  champion: string;
  role: Role;
  /** Whole seconds since the game started. */
  time: number;
  /** The player's minions and monsters. */
  cs: number;
  cs_per_minute: number;
  next_skill: { ability: Ability; now: boolean } | null;
  /** The build's skill points, level by level. */
  skill_order: Ability[];
  items: { item: Item; owned: boolean }[];
  /** The first item of `items` the player does not own; null once they own the whole path. */
  next_item: NextItem | null;
  goal: GoalProgress | null;
  pace: Pace | null;
  clear: ClearSplit | null;
  /** When the first clear's camps come back, soonest first, once that clear is over. */
  respawns: Respawn[];
  /** The player's level, against the lane opponent's. */
  level: number;
  /** The player's vision score, and from 3:00 their own usual by now once enough of their games say. */
  vision: { score: number; usual: { typical: Spread; standing: Pace["standing"] } | null } | null;
  /** The enemy in the player's role, as the Tab scoreboard shows them. */
  opponent: {
    /** Their champion's name. */
    champion: string;
    level: number;
    /** Their minions and monsters, which the game counts in tens. */
    cs: number;
  } | null;
  /** What made the lane opponent stronger in the last 20 seconds: a legendary item finished, their ultimate come or grown. */
  spikes: Spike[];
  /** While the player is dead. */
  dead: {
    /** Seconds until the player is back. */
    respawn: number;
    /** The death as the after-game review keeps it; null until the game announces it. */
    death: Death | null;
    /** The killer's champion name; null for a turret, minion or monster. */
    killer: string | null;
  } | null;
}

/** The build's next item, as the shop prices it for the player. */
export interface NextItem {
  /** Gold still missing for it, once the parts the player holds are counted. */
  gold: number;
  /** Its recipe's parts: those the player lacks, cheapest first, then those they hold. */
  parts: {
    item: Item;
    /** What the shop asks for it, less its own parts the player holds; null when held. */
    price: number | null;
    /** The gold in hand covers the price. */
    affordable: boolean;
  }[];
}

/** When a camp the player cleared comes back. */
export interface Respawn {
  /** Game time in whole seconds. */
  at: number;
  /** Blue or red buff; any other camp otherwise. */
  buff: boolean;
}

/**
 * Where the first jungle clear stands against the player's fastest full clear on the champion: while
 * it runs, and for a while after its sixth camp.
 */
export interface ClearSplit {
  /** Camps cleared so far, six once the clear is done. */
  camp: number;
  /** Seconds into the game the latest camp was done: the full clear's time at the sixth. */
  at: number;
  /** When the same camp was done in the fastest full clear. */
  best: number | null;
  /** The player's fastest full clear, the time to beat. */
  goal: number | null;
  /** No more camps count: the sixth is done, or the clear ended before it. */
  over: boolean;
}

/** Something the Tab scoreboard just showed that makes the lane opponent stronger, with their champion's name. */
export type Spike =
  | { kind: "item"; champion: string; item: Item }
  | { kind: "ultimate"; champion: string; level: number };

export type Goal =
  | { kind: "cs_at_ten"; target: number }
  | { kind: "cs_per_minute"; target: number }
  | { kind: "deaths_before_ten"; max: number }
  | { kind: "deaths"; max: number };

export type GoalState = "on_track" | "behind" | "met" | "missed";

export interface GoalProgress {
  goal: Goal;
  value: number;
  /** Where the value is heading at this pace, for goals decided later in the game. */
  pace: number | null;
  state: GoalState;
}

export interface GoalResult {
  goal: Goal;
  value: number;
  met: boolean;
}

export interface GoalSummary {
  goal: Goal | null;
  results: GoalResult[];
  streak: number;
}

/** Where a number usually lands: the median, and the middle half of players around it. */
export interface Spread {
  low: number;
  mid: number;
  high: number;
}

export interface Pace {
  cs: number;
  typical: Spread;
  standing: "ahead" | "even" | "behind";
}

export interface Benchmark {
  champion: ChampionId;
  role: Role;
  patch: string;
  rank: RankFilter;
  games: number;
  /** By the end of each minute, from minute 1. */
  cs: Spread[];
  gold: Spread[];
  /** Seconds into the game when each core item was bought. */
  core_item_times: Spread[];
}

export const REGIONS = [
  "BR1",
  "EUN1",
  "EUW1",
  "JP1",
  "KR",
  "LA1",
  "LA2",
  "ME1",
  "NA1",
  "OC1",
  "RU",
  "SG2",
  "TR1",
  "TW2",
  "VN2",
] as const;
export type Region = (typeof REGIONS)[number];

export type Tier =
  | "IRON"
  | "BRONZE"
  | "SILVER"
  | "GOLD"
  | "PLATINUM"
  | "EMERALD"
  | "DIAMOND"
  | "MASTER"
  | "GRANDMASTER"
  | "CHALLENGER";

export interface RankedEntry {
  queue: "RANKED_SOLO_5x5" | "RANKED_FLEX_SR";
  tier: Tier;
  division: number;
  league_points: number;
  wins: number;
  losses: number;
}

export interface MatchView {
  id: string;
  queue_id: number;
  /** Unix time in milliseconds. */
  started_at: number;
  duration_seconds: number;
  champion: ChampionId;
  role: Role | null;
  win: boolean;
  /** Ended early without counting, as after an AFK at the start. */
  remake: boolean;
  kills: number;
  deaths: number;
  assists: number;
  creep_score: number;
  items: Item[];
  trinket: Item | null;
  summoner_spells: SummonerSpell[];
}

/** One player's line in a game, from Riot's record of it or the player's own. */
export interface PlayerView {
  /** The player whose game it is. */
  owner: boolean;
  /** `null` for bots. */
  riot_id: RiotId | null;
  /** 0 for a champion this patch does not have. */
  champion: ChampionId;
  /** The skin worn, by Data Dragon skin number; null for the default, as in Riot's records. */
  skin: number | null;
  role: Role | null;
  champion_level: number;
  kills: number;
  deaths: number;
  assists: number;
  creep_score: number;
  /** Null when the game did not show it. */
  gold: number | null;
  /** Damage dealt to champions; null when the game did not show it, as for the ones below. */
  damage: number | null;
  damage_taken: number | null;
  /** Damage dealt to turrets, and to objectives (turrets, inhibitors and epic monsters). */
  damage_turrets?: number | null;
  damage_objectives?: number | null;
  vision: number | null;
  wards_placed: number | null;
  /** Enemy wards destroyed. */
  wards_killed: number | null;
  items: Item[];
  trinket: Item | null;
  summoner_spells: SummonerSpell[];
}

export interface TeamView {
  /** Null when the game's end was not seen. */
  win: boolean | null;
  players: PlayerView[];
}

/** Both teams of a game, blue side first. */
export type Teams = [TeamView, TeamView];

/** Both teams of one game. */
export interface MatchDetailView {
  id: string;
  queue_id: number;
  /** Unix time in milliseconds. */
  started_at: number;
  duration_seconds: number;
  /** Blue side first, then red. */
  teams: [TeamView, TeamView];
}

export interface ProfileView {
  /** Made up by the mock, not looked up on Riot. */
  mocked: boolean;
  riot_id: { game_name: string; tag_line: string };
  region: Region;
  level: number;
  profile_icon: number;
  ranked: RankedEntry[];
  /** Newest first. */
  matches: MatchView[];
}

/** A player in the running game, as the loading screen shows them. */
export interface LivePlayer {
  /** `null` for bots. */
  riot_id: { game_name: string; tag_line: string } | null;
  /** Data Dragon id, the same as a champion's slug. */
  champion: string;
  position: Role | null;
  ally: boolean;
  is_me: boolean;
  /** The skin the player wears, by Data Dragon skin number; null when the game does not say. */
  skin: number | null;
}

/** What the kill feed says was taken: an epic monster, a tower or an inhibitor. */
export type Objective =
  | "tower"
  | "inhibitor"
  | "voidgrub"
  | "herald"
  | "baron"
  | "cloud_dragon"
  | "infernal_dragon"
  | "ocean_dragon"
  | "mountain_dragon"
  | "hextech_dragon"
  | "chemtech_dragon"
  | "elder_dragon"
  /** A dragon of an element Crit does not know by name. */
  | "dragon";

/** A line of the kill feed from the player's side; champions by Data Dragon id. Their deaths come apart. */
export type Moment =
  /** `streak` is the multikill it made, 2 to 5, or 1; `ace` when it killed the last enemy standing. */
  | { kind: "kill"; at: number; victim: string; streak: number; ace: boolean }
  | { kind: "assist"; at: number; victim: string }
  /** `ours` when the player's team took it; `count` is how many voidgrubs one team took together, else 1. */
  | { kind: "objective"; at: number; objective: Objective; ours: boolean; stolen: boolean; count: number };

/** One of the player's numbers at a moment of the game, in whole seconds. */
export interface LivePoint {
  at: number;
  value: number;
}

/** One of the player's numbers over the running game. */
export interface LiveTrack {
  /** At the end of each minute so far, then now. */
  you: LivePoint[];
  /** The middle of players on the champion and role at the same moments, as far as the benchmark goes. */
  usual: LivePoint[];
  /** Where the player stands now against the middle half of players, from 3:00. */
  standing: Pace["standing"] | null;
}

/** The running game as the live screen shows it, sent once a game second. */
export interface LiveView {
  /** Whole seconds since the game started. */
  at: number;
  /** Seconds until the player is back, while they are dead. */
  respawn: number | null;
  score: {
    level: number;
    kills: number;
    deaths: number;
    assists: number;
    cs: number;
    vision: number;
    /** Gold earned so far. */
    gold: number;
  };
  pace: { cs: LiveTrack; gold: LiveTrack };
  /** Oldest first. */
  feed: Moment[];
  /** Each finished item the player holds that they got while Crit watched, oldest first. */
  built: { at: number; item: Item }[];
  /** Each death so far, oldest first. */
  deaths: Death[];
  /** The badges the game has proven for good so far. */
  badges: Badge[];
  /** The build path the overlay follows; `at` is when the player got the item, null when unknown or not owned. */
  path: { item: Item; owned: boolean; at: number | null }[];
  /** The path's next item, as the shop prices it for the player. */
  next: NextItem | null;
  /** The runes the player wears, as the game names them; null when it does not say. */
  runes: WornRunes | null;
  /** What the build's items the player does not hold change against the enemy team as it stands. */
  against?: Against | null;
}

/** A number before and after one more item. */
export interface Moved {
  before: number;
  after: number;
}

/** What one more item changes for the player against the enemy team; null where it changes nothing. */
export interface ItemEffect {
  /** Each ranked ability once and one attack, as they land; null too without the champion's abilities. */
  combo: Moved | null;
  /** Damage a second, with abilities cast as they come up and attacks in between, as it lands. */
  per_second: Moved | null;
  /** One of each ability and an attack from each of the enemy team, as it lands on the player. */
  combo_taken: Moved | null;
  /** The player's attack damage as it lands after each enemy's armor, averaged over their team. */
  physical_dealt: Moved | null;
  /** The player's ability power as it lands after each enemy's magic resist, averaged. */
  magic_dealt: Moved | null;
  /** The enemy team's attack damage as it lands on the player, summed. */
  physical_taken: Moved | null;
  /** The enemy team's ability power as it lands on the player, summed. */
  magic_taken: Moved | null;
  health: Moved | null;
}

export interface Against {
  /** The enemy team's armor and magic resist from level and items, averaged. */
  armor: number;
  magic_resist: number;
  /** The build's items the player does not hold, the main build's first, then its alternatives'. */
  options: { item: Item; effect: ItemEffect }[];
}

/** The runes a player wears in a game: the keystone first in `primary`. */
export interface WornRunes {
  primary: RuneStyleView;
  secondary: RuneStyleView;
  shards: Rune[];
}

export type Verdict = "buff" | "nerf" | "changed";

export interface Change {
  what: string;
  /** Both null when only the text changed. */
  before: string | null;
  after: string | null;
  verdict: Verdict;
}

export interface ChampionNotes {
  id: ChampionId;
  slug: string;
  name: string;
  new: boolean;
  changes: Change[];
}

export interface ItemNotes {
  id: number;
  name: string;
  new: boolean;
  changes: Change[];
}

export interface PatchNotes {
  from: string;
  to: string;
  /** Patches before `to`, newest first, each with notes of its own. */
  earlier: string[];
  champions: ChampionNotes[];
  items: ItemNotes[];
}

/** One of each ability and an attack, at level 5 and at level 6, before items and resists. */
export interface LevelSix {
  champion: ChampionId;
  combo: Moved;
}

/** What ends a duel; CLASSIC is whichever of the three comes first. */
export type DuelRule = "FIRST_BLOOD" | "HUNDRED_CS" | "FIRST_TOWER" | "CLASSIC";

/** The champions a duel is played on, when the challenger sets them. */
export type ChampionLock =
  | { kind: "free" }
  | { kind: "mirror"; champion: ChampionId }
  | { kind: "each"; challenger: ChampionId; opponent: ChampionId };

export interface DuelTerms {
  rule: DuelRule;
  champions: ChampionLock;
  /** The runes both must wear, by id; null leaves them free. */
  runes: number[] | null;
}

export interface DuelPlayer {
  puuid: string;
  name: string;
}

export type DuelState = "pending" | "accepted" | "declined" | "cancelled" | "expired" | "finished" | "void";

export interface Duel {
  id: string;
  challenger: DuelPlayer;
  opponent: DuelPlayer;
  terms: DuelTerms;
  state: DuelState;
  /** Made by the season's queue, so it counts in the season's standings. */
  ranked: boolean;
  /** Unix seconds. */
  created_at: number;
  /** The winner's PUUID once finished. */
  winner: string | null;
  void_reason: string | null;
  /** What the result did to each player's season points, challenger first; ranked duels only. */
  points_change: [number, number] | null;
}

export interface DuelRecord {
  wins: number;
  losses: number;
}

/** One month's duel tournament in the player's region. */
export interface DuelSeason {
  /** The month it is played in, as `2026-12`. */
  id: string;
  /** When play starts and ends, in Unix seconds. */
  starts_at: number;
  ends_at: number;
  /** `sign_up` before it starts, `waiting` while it has fewer players than `needed`. */
  state: "sign_up" | "waiting" | "running";
  players: number;
  needed: number;
  joined: boolean;
}

export interface DuelStanding {
  player: DuelPlayer;
  /** Three for a win, one off for a loss, never under zero. */
  points: number;
  /** The season's duels. */
  record: DuelRecord;
  /** `null` before a first duel of the season. */
  rank: number | null;
}

/** Where the player finished a past season. */
export interface DuelPlacement {
  season: string;
  rank: number;
  players: number;
  points: number;
}

export interface DuelVersus {
  opponent: DuelPlayer;
  record: DuelRecord;
  last_at: number;
}

export interface DuelHome {
  incoming: Duel[];
  outgoing: Duel[];
  active: Duel | null;
  last: Duel | null;
  queued: boolean;
  season: DuelSeason;
  /** `null` until the player joins the season. */
  standing: DuelStanding | null;
  /** Latest first. */
  placements: DuelPlacement[];
  record: DuelRecord;
  versus: DuelVersus[];
}

/** Where the player stands in the duel that is on. */
export type DuelStage = "inviting" | "invited" | "picking" | "playing" | "reported";

export interface DuelView {
  /** The signed-in player's PUUID. */
  me: string;
  home: DuelHome;
  stage: DuelStage | null;
}

export interface DuelStandings {
  season: DuelSeason;
  top: DuelStanding[];
  me: DuelStanding | null;
}

/** The enemy who played the player's role in a game, to challenge after it. */
export interface DuelTarget {
  player: DuelPlayer;
  champion: ChampionId;
  mine: ChampionId;
  presence: { on_crit: boolean; online: boolean; record: DuelRecord };
}

/** Games and wins. */
export interface GroupRecord {
  games: number;
  wins: number;
}

export interface GroupMember {
  name: string;
  me: boolean;
  /** The role they played most in the group's games. */
  role: Role | null;
  /** Most played first. */
  champions: { champion: ChampionId; games: number; wins: number }[];
}

/** A set of players the signed-in player keeps queuing with, and the games all of them were in. */
export interface Group {
  key: string;
  /** The player's name for it. */
  name: string | null;
  /** The player first. */
  members: GroupMember[];
  record: GroupRecord;
  /** Champions the whole group played together more than once, one a member in the members' order. */
  lineups: { picks: ChampionId[]; games: number; wins: number }[];
  last_played: number;
  /** Wins in a row when positive, losses when negative. */
  streak: number;
}

export interface Groups {
  groups: Group[];
  /** The player's games with no one they queue with. */
  alone: GroupRecord;
}

/** One of each ability and an attack from both laners at one level, before items and resists. */
export interface LaneLevel {
  level: number;
  yours: number;
  theirs: number;
}

/** A champion's win rate in its most played role on one patch, in points, with the games behind it. */
export interface PatchRate {
  games: number;
  rate: number;
}

/** One champion a patch changed in its numbers, with Crit's call for it. */
export interface PatchCall {
  id: ChampionId;
  slug: string;
  name: string;
  role: Role;
  /** On the patch before. */
  before: PatchRate;
  /** Which way the patch's numbers point; null when they point both ways. */
  direction: "up" | "down" | null;
  /** The called change in points of win rate; null until earlier patches give calls a size. */
  predicted: number | null;
  /** On the patch itself, once it has the games. */
  now: PatchRate | null;
  /** How far the win rate moves with nothing behind it, in points; a smaller move says nothing. Null until the patch has the games. */
  margin: number | null;
  /** The patch's win rate so far at the end of each of its days, oldest first; day 1 is the patch's first. */
  track: { day: number; games: number; rate: number }[];
}

/** Crit's calls for a patch, and how earlier patches' calls went, newest first. */
export interface PatchCalls {
  from: string;
  to: string;
  champions: PatchCall[];
  record: { patch: string; calls: number; right: number }[];
  /** How far a sized call usually lands from the win rate that follows, in points; null while calls carry no size. */
  miss: number | null;
}

export interface Matchup {
  opponent: ChampionId;
  games: number;
  /** Wins for the champion, not the opponent. */
  wins: number;
}

export interface Matchups {
  champion: ChampionId;
  role: Role;
  patch: string;
  rank: RankFilter;
  opponents: Matchup[];
}

/** One of the player's own games, recorded on this computer. */
export interface GameRecord {
  /** Unix time in milliseconds. */
  ended_at: number;
  game_id: number | null;
  /** Data Dragon id. */
  champion: string;
  /** The skin the player wore, by Data Dragon skin number; null for games recorded before Crit kept it. */
  skin: number | null;
  role: Role | null;
  opponent: string | null;
  won: boolean | null;
  seconds: number;
  /** CS by the end of each minute, from minute 1. */
  cs: number[];
  deaths: Death[];
  /** The player's own line about the game. */
  note: string | null;
  /** The patch the game was played on, e.g. "16.23"; null for games from before Crit kept it. */
  patch: string | null;
  /**
   * When each camp of a jungler's first clear was done, in seconds: six for a full clear, fewer when
   * it ended early. Empty off the jungle.
   */
  first_clear: number[];
  /** Who played it, to ask Riot for the game; null when the client could not say. */
  player: { puuid: string; region: Region } | null;
  /**
   * Both teams as the game showed them at its end, blue side first; null for games recorded
   * before Crit kept them.
   */
  teams: [ScoreTeam, ScoreTeam] | null;
  /**
   * The badges the game itself proved as it was played, the few its scoreboard and kill feed can
   * show; null for games recorded before Crit read them.
   */
  badges: Badge[] | null;
  /** How the focus goal went; null without a goal, in a game too short to count, or one recorded before Crit kept it. */
  goal: GoalResult | null;
}

/** One side of a recorded game's scoreboard, top to support. */
export interface ScoreTeam {
  /** Null when the game's end was not seen. */
  won: boolean | null;
  players: ScoreLine[];
}

/** One player's line on a recorded game's scoreboard, by ids; the `recorded_teams` command resolves it for display. */
export interface ScoreLine {
  /** Null for bots. */
  riot_id: RiotId | null;
  /** Data Dragon id. */
  champion: string;
  role: Role | null;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  /** Null when only the live game was seen, which shows no one's gold, damage or wards. */
  gold: number | null;
  damage: number | null;
  damage_taken: number | null;
  /** Damage dealt to turrets, and to objectives (turrets, inhibitors and epic monsters). */
  damage_turrets?: number | null;
  damage_objectives?: number | null;
  /** Null for games recorded before Crit kept it. */
  vision: number | null;
  wards_placed: number | null;
  wards_killed: number | null;
  /** Six slots and the trinket, 0 for an empty slot. */
  items: number[];
  spells: [number, number] | null;
  skin: number | null;
  /** The player who recorded the game. */
  me: boolean;
}

export interface Death {
  /** Seconds since the game started. */
  at: number;
  /** Data Dragon id; null for a turret, minion or monster. */
  killer: string | null;
  killer_level: number | null;
  level: number;
  enemies: number;
  unspent_gold: number;
}

/** How one click on a replay ended: the replay played or was filmed, or the client no longer has it. */
export type ReplayOpened = "watching" | "unavailable";

/** Where one click on a replay stands: downloading it, opening it, then for clips, filming them. */
export type ReplayStep =
  | { step: "downloading" }
  | { step: "opening" }
  | {
      step: "filming";
      /** The video files made so far. */
      made: string[];
      total: number;
    };

/** Where the player stands in the client's queue. */
export type QueuePhase = "idle" | "lobby" | "searching" | "ready_check" | "accepted" | "playing" | "in_game";

/** A player at the end of one minute of a game, from match-v5. */
export interface Minute {
  gold: number;
  xp: number;
  level: number;
  cs: number;
  x: number;
  y: number;
}

/** One event of a game; `at` is milliseconds since it started. */
export type TimelineEvent =
  | { kind: "bought" | "sold" | "undo"; at: number; item: number }
  | { kind: "skill"; at: number; slot: number }
  | { kind: "kill" | "assist"; at: number; x: number; y: number }
  | { kind: "death"; at: number; x: number; y: number; killer: ChampionId | null }
  | { kind: "ward" | "ward_kill"; at: number }
  | { kind: "monster"; at: number; monster: string; ours: boolean }
  | { kind: "building"; at: number; ours: boolean };

/** One of the player's games from match-v5, minute by minute and event by event. */
export interface PlayerTimeline {
  match_id: string;
  champion: ChampionId;
  role: Role | null;
  win: boolean;
  /** Seconds. */
  duration: number;
  /** The keystone first. */
  runes: number[];
  me: Minute[];
  /** The enemy in the same role; empty without one. */
  opponent: Minute[];
  /** The player's team's gold minus the enemy's, each minute. */
  gold_lead: number[];
  events: TimelineEvent[];
  /** Badges earned in the game; null in timelines kept before badges existed. */
  badges: Badge[] | null;
}

/** Something rare a player did in a game, read from Riot's record of it. */
export type Badge = { id: string; title: string; description: string };

/** The players who earned one badge most often, in games put on the boards. */
export type BadgeBoard = {
  badge: Badge;
  players: number;
  top: BadgeRow[];
  yours: BadgeRow | null;
};

export type BadgeRow = { rank: number; games: number; name: RiotId | null };

/** How often a badge is earned in crawled ranked games: in `games` of the `of` games read. */
export type BadgeRarity = { badge: Badge; games: number; of: number };

export interface OwnGame {
  ended_at: number;
  timeline: PlayerTimeline;
}

export interface Timelines {
  /** False without a Crit server to ask. */
  available: boolean;
  /** Oldest first. */
  games: OwnGame[];
  /** Recorded games without a timeline yet. */
  missing: number;
}

/** How a board's numbers read: a count, a rate per minute, a share from 0 to 1, or game seconds. */
export type BoardUnit = "count" | "per_minute" | "share" | "seconds";

/** One player's best game on a board. */
export type BoardRow = {
  rank: number;
  value: number;
  champion: ChampionId;
  /** The player's Riot ID while they are signed in to Crit with Riot. */
  name: RiotId | null;
};

/** A player's name and tag. */
export type RiotId = { game_name: string; tag_line: string };

/** A Riot account signed in to Crit through Riot Sign On. */
export type Account = { puuid: string; riot_id: RiotId };

/** A global board of one number Riot records, for one role: each player's best game, best first. */
export type Board = {
  id: string;
  role: Role;
  title: string;
  unit: BoardUnit;
  better: "higher" | "lower";
  players: number;
  top: BoardRow[];
  yours: BoardRow | null;
};

/** What became of a game sent for the boards. */
export type Submitted =
  | { kind: "placed"; boards: Board[] }
  | { kind: "not_yet" }
  | { kind: "rejected"; reason: string }
  | { kind: "no_server" };

/** How much the overlay shows of itself over the game until Tab holds it forward. */
export type OverlayRest = "faint" | "normal" | "solid";

/** What the player chose on the settings page, kept for their League account. */
export interface Prefs {
  /** Whether each overlay widget shows in game. */
  overlay_pace: boolean;
  overlay_lane: boolean;
  overlay_jungle: boolean;
  overlay_build: boolean;
  overlay_spikes: boolean;
  /** Whether the death recap takes the place of the player's numbers while they are dead. */
  death_recap: boolean;
  overlay_rest: OverlayRest;
  /** Whether the ring shows on the skill to level. */
  skill_glow: boolean;
  /** Whether the app opens the Now tab when a champion select or a game starts. */
  follow_game: boolean;
  /** The rank the champion stats open on. */
  stats_rank: RankFilter;
}

/** The player as the local client shows them, or as it last did while it is closed. */
export interface Me {
  /** Riot's id for the account; what Crit keeps for the player is kept under it. */
  puuid?: string;
  riot_id: RiotId;
  level: number;
  profile_icon: number;
  /** Null while unranked in Solo/Duo this season. */
  solo: Omit<RankedEntry, "queue"> | null;
  /** The platform the client is signed in to; null when it does not say. */
  region?: Region | null;
  /** When the client last showed them, in milliseconds; null while it shows them now. */
  seen_at?: number | null;
}

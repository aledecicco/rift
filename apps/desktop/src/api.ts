import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  Account,
  BadgeBoard,
  BadgeRarity,
  Benchmark,
  Board,
  BuildView,
  Catalog,
  ChampionDetail,
  ChampionId,
  ChampSelect,
  Duel,
  DuelSeason,
  DuelStandings,
  DuelTarget,
  DuelTerms,
  DuelView,
  GameRecord,
  Goal,
  GoalSummary,
  Groups,
  ItemDetail,
  LaneLevel,
  LevelSix,
  LivePlayer,
  LiveView,
  MatchDetailView,
  Matchups,
  MatchView,
  Me,
  Overlay,
  PatchCalls,
  PatchNotes,
  Prefs,
  ProfileView,
  QueuePhase,
  RankFilter,
  Region,
  ReplayOpened,
  ReplayStep,
  Role,
  StatsResponse,
  Submitted,
  Teams,
  Timelines,
} from "./types";

const DDRAGON = "https://ddragon.leagueoflegends.com/cdn";

export const fetchCatalog = () => invoke<Catalog>("catalog");
export const fetchChampion = (slug: string) => invoke<ChampionDetail>("champion", { slug });
export const fetchStats = (rank: RankFilter) => invoke<StatsResponse>("stats", { rank });
export const fetchBuild = (slug: string, role: Role, rank: RankFilter) =>
  invoke<BuildView>("build", { slug, role, rank });

export const fetchBenchmark = (slug: string, role: Role, rank: RankFilter) =>
  invoke<Benchmark | null>("benchmark", { slug, role, rank });

/** Imports from the build at `choice`: 0 for the main build, then each alternative in order. */
export const importRunes = (slug: string, role: Role, rank: RankFilter, choice: number) =>
  invoke<string | null>("import_runes", { slug, role, rank, choice });
export const importSpells = (slug: string, role: Role, rank: RankFilter, choice: number) =>
  invoke<void>("import_spells", { slug, role, rank, choice });
export const importItems = (slug: string, role: Role, rank: RankFilter, choice: number) =>
  invoke<void>("import_items", { slug, role, rank, choice });

export const fetchProfile = (region: Region, riotId: string) => invoke<ProfileView>("profile", { region, riotId });
/** Both teams of one of a player's games; null when Riot has no record of it. */
export const fetchMatchDetail = (region: Region, riotId: string, matchId: string) =>
  invoke<MatchDetailView | null>("match_detail", { region, riotId, matchId });

/** What changed in `patch`, the current one when absent, since the patch before it. */
export const fetchItems = () => invoke<ItemDetail[]>("items");

export const fetchPatchNotes = (patch?: string) => invoke<PatchNotes>("patch_notes", { patch: patch ?? null });
/** What each champion gains the level its ultimate comes; champions that cannot be worked out are left out. */
export const fetchLevelSix = (champions: ChampionId[]) => invoke<LevelSix[]>("level_six", { champions });
/** What the app last saw of the player's duels; null when signed out or without the Crit server. */
export const fetchDuelView = () => invoke<DuelView | null>("duel_view");
/** Each look the app takes at the player's duels, every few seconds. */
export const onDuels = (callback: (view: DuelView | null) => void) =>
  listen<DuelView | null>("duels", (e) => callback(e.payload));
export const duelChallenge = (opponent: string, terms: DuelTerms) =>
  invoke<Duel>("duel_challenge", { opponent, terms });
export const duelAnswer = (id: string, answer: "accept" | "decline" | "cancel") =>
  invoke<Duel>("duel_answer", { id, answer });
/** Waits in the duel queue, or leaves it. */
export const duelQueue = (wait: boolean) => invoke<void>("duel_queue", { wait });
export const fetchDuelSeason = () => invoke<DuelStandings>("duel_season");
export const duelJoin = () => invoke<DuelSeason>("duel_join");
/** Who the player can challenge after a game: the enemy in their role, when they are on Crit. */
export const fetchDuelTarget = (gameId: number) => invoke<DuelTarget | null>("duel_target", { gameId });
/** The runes of the page selected in the client, to set a duel to. */
export const fetchDuelRunes = () => invoke<number[]>("duel_runes");

/** The groups the player keeps queuing with, from their match history. */
export const fetchGroups = () => invoke<Groups>("groups");
/** Names a group; an empty name takes it away. */
export const nameGroup = (key: string, name: string) => invoke<void>("name_group", { key, name });
/** The player's champion against the lane opponent, level by level; null when it cannot be worked out. */
export const fetchLaneLevels = (mine: ChampionId, theirs: ChampionId) =>
  invoke<LaneLevel[] | null>("lane_levels", { mine, theirs });
/** Crit's calls for `patch`, the current one when absent; null without the stats server. */
export const fetchPatchCalls = (patch?: string) => invoke<PatchCalls | null>("patch_calls", { patch: patch ?? null });
/** Records against lane opponents for each champion, in one role. */
export const fetchMatchups = (champions: ChampionId[], role: Role, rank: RankFilter) =>
  invoke<Matchups[]>("matchups", { champions, role, rank });

/**
 * The player's Riot ID, level and Solo/Duo rank: as the client shows them, or as it last did
 * (`seen_at` says when) while it is closed. Null before the client has ever shown a player.
 */
export const fetchMe = () => invoke<Me | null>("me");

/** The champions the signed-in player plays lately, most recent first. Empty without a client. */
export const fetchMyChampions = () => invoke<ChampionId[]>("my_champions");
/** The champions the player banned lately, oldest first. */
export const fetchMyBans = () => invoke<ChampionId[]>("my_bans");
/**
 * Shows a champion as the player's ban or pick in the client's champion select: hovered, never
 * locked in. False when they have no ban or pick left to show it on.
 */
export const hoverChampion = (kind: "ban" | "pick", champion: ChampionId) =>
  invoke<boolean>("hover_champion", { kind, champion });

export const fetchChampSelect = () => invoke<ChampSelect | null>("champ_select");
/** Calls back on every change of champion select. Resolves to the function that stops listening. */
export const onChampSelect = (callback: (select: ChampSelect | null) => void) =>
  listen<ChampSelect | null>("champ-select", (event) => callback(event.payload));

/** Calls back with each overlay update, and `null` once the game ends. */
export const onOverlay = (callback: (overlay: Overlay | null) => void) =>
  listen<Overlay | null>("overlay", (event) => callback(event.payload));
/** What the player chose on the settings page: the defaults before they chose anything. */
export const fetchSettings = () => invoke<Prefs>("settings");
/** Keeps what the player chose, for their account. */
export const saveSettings = (prefs: Prefs) => invoke<Prefs>("set_settings", { prefs });
/** Calls back when the settings change, in this window or another, or with the account. */
export const onSettings = (callback: (prefs: Prefs) => void) =>
  listen<Prefs>("settings", (event) => callback(event.payload));
/** Puts the overlay's widgets back where they stand before the player moves any. */
export const resetOverlay = () => invoke<void>("reset_overlay");

/** Calls back with `true` while Tab holds the overlay forward in game, and `false` when let go. */
export const onOverlayHeld = (callback: (held: boolean) => void) =>
  listen<boolean>("overlay-held", (event) => callback(event.payload));

/** The running game as the live screen shows it; null outside a game. */
export const fetchLiveView = () => invoke<LiveView | null>("live_view");
/** Calls back with the live screen once a game second, and with `null` once the game ends. */
export const onLiveView = (callback: (view: LiveView | null) => void) =>
  listen<LiveView | null>("live-view", (event) => callback(event.payload));

export const fetchLiveGame = () => invoke<LivePlayer[] | null>("live_game");
/** Calls back when the players of the running game change, and with `null` once it ends. */
export const onLiveGame = (callback: (players: LivePlayer[] | null) => void) =>
  listen<LivePlayer[] | null>("live-game", (event) => callback(event.payload));

/** The player's games recorded on this computer, newest first. */
export const fetchGames = () => invoke<GameRecord[]>("games");
/** The signed-in player's latest games from the client's match history, newest first; null without a client. */
export const fetchMatchHistory = () => invoke<MatchView[] | null>("match_history");
/** Both teams of one of the player's games from the client's match history; null when it cannot say. */
export const fetchHistoryTeams = (matchId: string) => invoke<Teams | null>("history_teams", { matchId });
/** Both teams of one of the player's recorded games, as the game showed them; null for a game recorded without them. */
export const fetchRecordedTeams = (endedAt: number) => invoke<Teams | null>("recorded_teams", { endedAt });
/** Calls back when a game ends and has been recorded. Resolves to the function that stops listening. */
export const onGames = (callback: () => void) => listen("games", () => callback());
/** Calls `onStep` with each step of one click on a replay, as the app takes it. */
const steps = (onStep: (step: ReplayStep) => void) => new Channel<ReplayStep>(onStep);
/** Opens the game's replay, downloading it first when needed, and films its highlights, one video each. */
export const makeClips = (gameId: number, onStep: (step: ReplayStep) => void) =>
  invoke<ReplayOpened>("make_clips", { gameId, onStep: steps(onStep) });
/** Sends one of the player's games for the boards of its role; the server reads its numbers from Riot. */
export const submitGame = (endedAt: number) => invoke<Submitted>("submit_game", { endedAt });
/** The global boards of one role, of every champion or one, with where the player stands. */
export const fetchBoards = (role: Role, champion: ChampionId | null) => invoke<Board[]>("boards", { role, champion });

/** Who earned each badge most often, of every champion or one, with where the player stands. */
export const fetchBadgeBoards = (champion: ChampionId | null) => invoke<BadgeBoard[]>("badge_boards", { champion });
/** How often each badge is earned in ranked games this patch; empty without the stats server. */
export const fetchBadgeRarity = () => invoke<BadgeRarity[]>("badge_rarity");

/** The Riot account signed in to Crit, if any. */
export const fetchAccount = () => invoke<Account | null>("account");
/** Opens Riot's sign-in page in the browser and resolves once the player has signed in there. */
export const signIn = () => invoke<Account>("sign_in");
/** Signs out, which takes the player's name off the boards. */
export const signOut = () => invoke<void>("sign_out");
/** Keeps the player's note on a game; an empty note removes it. */
export const setNote = (endedAt: number, note: string) => invoke<void>("set_note", { endedAt, note });
/** Opens the game's replay, downloading it first when needed, and plays it from just before `at` seconds. */
export const watchMoment = (gameId: number, at: number, onStep: (step: ReplayStep) => void) =>
  invoke<ReplayOpened>("watch_moment", { gameId, at, onStep: steps(onStep) });

/** The client's queue state; null while the client is closed. */
export const queuePhase = () => invoke<QueuePhase | null>("queue_phase");
export const acceptMatch = () => invoke<void>("accept_match");
export const declineMatch = () => invoke<void>("decline_match");
/** Queues the player, in their lobby or a new Ranked Solo/Duo one with these roles. */
export const play = (roles: [Role, Role]) => invoke<QueuePhase>("play", { roles });
export const stopQueue = () => invoke<void>("stop_queue");

/** The player's games with their match-v5 timelines; fetches some missing ones each call. */
export const fetchTimelines = () => invoke<Timelines>("timelines");

export const fetchGoals = () => invoke<GoalSummary>("goals");
export const setGoal = (goal: Goal | null) => invoke<GoalSummary>("set_goal", { goal });
/** Calls back with the goals after each game, once its result is recorded. */
export const onGoals = (callback: (goals: GoalSummary) => void) =>
  listen<GoalSummary>("goals", (event) => callback(event.payload));

export const checkUpdate = () => invoke<string | null>("check_update");
export const installUpdate = () => invoke<void>("install_update");
/** Opens the folder of Crit's diagnostic log, for a bug report. */
export const openLogFolder = () => invoke<void>("open_log_folder");

export const championIcon = (version: string, slug: string) => `${DDRAGON}/${version}/img/champion/${slug}.png`;
export const spellIcon = (version: string, file: string) => `${DDRAGON}/${version}/img/spell/${file}`;
export const passiveIcon = (version: string, file: string) => `${DDRAGON}/${version}/img/passive/${file}`;
export const itemIcon = (version: string, id: number) => `${DDRAGON}/${version}/img/item/${id}.png`;
export const profileIcon = (version: string, id: number) => `${DDRAGON}/${version}/img/profileicon/${id}.png`;
export const runeIcon = (path: string) => `${DDRAGON}/img/${path}`;

/** Data Dragon's art of a champion skin: the stage art, the portrait card and the square tile. */
export type ArtKind = "splash" | "loading" | "tiles";
/**
 * A champion's art in one skin, by its skin number; the default skin when `skin` is null. A chroma
 * has no art of its own, so Crit reads every skin as the one a chroma colours.
 */
export const championArt = (kind: ArtKind, slug: string, skin: number | null = null) =>
  `${DDRAGON}/img/champion/${kind}/${slug}_${skin ?? 0}.jpg`;

/** The player's kills in each clip of a game, in the order the clips are filmed. */
export const fetchClipKills = (gameId: number) => invoke<number[]>("clip_kills", { gameId });
/** One of the clips Crit filmed, as a video. */
export const readClip = async (path: string) => new Blob([await invoke<ArrayBuffer>("read_clip", { path })]);
/** Saves the upright cut of the clip at `clip` beside it and answers where. */
export const saveStory = async (clip: string, extension: string, video: Blob) =>
  invoke<string>("save_story", new Uint8Array(await video.arrayBuffer()), {
    headers: { clip: encodeURIComponent(clip), extension },
  });

const ABILITY_CLIPS = "https://lol.dyn.riotcdn.net/x/videos/champion-abilities";
/**
 * Riot's clip of one ability (P, Q, W, E or R), as Riot's own champion pages play it: the video, or its still.
 * Not every ability has one.
 */
export const abilityClip = (champion: ChampionId, slot: string, kind: "webm" | "jpg") => {
  const key = String(champion).padStart(4, "0");
  return `${ABILITY_CLIPS}/${key}/ability_${key}_${slot}1.${kind}`;
};

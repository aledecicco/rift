import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { championArt, fetchGoals, fetchStats } from "./api";
import { BadgeRuns } from "./BadgePlates";
import { BuildPanel } from "./BuildPanel";
import type { Rarity } from "./badges";
import { ChampSelectPanel } from "./ChampSelectPanel";
import { championById, championBySlug, championName } from "./catalog";
import { teamSplit } from "./comp";
import { underConstruction } from "./construction";
import { BanHelp, DraftHelp } from "./DraftHelp";
import { DuelButton } from "./DuelButton";
import { followSelection, type Selection } from "./draft";
import { GameClock } from "./Forecast";
import { clock, perMinute } from "./format";
import { GameBuild } from "./GameBuild";
import { ChampionIcon } from "./GameIcons";
import { GameHighlights, GameReview } from "./GameReview";
import { FocusGoal } from "./GoalCard";
import { Icon } from "./icons";
import { LanePlan } from "./LanePlan";
import { LiveGamePanel } from "./LiveGamePanel";
import { LiveBoard, LiveThirds } from "./LiveScreen";
import { big, Teams } from "./MatchDetails";
import { type Favourites, ownSkin } from "./skins";
import type { TierRow } from "./tier";
import type {
  Badge,
  Catalog,
  ChampSelect,
  ChampSelectPlayer,
  GameRecord,
  LivePlayer,
  LiveView,
  RankFilter,
  Region,
  Role,
  StatsSnapshot,
} from "./types";

/**
 * The game is loading: the stage the game will take, on the player's champion, with both teams as
 * champion select left them. Without a champion select seen, the stage alone.
 */
export function LoadingNow(props: { select: ChampSelect | null; catalog: Catalog; favourites: Favourites }) {
  const champion = (id: number | null) => championById(props.catalog, id);
  const me = () => props.select?.allies.find((p) => p.is_me);
  const mine = () => champion(me()?.champion ?? null);
  const picked = (players: ChampSelectPlayer[]) => players.flatMap((p) => champion(p.champion) ?? []);
  const Team = (team: { label: string; players: ChampSelectPlayer[] }) => (
    <Show when={picked(team.players).length > 0}>
      <div>
        <h3>{team.label}</h3>
        <ul class="team" aria-label={team.label}>
          <For each={picked(team.players)}>
            {(c) => (
              <li class={{ me: c.id === mine()?.id }}>
                <ChampionIcon catalog={props.catalog} slug={c.slug} size={32} decorative />
                <span class="name">{c.name}</span>
              </li>
            )}
          </For>
        </ul>
      </div>
    </Show>
  );
  return (
    <article class="now loading-now">
      <section class="stage game-stage loading-stage" aria-label="Loading in">
        <Show when={mine()}>
          {(c) => (
            <img
              class="stage-art"
              src={championArt("splash", c().slug, ownSkin(props.favourites, c().slug, me()?.skin))}
              alt=""
            />
          )}
        </Show>
        <div class="stage-body">
          <Show when={mine()} fallback={<h1 class="stage-title">Loading in</h1>}>
            {(c) => (
              <>
                <span class="third on-air">
                  <b>
                    <span class="tally" aria-hidden="true" />
                    Loading in
                  </b>
                </span>
                <h1 class="stage-title">{c().name}</h1>
              </>
            )}
          </Show>
          <FocusGoal />
        </div>
        <div class="loading-bar" role="status" aria-label="Loading" />
      </section>
      <Show when={props.select}>
        {(select) => (
          <div class="teams">
            <Team label="Your team" players={select().allies} />
            <Team label="Enemy team" players={select().enemies} />
          </div>
        )}
      </Show>
    </article>
  );
}

/** Champion select: both teams, the player's build ready to import, and picks from their pool. */
export function DraftNow(props: {
  select: ChampSelect;
  catalog: Catalog;
  snapshot: StatsSnapshot;
  rows: TierRow[];
  /** The player's main and second role, from their games. */
  mainRoles: Role[];
  rank: RankFilter;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  onOpen: (slug: string) => void;
}) {
  const me = () => props.select.allies.find((p) => p.is_me);
  /** The champion a ban just took from the player, until they select another. */
  const lost = createMemo<Selection>((before) => followSelection(before, props.select));
  const banned = () => championById(props.catalog, lost().banned);
  const mine = () => (banned() ? undefined : championById(props.catalog, me()?.champion ?? null));
  /**
   * The build's roles in order: the lane the client assigned, then the player's own roles the
   * champion is played in, then its other roles.
   */
  const roles = (slug: string): Role[] => {
    const own = me()?.position;
    const played = props.rows.filter((r) => r.champion.slug === slug).map((r) => r.role);
    const all = [...new Set([...(own ? [own] : []), ...props.mainRoles.filter((r) => played.includes(r)), ...played])];
    return all.length > 0 ? all : [props.mainRoles[0] ?? "MIDDLE"];
  };
  return (
    <article class="now draft-now">
      <ChampSelectPanel select={props.select} catalog={props.catalog} onOpen={props.onOpen} />
      <div class="draft-center">
        <BanHelp
          select={props.select}
          catalog={props.catalog}
          snapshot={props.snapshot}
          rank={props.rank}
          onOpen={props.onOpen}
        />
        <Show when={banned()}>
          {(c) => (
            <section class="my-pick struck" aria-label="Your pick was banned">
              <img class="stage-art" src={championArt("splash", c().slug)} alt="" />
              <h2>{c().name}</h2>
              <span class="struck-tag" role="status">
                Banned
              </span>
            </section>
          )}
        </Show>
        <Show
          when={mine()}
          fallback={
            <DraftHelp
              select={props.select}
              catalog={props.catalog}
              snapshot={props.snapshot}
              rank={props.rank}
              onOpen={props.onOpen}
            />
          }
        >
          {(c) => (
            <>
              <section class="my-pick" aria-label="Your pick">
                <img
                  class="stage-art"
                  src={championArt("splash", c().slug, ownSkin(props.favourites, c().slug, me()?.skin))}
                  alt=""
                />
                <h2>{c().name}</h2>
              </section>
              <BuildPanel
                slug={c().slug}
                version={props.catalog.version}
                rank={props.rank}
                roles={roles(c().slug)}
                canImport
              />
              <DraftHelp
                select={props.select}
                catalog={props.catalog}
                snapshot={props.snapshot}
                rank={props.rank}
                onOpen={props.onOpen}
              />
            </>
          )}
        </Show>
      </div>
    </article>
  );
}

/**
 * From the loading screen on, a live screen for a second monitor beside the game: the player's
 * champion with their numbers now, then what changes most first: CS and gold against the usual, the
 * timeline, the badges, items and deaths so far, then the build, the lane and both teams.
 */
export function GameNow(props: {
  players: LivePlayer[];
  /** The game as the live screen shows it, once a game second; null until the game answers. */
  live: LiveView | null;
  catalog: Catalog;
  rank: RankFilter;
  region: Region;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  /** How rare each badge is, by id. */
  rarity: Map<string, Rarity>;
  onOpen: (slug: string) => void;
  onOpenPlayer: (riotId: string) => void;
}) {
  const me = () => props.players.find((p) => p.is_me);
  const name = (slug: string) => championName(props.catalog, slug);
  /** The skin a champion of this game wears, as the game shows it. */
  const skin = (slug: string) => props.players.find((p) => p.champion === slug)?.skin ?? null;
  // This patch's numbers, for how the enemy five's damage splits; the screen stands without them.
  const [snapshot, setSnapshot] = createSignal<StatsSnapshot | null>(null);
  createEffect(
    () => props.rank,
    (rank) =>
      void fetchStats(rank).then(
        (stats) => setSnapshot(stats.snapshot),
        () => {},
      ),
  );
  const theirs = () => {
    const stats = snapshot();
    if (!stats) return null;
    const enemies = props.players.flatMap((p) => {
      const champion = p.ally ? undefined : championBySlug(props.catalog, p.champion);
      return champion ? [{ champion: champion.id, role: p.position }] : [];
    });
    return teamSplit(enemies, stats);
  };
  return (
    <article class="now game-now">
      <Show when={me()}>
        {(m) => (
          <>
            <section class="stage game-stage" aria-label="Your game">
              <img
                class="stage-art"
                src={championArt("splash", m().champion, ownSkin(props.favourites, m().champion, m().skin))}
                alt=""
              />
              <div class="stage-body">
                <h2 class="stage-title">{name(m().champion)}</h2>
                <Show when={props.live}>{(view) => <LiveThirds view={view()} />}</Show>
                <FocusGoal />
                <BadgeRuns />
              </div>
            </section>
            <Show when={props.live}>
              {(view) => (
                <LiveBoard
                  view={view()}
                  version={props.catalog.version}
                  rarity={props.rarity}
                  name={name}
                  skin={skin}
                  theirs={theirs()}
                />
              )}
            </Show>
            <div class="game-body">
              <GameBuild
                slug={m().champion}
                position={m().position ?? "MIDDLE"}
                rank={props.rank}
                worn={props.live?.runes ?? null}
              />
              <LanePlan players={props.players} catalog={props.catalog} rank={props.rank} onOpen={props.onOpen} />
              <GameClock
                players={props.players}
                catalog={props.catalog}
                rank={props.rank}
                at={props.live?.at ?? null}
              />
            </div>
          </>
        )}
      </Show>
      <LiveGamePanel
        players={props.players}
        region={props.region}
        catalog={props.catalog}
        onOpen={props.onOpen}
        onOpenPlayer={props.onOpenPlayer}
      />
    </article>
  );
}

/** The player's own damage on the result, once the client's end-of-game numbers are in. */
const DAMAGE = [
  { key: "damage", label: "Damage" },
  { key: "damage_turrets", label: "To towers" },
  { key: "damage_objectives", label: "To objectives" },
] as const;

/**
 * Just after a game: the result with the player's own line, how the focus goal went and the badges,
 * both teams' scoreboard, then the review: the one thing, clips, a note and each death.
 */
export function AfterNow(props: {
  game: GameRecord;
  catalog: Catalog;
  /** The stats server answers, so the boards and usual numbers can be shown. */
  online: boolean;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  /** The game's badges: Riot's once its timeline has them, else the ones the game itself proved. */
  badges: Badge[];
  /** How rare each badge is, by id. */
  rarity: Map<string, Rarity>;
  onChange: () => void;
  onDone: () => void;
  onOpenPlayer?: (riotId: string) => void;
  onOpenChampion?: (slug: string) => void;
}) {
  const name = (slug: string) => championName(props.catalog, slug);
  const csPerMinute = (cs: number) => perMinute(cs, props.game.seconds);
  const result = () => (props.game.won === null ? "Game over" : props.game.won ? "Victory" : "Defeat");
  /** The player's own line on the scoreboard the game showed at its end. */
  const mine = () => props.game.teams?.flatMap((t) => t.players).find((p) => p.me) ?? null;
  // The game just recorded is the goal book's latest, so the book's run of goals met ends with it.
  const [streak, setStreak] = createSignal<number>();
  fetchGoals().then(
    (summary) => setStreak(summary.streak),
    () => {},
  );
  return (
    <article class="now after-now">
      <section
        class={["result-stage", props.game.won ? "win" : props.game.won === false ? "loss" : ""]}
        aria-label="Result"
      >
        <img
          class="stage-art"
          src={championArt(
            "splash",
            props.game.champion,
            ownSkin(props.favourites, props.game.champion, props.game.skin),
          )}
          alt=""
        />
        <div class="stage-body">
          <h1 class="stage-title">{result()}</h1>
          <div class="thirds">
            <span class="third">
              <b>{name(props.game.champion)}</b>
              <span>{clock(props.game.seconds)}</span>
            </span>
            <Show
              when={mine()}
              fallback={
                <>
                  <span class="third">
                    <b>CS/min</b>
                    <span>{csPerMinute(props.game.cs.at(-1) ?? 0)}</span>
                  </span>
                  <span class="third">
                    <b>Deaths</b>
                    <span>{props.game.deaths.length}</span>
                  </span>
                </>
              }
            >
              {(line) => (
                <>
                  <span class="third">
                    <b>K / D / A</b>
                    <span>
                      {line().kills} / {line().deaths} / {line().assists}
                    </span>
                  </span>
                  <span class="third">
                    <b>CS</b>
                    <span>
                      {line().cs} · {csPerMinute(line().cs)}/min
                    </span>
                  </span>
                  <Show when={line().vision}>
                    {(vision) => (
                      <span class="third">
                        <b>Vision</b>
                        <span>{vision()}</span>
                      </span>
                    )}
                  </Show>
                  <For each={DAMAGE}>
                    {(d) => (
                      <Show when={line()[d.key]}>
                        {(dealt) => (
                          <span class="third">
                            <b>{d.label}</b>
                            <span>{big(dealt())}</span>
                          </span>
                        )}
                      </Show>
                    )}
                  </For>
                </>
              )}
            </Show>
          </div>
          <button type="button" class="next-game" onClick={() => props.onDone()}>
            Next game <Icon name="right" />
          </button>
        </div>
      </section>
      <Show when={!underConstruction("duels") && props.game.game_id}>
        {(id) => <DuelButton gameId={id()} catalog={props.catalog} />}
      </Show>
      <GameHighlights game={props.game} badges={props.badges} rarity={props.rarity} streak={streak()} />
      <Show when={props.game.teams}>
        <Teams
          sources={[{ kind: "recorded", endedAt: props.game.ended_at }]}
          catalog={props.catalog}
          onOpenPlayer={props.onOpenPlayer}
          onOpenChampion={props.onOpenChampion}
        />
      </Show>
      <GameReview game={props.game} name={name} online={props.online} onChange={props.onChange} />
    </article>
  );
}

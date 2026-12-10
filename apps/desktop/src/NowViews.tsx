import { Show } from "solid-js";
import { championArt } from "./api";
import { BuildPanel } from "./BuildPanel";
import { ChampSelectPanel } from "./ChampSelectPanel";
import { DraftHelp } from "./DraftHelp";
import { GameBuild } from "./GameBuild";
import { BadgeRuns, GameReview } from "./GamesPage";
import { FocusGoal } from "./GoalCard";
import { Icon } from "./icons";
import { LanePlan } from "./LanePlan";
import { LiveGamePanel } from "./LiveGamePanel";
import { clock } from "./PacePanel";
import { type Favourites, ownSkin } from "./skins";
import type { TierRow } from "./tier";
import type { Catalog, ChampSelect, GameRecord, LivePlayer, RankFilter, Region, Role, StatsSnapshot } from "./types";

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
  const mine = () => props.catalog.champions.find((c) => c.id === (me()?.champion ?? null));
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
 * From the loading screen on: the player's champion, the build to follow and the lane, then both
 * teams with their ranks.
 */
export function GameNow(props: {
  players: LivePlayer[];
  catalog: Catalog;
  rank: RankFilter;
  region: Region;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  onOpen: (slug: string) => void;
  onOpenPlayer: (riotId: string) => void;
}) {
  const me = () => props.players.find((p) => p.is_me);
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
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
                <FocusGoal />
                <BadgeRuns />
              </div>
            </section>
            <div class="game-body">
              <GameBuild
                slug={m().champion}
                position={m().position ?? "MIDDLE"}
                rank={props.rank}
                version={props.catalog.version}
              />
              <LanePlan players={props.players} catalog={props.catalog} rank={props.rank} onOpen={props.onOpen} />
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

/** Just after a game: the result, the one thing to work on, and each death. */
export function AfterNow(props: {
  game: GameRecord;
  catalog: Catalog;
  /** The stats server answers, so the boards and usual numbers can be shown. */
  online: boolean;
  /** The player's favourite skin on each champion. */
  favourites: Favourites;
  onChange: () => void;
  onDone: () => void;
}) {
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
  const cs = () => (props.game.cs.at(-1) ?? 0) / Math.max(1, props.game.seconds / 60);
  const result = () => (props.game.won === null ? "Game over" : props.game.won ? "Victory" : "Defeat");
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
            <span class="third">
              <b>CS/min</b>
              <span>{cs().toFixed(1)}</span>
            </span>
            <span class="third">
              <b>Deaths</b>
              <span>{props.game.deaths.length}</span>
            </span>
          </div>
          <button type="button" class="next-game" onClick={() => props.onDone()}>
            Next game <Icon name="right" />
          </button>
        </div>
      </section>
      <GameReview game={props.game} name={name} online={props.online} onChange={props.onChange} />
    </article>
  );
}

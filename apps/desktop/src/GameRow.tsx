import { createSignal, For, Show, untrack } from "solid-js";
import { championArt, itemIcon, spellIcon } from "./api";
import { BadgeChips } from "./BadgePlates";
import type { Rarity } from "./badges";
import { GameHighlights, GameReview } from "./GameReview";
import type { GameLine } from "./gameline";
import { Icon, LaneIcon } from "./icons";
import { Teams, type TeamsSource } from "./MatchDetails";
import { ago, duration, kda, queueLabel } from "./profile";
import { itemTip, tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import type { Catalog } from "./types";

/** What opening a game under its row needs. */
export interface Detail {
  /** The Riot ID Riot's record of the game is asked with, their line marked; null when the teams cannot be asked for. */
  owner: string | null;
  /** The stats server answers, which Riot's record of the player's own games needs. */
  online: boolean;
  /** How rare each badge is, by id; empty without the stats server. */
  rarity: Map<string, Rarity>;
  /** Called after the player changes their record, as by saving a note. */
  onChange: () => void;
  onOpenPlayer?: (riotId: string) => void;
  onOpenChampion?: (slug: string) => void;
}

type Opening =
  /** Opens the game somewhere else, as Home opens it on the Games page. */
  | { onOpen: () => void }
  /** Opens the game under its row; `open` starts it open. */
  | { detail: Detail; open?: boolean };

type Props = { line: GameLine; catalog: Catalog; now: number; ref?: (el: HTMLElement) => void } & Opening;

const outcome = (l: GameLine) => (l.remake ? "remake" : l.won === null ? null : l.won ? "win" : "loss");
const RESULT = { win: ["W", "Victory"], loss: ["L", "Defeat"], remake: ["–", "Remake"] } as const;

/**
 * One game as a standings bar, the same on Home, Games and every profile: the result, the champion
 * with its level and role, spells, score, farm, items and when. The champion's name opens the game,
 * and the whole bar presses it.
 */
export function GameRow(props: Props) {
  const l = () => props.line;
  const name = (slug: string | null) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? "Unknown";
  const startsOpen = untrack(() => "detail" in props && props.open === true);
  const [open, setOpen] = createSignal(startsOpen);
  /** The detail loads on the first open and stays loaded while it closes and opens again. */
  const [asked, setAsked] = createSignal(startsOpen);
  const panel = () => `game-${l().match?.id ?? l().endedAt}`;
  const press = () => {
    if ("onOpen" in props) return props.onOpen();
    setAsked(true);
    setOpen(!open());
  };
  const result = () => {
    const o = outcome(l());
    return o ? RESULT[o] : null;
  };
  const score = () => {
    const { kills, deaths, assists } = l();
    return kills !== null && assists !== null ? { kills, deaths, assists } : null;
  };
  /**
   * Where both teams come from: the player's own record of the game when it holds them; else, for
   * one of their games, the client's match history, then Riot's record while the stats server
   * answers; Riot's record for anyone else's.
   */
  const teams = (): TeamsSource[] => {
    if (!("detail" in props)) return [];
    const { record, match, mine } = l();
    if (record?.teams) return [{ kind: "recorded", endedAt: record.ended_at }];
    if (!match) return [];
    const owner = props.detail.owner;
    const riot: TeamsSource[] =
      owner && (!mine || props.detail.online) ? [{ kind: "riot", region: match.region, owner, matchId: match.id }] : [];
    return mine ? [{ kind: "history", matchId: match.id }, ...riot] : riot;
  };

  return (
    <li ref={props.ref} class={["game-row", outcome(l()), { open: open() }]}>
      <div class="game-line">
        <span class="result" ref={tip(() => result()?.[1])}>
          {result()?.[0] ?? "–"}
        </span>
        <span class="portrait">
          <Show when={l().champion} fallback={<span class="slot" />}>
            {(slug) => <img src={championArt("tiles", slug(), l().skin)} alt="" width="40" height="40" />}
          </Show>
          <Show when={l().level}>
            {(level) => (
              <span class="level" ref={tip(() => "Champion level")}>
                {level()}
              </span>
            )}
          </Show>
        </span>
        <span class="champ">
          <button
            type="button"
            class="name"
            aria-expanded={"onOpen" in props ? undefined : open() ? "true" : "false"}
            aria-controls={"onOpen" in props ? undefined : panel()}
            onClick={press}
          >
            {name(l().champion)}
          </button>
          <span class="sub">
            <Show when={l().role}>
              {(role) => (
                <span class="role">
                  <LaneIcon lane={role()} size={14} />
                  {ROLE_LABEL[role()]}
                </span>
              )}
            </Show>
            <Show when={l().queue}>
              {(queue) => (
                <span class="queue">
                  {l().role ? "· " : ""}
                  {queueLabel(queue())}
                </span>
              )}
            </Show>
            <BadgeChips badges={l().badges} max={2} />
          </span>
        </span>
        <ul class="spells" aria-label="Spells">
          <For each={l().spells}>
            {(s) => (
              <li>
                <img src={spellIcon(props.catalog.version, s.image)} alt={s.name} width="18" height="18" />
              </li>
            )}
          </For>
        </ul>
        <span class="score kda">
          <Show when={score()} fallback={<b>{l().deaths === 1 ? "1 death" : `${l().deaths} deaths`}</b>}>
            {(s) => (
              <>
                <b>
                  {s().kills} / {s().deaths} / {s().assists}
                </b>
                <span>{kda(s())} KDA</span>
              </>
            )}
          </Show>
        </span>
        <span class="score cs">
          <Show when={l().cs}>
            {(cs) => (
              <>
                <b>{cs()} CS</b>
                <span>{(cs() / Math.max(1, l().seconds / 60)).toFixed(1)}/min</span>
              </>
            )}
          </Show>
        </span>
        <Show when={l().items}>
          {(items) => (
            <ul class="items" aria-label="Items">
              <For each={items()}>
                {(item) => (
                  <li ref={itemTip(item)}>
                    <img src={itemIcon(props.catalog.version, item.id)} alt={item.name} width="22" height="22" />
                  </li>
                )}
              </For>
              <For each={Array.from({ length: Math.max(0, 6 - items().length) }, (_, i) => i)}>
                {() => <li class="slot" aria-hidden="true" />}
              </For>
              <Show when={l().trinket} fallback={<li class="slot trinket" aria-hidden="true" />}>
                {(t) => (
                  <li class="trinket" ref={itemTip(t)}>
                    <img src={itemIcon(props.catalog.version, t().id)} alt={t().name} width="22" height="22" />
                  </li>
                )}
              </Show>
            </ul>
          )}
        </Show>
        <span class="score when">
          <b>{duration(l().seconds)}</b>
          <span>{ago(l().endedAt, props.now)}</span>
        </span>
        <Icon name={"onOpen" in props ? "right" : "down"} />
      </div>
      <Show when={"detail" in props && props.detail}>
        {(detail) => (
          <div class="game-detail" id={panel()} hidden={!open()}>
            <Show when={asked()}>
              <Show when={l().record}>
                {(record) => <GameHighlights game={record()} badges={l().badges} rarity={detail().rarity} />}
              </Show>
              <Show when={teams().length > 0 && teams()}>
                {(sources) => (
                  <Teams
                    sources={sources()}
                    catalog={props.catalog}
                    onOpenPlayer={detail().onOpenPlayer}
                    onOpenChampion={detail().onOpenChampion}
                  />
                )}
              </Show>
              <Show when={l().record}>
                {(record) => (
                  <GameReview game={record()} name={name} online={detail().online} onChange={detail().onChange} />
                )}
              </Show>
            </Show>
          </div>
        )}
      </Show>
    </li>
  );
}

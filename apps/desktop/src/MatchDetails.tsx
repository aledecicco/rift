import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchMatchDetail, itemIcon, spellIcon } from "./api";
import { Icon } from "./icons";
import { ROLE_LABEL } from "./tier";
import type { Catalog, MatchDetailView, PlayerView, Region, RiotId, TeamView } from "./types";

interface Props {
  region: Region;
  /** The player whose profile the game was opened from. */
  riotId: string;
  matchId: string;
  catalog: Catalog;
  /** Opens another player's profile by Riot ID. */
  onOpenPlayer?: (riotId: string) => void;
}

/** 12,345 as 12.3K. */
const thousands = (n: number) => `${(n / 1000).toFixed(1)}K`;
const riotIdText = (id: RiotId) => `${id.game_name}#${id.tag_line}`;
const sum = (players: PlayerView[], of: (p: PlayerView) => number) => players.reduce((total, p) => total + of(p), 0);

/** The profile owner's team first, tinted as theirs, the other as the opponents'. */
function sides(detail: MatchDetailView): { team: TeamView; side: "ally" | "enemy" | null }[] {
  const ours = detail.teams.findIndex((t) => t.players.some((p) => p.owner));
  const [first, second] = ours === 1 ? [detail.teams[1], detail.teams[0]] : detail.teams;
  return [
    { team: first, side: ours < 0 ? null : "ally" },
    { team: second, side: ours < 0 ? null : "enemy" },
  ];
}

/**
 * A button that opens both teams of a game in a panel below it. The game loads on the first open
 * and stays loaded while the panel closes and opens again.
 */
export function GameDetails(props: Props) {
  const [open, setOpen] = createSignal(false);
  const [asked, setAsked] = createSignal(false);
  const panel = `game-${props.matchId}`;
  return (
    <>
      <button
        type="button"
        class="expand"
        aria-label="Game details"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={panel}
        onClick={() => {
          setAsked(true);
          setOpen(!open());
        }}
      >
        <Icon name="down" />
      </button>
      <div class="match-detail" id={panel} hidden={!open()}>
        <Show when={asked()}>
          <Scoreboards {...props} />
        </Show>
      </div>
    </>
  );
}

/** Both teams of one game, as two scoreboards. */
function Scoreboards(props: Props) {
  const detail = createMemo(() => fetchMatchDetail(props.region, props.riotId, props.matchId));
  const champion = (id: number) => props.catalog.champions.find((c) => c.id === id);

  const Player = (p: PlayerView) => (
    <tr aria-current={p.owner ? "true" : undefined}>
      <th scope="row">
        <div class="lineup-player">
          <span class="portrait">
            <Show when={champion(p.champion)} fallback={<span class="slot" />}>
              {(c) => <img src={championIcon(props.catalog.version, c().slug)} alt="" width="32" height="32" />}
            </Show>
            <span class="level" title="Champion level">
              {p.champion_level}
            </span>
          </span>
          <span class="lineup-spells">
            <For each={p.summoner_spells}>
              {(s) => <img src={spellIcon(props.catalog.version, s.image)} alt={s.name} width="15" height="15" />}
            </For>
          </span>
          <span class="who">
            <Show when={p.riot_id} fallback={<span class="name dim">Bot</span>}>
              {(id) => (
                <Show when={!p.owner && props.onOpenPlayer} fallback={<span class="name">{id().game_name}</span>}>
                  {(openPlayer) => (
                    <button type="button" class="name" onClick={() => openPlayer()(riotIdText(id()))}>
                      {id().game_name}
                    </button>
                  )}
                </Show>
              )}
            </Show>
            <small class="dim">
              {champion(p.champion)?.name ?? "Unknown"}
              {p.role ? ` · ${ROLE_LABEL[p.role]}` : ""}
            </small>
          </span>
        </div>
      </th>
      <td class="num">
        {p.kills} / {p.deaths} / {p.assists}
      </td>
      <td class="num">{p.creep_score}</td>
      <td class="num">{thousands(p.gold)}</td>
      <td class="num">{thousands(p.damage)}</td>
      <td>
        <ul class="items" aria-label="Items">
          <For each={p.items}>
            {(item) => (
              <li title={item.name}>
                <img src={itemIcon(props.catalog.version, item.id)} alt={item.name} width="22" height="22" />
              </li>
            )}
          </For>
          <For each={Array.from({ length: 6 - p.items.length }, (_, i) => i)}>
            {() => <li class="slot" aria-hidden="true" />}
          </For>
          <Show when={p.trinket} fallback={<li class="slot trinket" aria-hidden="true" />}>
            {(t) => (
              <li class="trinket" title={t().name}>
                <img src={itemIcon(props.catalog.version, t().id)} alt={t().name} width="22" height="22" />
              </li>
            )}
          </Show>
        </ul>
      </td>
    </tr>
  );

  return (
    <Errored fallback={(err) => <p class="error">Could not load this game. {String(err())}</p>}>
      <Loading fallback={<p class="meta">Loading…</p>}>
        <Show when={detail()} fallback={<p class="meta">Riot has no record of this game.</p>}>
          {(d) => (
            <div class="lineups">
              <For each={sides(d())}>
                {({ team, side }) => (
                  <table class={{ lineup: true, ally: side === "ally", enemy: side === "enemy" }}>
                    <caption>
                      <span class="third">
                        <b>{team.win ? "Victory" : "Defeat"}</b>
                        <span>
                          {sum(team.players, (p) => p.kills)} / {sum(team.players, (p) => p.deaths)} /{" "}
                          {sum(team.players, (p) => p.assists)}
                        </span>
                      </span>
                      <span class="third">
                        <b>Gold</b>
                        <span>{thousands(sum(team.players, (p) => p.gold))}</span>
                      </span>
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Player</th>
                        <th scope="col" class="num">
                          K / D / A
                        </th>
                        <th scope="col" class="num">
                          CS
                        </th>
                        <th scope="col" class="num">
                          Gold
                        </th>
                        <th scope="col" class="num">
                          Damage
                        </th>
                        <th scope="col">Items</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={team.players}>{Player}</For>
                    </tbody>
                  </table>
                )}
              </For>
            </div>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}

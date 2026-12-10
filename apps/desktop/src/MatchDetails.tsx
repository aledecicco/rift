import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchMatchDetail, itemIcon, spellIcon } from "./api";
import { riotIdText } from "./profile";
import { ROLE_LABEL } from "./tier";
import type { Catalog, MatchDetailView, PlayerView, Region, TeamView } from "./types";

interface Props {
  region: Region;
  /** The player whose game it is, by Riot ID: their team comes first and their line is marked. */
  owner: string;
  matchId: string;
  catalog: Catalog;
  /** Opens another player's profile by Riot ID. */
  onOpenPlayer?: (riotId: string) => void;
  /** Opens a champion's page. */
  onOpenChampion?: (slug: string) => void;
}

/** 12,345 as 12.3K. */
const thousands = (n: number) => `${(n / 1000).toFixed(1)}K`;
const sum = (players: PlayerView[], of: (p: PlayerView) => number) => players.reduce((total, p) => total + of(p), 0);

/** The owner's team first, tinted as theirs, the other as the opponents'. */
function sides(detail: MatchDetailView): { team: TeamView; side: "ally" | "enemy" | null }[] {
  const ours = detail.teams.findIndex((t) => t.players.some((p) => p.owner));
  const [first, second] = ours === 1 ? [detail.teams[1], detail.teams[0]] : detail.teams;
  return [
    { team: first, side: ours < 0 ? null : "ally" },
    { team: second, side: ours < 0 ? null : "enemy" },
  ];
}

/** Both teams of one game, as two scoreboards. */
export function Teams(props: Props) {
  const detail = createMemo(() => fetchMatchDetail(props.region, props.owner, props.matchId));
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
              <Show
                when={props.onOpenChampion && champion(p.champion)}
                fallback={champion(p.champion)?.name ?? "Unknown"}
              >
                {(c) => (
                  <button type="button" class="name" onClick={() => props.onOpenChampion?.(c().slug)}>
                    {c().name}
                  </button>
                )}
              </Show>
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

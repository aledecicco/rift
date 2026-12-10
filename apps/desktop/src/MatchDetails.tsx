import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championArt, fetchMatchDetail, fetchRecordedTeams, itemIcon, spellIcon } from "./api";
import { riotIdText } from "./profile";
import { ROLE_LABEL } from "./tier";
import type { Catalog, PlayerView, Region, Teams as Sides, TeamView } from "./types";

/** Where a game's teams come from: the player's own record of it, or Riot's. */
export type TeamsSource =
  | { kind: "recorded"; endedAt: number }
  /** Riot's record, asked with the Riot ID of the player whose game it is. */
  | { kind: "riot"; region: Region; owner: string; matchId: string };

/** Both teams from either source, the same shape; null when there is no record of the game. */
const load = (source: TeamsSource): Promise<Sides | null> =>
  source.kind === "recorded"
    ? fetchRecordedTeams(source.endedAt)
    : fetchMatchDetail(source.region, source.owner, source.matchId).then((d) => d?.teams ?? null);

interface Props {
  source: TeamsSource;
  catalog: Catalog;
  /** Opens another player's profile by Riot ID. */
  onOpenPlayer?: (riotId: string) => void;
  /** Opens a champion's page. */
  onOpenChampion?: (slug: string) => void;
}

/** 12,345 as 12.3K. */
const thousands = (n: number) => `${(n / 1000).toFixed(1)}K`;
const sum = (players: PlayerView[], of: (p: PlayerView) => number) => players.reduce((total, p) => total + of(p), 0);
const RESULT = { true: "Victory", false: "Defeat", null: "Score" } as const;

/** The owner's team first, tinted as theirs, the other as the opponents'. */
function sides(teams: Sides): { team: TeamView; side: "ally" | "enemy" | null }[] {
  const ours = teams.findIndex((t) => t.players.some((p) => p.owner));
  const [first, second] = ours === 1 ? [teams[1], teams[0]] : teams;
  return [
    { team: first, side: ours < 0 ? null : "ally" },
    { team: second, side: ours < 0 ? null : "enemy" },
  ];
}

/**
 * Both teams of one game, as two scoreboards. A number the game did not show, such as gold before
 * the client's end-of-game stats, leaves its column out.
 */
export function Teams(props: Props) {
  const teams = createMemo(() => load(props.source));
  const champion = (id: number) => props.catalog.champions.find((c) => c.id === id);

  const Player = (p: PlayerView, shown: () => { gold: boolean; damage: boolean }) => (
    <tr aria-current={p.owner ? "true" : undefined}>
      <th scope="row">
        <div class="lineup-player">
          <span class="portrait">
            <Show when={champion(p.champion)} fallback={<span class="slot" />}>
              {(c) => <img src={championArt("tiles", c().slug, p.skin)} alt="" width="32" height="32" />}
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
      <Show when={shown().gold}>
        <td class="num">{p.gold === null ? "" : thousands(p.gold)}</td>
      </Show>
      <Show when={shown().damage}>
        <td class="num">{p.damage === null ? "" : thousands(p.damage)}</td>
      </Show>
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
        <Show
          when={teams()}
          fallback={props.source.kind === "riot" ? <p class="meta">Riot has no record of this game.</p> : null}
        >
          {(t) => {
            const players = () => t().flatMap((team) => team.players);
            const shown = () => ({
              gold: players().some((p) => p.gold !== null),
              damage: players().some((p) => p.damage !== null),
            });
            return (
              <div class="lineups">
                <For each={sides(t())}>
                  {({ team, side }) => (
                    <table class={{ lineup: true, ally: side === "ally", enemy: side === "enemy" }}>
                      <caption>
                        <span class="third">
                          <b>{RESULT[`${team.win}`]}</b>
                          <span>
                            {sum(team.players, (p) => p.kills)} / {sum(team.players, (p) => p.deaths)} /{" "}
                            {sum(team.players, (p) => p.assists)}
                          </span>
                        </span>
                        <Show when={shown().gold}>
                          <span class="third">
                            <b>Gold</b>
                            <span>{thousands(sum(team.players, (p) => p.gold ?? 0))}</span>
                          </span>
                        </Show>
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
                          <Show when={shown().gold}>
                            <th scope="col" class="num">
                              Gold
                            </th>
                          </Show>
                          <Show when={shown().damage}>
                            <th scope="col" class="num">
                              Damage
                            </th>
                          </Show>
                          <th scope="col">Items</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={team.players}>{(p) => Player(p, shown)}</For>
                      </tbody>
                    </table>
                  )}
                </For>
              </div>
            );
          }}
        </Show>
      </Loading>
    </Errored>
  );
}

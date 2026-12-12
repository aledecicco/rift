import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championArt, fetchHistoryTeams, fetchMatchDetail, fetchRecordedTeams, itemIcon, spellIcon } from "./api";
import { riotIdText } from "./profile";
import { itemTip, tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import type { Catalog, PlayerView, Region, Teams as Sides, TeamView } from "./types";

/** Where a game's teams come from: the player's own record of it, the client's match history, or Riot's record. */
export type TeamsSource =
  | { kind: "recorded"; endedAt: number }
  /** One of the player's games in the client's match history, their line marked. */
  | { kind: "history"; matchId: string }
  /** Riot's record, asked with the Riot ID of the player whose game it is. */
  | { kind: "riot"; region: Region; owner: string; matchId: string };

/** Both teams from one source, the same shape from each; null when it has no record of the game. */
const ask = (source: TeamsSource): Promise<Sides | null> => {
  switch (source.kind) {
    case "recorded":
      return fetchRecordedTeams(source.endedAt);
    case "history":
      return fetchHistoryTeams(source.matchId);
    case "riot":
      return fetchMatchDetail(source.region, source.owner, source.matchId).then((d) => d?.teams ?? null);
  }
};

/** Both teams from the first source that has them. A source that fails gives way to the next; the last one's failure shows. */
async function load([source, ...rest]: TeamsSource[]): Promise<Sides | null> {
  if (!source) return null;
  const teams = await ask(source).catch((err: unknown) => {
    if (rest.length === 0) throw err;
    return null;
  });
  return teams ?? load(rest);
}

interface Props {
  /** Where the teams come from, tried in order. */
  sources: TeamsSource[];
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
const count = (n: number | null) => (n === null ? null : String(n));
export const big = (n: number | null) => (n === null ? null : thousands(n));

/**
 * The numbers a scoreboard may carry after the score and farm, in order. A column shows when the
 * game showed it for anyone: the live game shows no one's gold, damage or wards.
 */
const COLUMNS: { label: string; title: string; value: (p: PlayerView) => string | null }[] = [
  { label: "Gold", title: "Gold earned", value: (p) => big(p.gold) },
  { label: "Damage", title: "Damage to champions", value: (p) => big(p.damage) },
  { label: "Taken", title: "Damage taken", value: (p) => big(p.damage_taken) },
  { label: "Towers", title: "Damage to towers", value: (p) => big(p.damage_turrets ?? null) },
  {
    label: "Objectives",
    title: "Damage to towers, inhibitors and epic monsters",
    value: (p) => big(p.damage_objectives ?? null),
  },
  { label: "Vision", title: "Vision score", value: (p) => count(p.vision) },
  {
    label: "Wards",
    title: "Wards placed / destroyed",
    value: (p) => (p.wards_placed === null ? null : `${p.wards_placed} / ${p.wards_killed ?? 0}`),
  },
];
type Column = (typeof COLUMNS)[number];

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
 * Both teams of one game, as two scoreboards. A number the game did not show, such as gold in the
 * live game's last scoreboard, leaves its column out.
 */
export function Teams(props: Props) {
  const teams = createMemo(() => load(props.sources));
  const champion = (id: number) => props.catalog.champions.find((c) => c.id === id);

  const Player = (p: PlayerView, shown: () => Column[]) => (
    <tr aria-current={p.owner ? "true" : undefined}>
      <th scope="row">
        <div class="lineup-player">
          <span class="portrait">
            <Show when={champion(p.champion)} fallback={<span class="slot" />}>
              {(c) => <img src={championArt("tiles", c().slug, p.skin)} alt="" width="32" height="32" />}
            </Show>
            <span class="level" ref={tip(() => "Champion level")}>
              {p.champion_level}
            </span>
          </span>
          <span class="lineup-spells">
            <For each={p.summoner_spells}>
              {(s) => (
                <img
                  ref={tip(() => s.name)}
                  src={spellIcon(props.catalog.version, s.image)}
                  alt={s.name}
                  width="15"
                  height="15"
                />
              )}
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
      <For each={shown()}>{(column) => <td class="num">{column.value(p) ?? ""}</td>}</For>
      <td>
        <ul class="items" aria-label="Items">
          <For each={p.items}>
            {(item) => (
              <li ref={itemTip(item)}>
                <img src={itemIcon(props.catalog.version, item.id)} alt={item.name} width="22" height="22" />
              </li>
            )}
          </For>
          <For each={Array.from({ length: 6 - p.items.length }, (_, i) => i)}>
            {() => <li class="slot" aria-hidden="true" />}
          </For>
          <Show when={p.trinket} fallback={<li class="slot trinket" aria-hidden="true" />}>
            {(t) => (
              <li class="trinket" ref={itemTip(t)}>
                <img src={itemIcon(props.catalog.version, t().id)} alt={t().name} width="22" height="22" />
              </li>
            )}
          </Show>
        </ul>
      </td>
    </tr>
  );

  return (
    <Errored fallback={(err) => <p class="error">Could not load this game: {String(err())}</p>}>
      <Loading fallback={<p class="meta">Loading…</p>}>
        <Show
          when={teams()}
          fallback={props.sources.at(-1)?.kind === "riot" ? <p class="meta">No record of this game.</p> : null}
        >
          {(t) => {
            const players = () => t().flatMap((team) => team.players);
            const shown = () => COLUMNS.filter((column) => players().some((p) => column.value(p) !== null));
            const gold = () => players().some((p) => p.gold !== null);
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
                        <Show when={gold()}>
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
                          <For each={shown()}>
                            {(column) => (
                              <th scope="col" class="num" ref={tip(() => column.title)}>
                                {column.label}
                              </th>
                            )}
                          </For>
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

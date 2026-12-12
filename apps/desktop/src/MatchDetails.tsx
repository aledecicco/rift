import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchHistoryTeams, fetchMatchDetail, fetchRecordedTeams } from "./api";
import { championById } from "./catalog";
import { ChampionIcon, ItemSlots, SpellIcon } from "./GameIcons";
import { riotIdText } from "./profile";
import { failed, Skeleton } from "./States";
import { nextSort, type Sort, SortHeader, sortBy } from "./sort";
import { tip } from "./Tooltip";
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
const COLUMNS: {
  label: string;
  title: string;
  value: (p: PlayerView) => string | null;
  /** What the column sorts by. */
  number: (p: PlayerView) => number | null;
}[] = [
  { label: "Gold", title: "Gold earned", value: (p) => big(p.gold), number: (p) => p.gold },
  { label: "Damage", title: "Damage to champions", value: (p) => big(p.damage), number: (p) => p.damage },
  { label: "Taken", title: "Damage taken", value: (p) => big(p.damage_taken), number: (p) => p.damage_taken },
  {
    label: "Towers",
    title: "Damage to towers",
    value: (p) => big(p.damage_turrets ?? null),
    number: (p) => p.damage_turrets ?? null,
  },
  {
    label: "Objectives",
    title: "Damage to towers, inhibitors and epic monsters",
    value: (p) => big(p.damage_objectives ?? null),
    number: (p) => p.damage_objectives ?? null,
  },
  { label: "Vision", title: "Vision score", value: (p) => count(p.vision), number: (p) => p.vision },
  {
    label: "Wards",
    title: "Wards placed / destroyed",
    value: (p) => (p.wards_placed === null ? null : `${p.wards_placed} / ${p.wards_killed ?? 0}`),
    number: (p) => p.wards_placed,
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
  const champion = (id: number) => championById(props.catalog, id);

  // Both lineups sort by the same column; unsorted, each stands in lane order.
  const [sort, setSort] = createSignal<Sort | null>(null);
  const by = (column: string) => setSort(nextSort(sort(), column, true));
  const Player = (p: PlayerView, shown: () => Column[]) => (
    <tr aria-current={p.owner ? "true" : undefined}>
      <th scope="row">
        <div class="lineup-player">
          <span class="portrait">
            <Show when={champion(p.champion)} fallback={<span class="slot" />}>
              {(c) => <ChampionIcon catalog={props.catalog} slug={c().slug} skin={p.skin} size={32} decorative />}
            </Show>
            <span class="level" ref={tip(() => "Champion level")}>
              {p.champion_level}
            </span>
          </span>
          <span class="lineup-spells">
            <For each={p.summoner_spells}>
              {(s) => <SpellIcon spell={s} version={props.catalog.version} size={15} />}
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
        <ItemSlots items={p.items} trinket={p.trinket} version={props.catalog.version} />
      </td>
    </tr>
  );

  return (
    <Errored fallback={failed("Could not load this game.")}>
      <Loading fallback={<Skeleton label="Loading…" rows={2} height={332} />}>
        <Show
          when={teams()}
          fallback={props.sources.at(-1)?.kind === "riot" ? <p class="meta">No record of this game.</p> : null}
        >
          {(t) => {
            const players = () => t().flatMap((team) => team.players);
            const shown = () => COLUMNS.filter((column) => players().some((p) => column.value(p) !== null));
            const gold = () => players().some((p) => p.gold !== null);
            /** What a column sorts a lineup by: the score by kills and assists per death. */
            const number = (p: PlayerView, column: string) => {
              if (column === "K / D / A") return (p.kills + p.assists) / Math.max(1, p.deaths);
              if (column === "CS") return p.creep_score;
              return COLUMNS.find((c) => c.label === column)?.number(p) ?? null;
            };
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
                          <SortHeader
                            column="K / D / A"
                            sort={sort()}
                            onSort={by}
                            ref={tip(() => "Kills and assists per death")}
                          >
                            K / D / A
                          </SortHeader>
                          <SortHeader column="CS" sort={sort()} onSort={by}>
                            CS
                          </SortHeader>
                          <For each={shown()}>
                            {(column) => (
                              <SortHeader column={column.label} sort={sort()} onSort={by} ref={tip(() => column.title)}>
                                {column.label}
                              </SortHeader>
                            )}
                          </For>
                          <th scope="col">Items</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={sortBy(team.players, sort(), number)}>{(p) => Player(p, shown)}</For>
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

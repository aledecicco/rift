import { createMemo, createSignal, createUniqueId, Errored, For, Loading, Show } from "solid-js";
import { fetchHistoryTeams, fetchMatchDetail, fetchRecordedTeams } from "./api";
import { championById } from "./catalog";
import { ChampionIcon, ItemSlots, SpellIcon } from "./GameIcons";
import { riotIdText } from "./profile";
import { failed, Skeleton } from "./States";
import { nextSort, type Sort, SortHeader, sortBy } from "./sort";
import { Tabs } from "./Tabs";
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

/** One number of a player's game: a column of the scoreboard, a chart beside it, or both. */
interface Stat {
  label: string;
  title: string;
  /** What the title leaves unsaid. */
  note?: string;
  value: (p: PlayerView) => string | null;
  /** What it sorts and charts by; null when the game did not show it. */
  number: (p: PlayerView) => number | null;
}

/** The scoreboard's own numbers after the score and farm. */
const COLUMNS: Stat[] = [
  { label: "Gold", title: "Gold earned", value: (p) => big(p.gold), number: (p) => p.gold },
  { label: "Damage", title: "Damage to champions", value: (p) => big(p.damage), number: (p) => p.damage },
];

/** The numbers that go to the charts, leaving the scoreboard room to read. */
const EXTRAS: Stat[] = [
  { label: "Taken", title: "Damage taken", value: (p) => big(p.damage_taken), number: (p) => p.damage_taken },
  {
    label: "Towers",
    title: "Damage to towers",
    value: (p) => big(p.damage_turrets ?? null),
    number: (p) => p.damage_turrets ?? null,
  },
  {
    label: "Objectives",
    title: "Damage to objectives",
    note: "Towers, inhibitors and epic monsters",
    value: (p) => big(p.damage_objectives ?? null),
    number: (p) => p.damage_objectives ?? null,
  },
  { label: "Vision", title: "Vision score", value: (p) => count(p.vision), number: (p) => p.vision },
  { label: "Wards", title: "Wards placed", value: (p) => count(p.wards_placed), number: (p) => p.wards_placed },
  {
    label: "Cleared",
    title: "Wards destroyed",
    value: (p) => count(p.wards_killed),
    number: (p) => p.wards_killed,
  },
];

const VIEWS = ["Scoreboard", "Charts"] as const;
type View = (typeof VIEWS)[number];
type Column = Stat;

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
 * Both teams of one game: two scoreboards with the numbers a game is read by, and every other
 * number as a chart of all ten players on its own tab. A number the game did not show, such as gold
 * in the live game's last scoreboard, is left out; a game with one number to chart keeps it as a
 * column and has no tabs.
 */
export function Teams(props: Props) {
  const teams = createMemo(() => load(props.sources));
  const champion = (id: number) => championById(props.catalog, id);

  // Both lineups sort by the same column; unsorted, each stands in lane order.
  const [sort, setSort] = createSignal<Sort | null>(null);
  const by = (column: string) => setSort(nextSort(sort(), column, true));
  const [view, setView] = createSignal<View>("Scoreboard");
  const panel = createUniqueId();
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
            const has = (stat: Stat) => players().some((p) => stat.number(p) !== null);
            const extras = () => EXTRAS.filter(has);
            const tabbed = () => extras().length > 1;
            const shown = () => [...COLUMNS.filter(has), ...(tabbed() ? [] : extras())];
            const charted = () => [...COLUMNS.filter(has).reverse(), ...extras()];
            const gold = () => players().some((p) => p.gold !== null);
            /** What a column sorts a lineup by: the score by kills and assists per death. */
            const number = (p: PlayerView, column: string) => {
              if (column === "K / D / A") return (p.kills + p.assists) / Math.max(1, p.deaths);
              if (column === "CS") return p.creep_score;
              return (
                shown()
                  .find((c) => c.label === column)
                  ?.number(p) ?? null
              );
            };
            /** A team's result and score, and its gold where the game showed it, as lower thirds. */
            const Result = (team: TeamView) => (
              <>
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
              </>
            );
            const Chart = (stat: Stat) => {
              const most = () => Math.max(1, ...players().map((p) => stat.number(p) ?? 0));
              return (
                <section class="stat-chart">
                  <h4 ref={stat.note ? tip(() => stat.note) : undefined}>{stat.title}</h4>
                  <For each={sides(t())}>
                    {({ team, side }) => (
                      <ol class={{ ally: side === "ally", enemy: side === "enemy" }}>
                        <For each={team.players}>
                          {(p) => (
                            <li
                              aria-current={p.owner ? "true" : undefined}
                              ref={tip(() => p.riot_id?.game_name ?? "Bot")}
                            >
                              <Show when={champion(p.champion)} fallback={<span class="slot" />}>
                                {(c) => (
                                  <ChampionIcon
                                    catalog={props.catalog}
                                    slug={c().slug}
                                    skin={p.skin}
                                    size={20}
                                    tip={false}
                                  />
                                )}
                              </Show>
                              <span class="track">
                                <span style={{ width: `${((stat.number(p) ?? 0) / most()) * 100}%` }} />
                              </span>
                              <span class="num">{stat.value(p) ?? ""}</span>
                            </li>
                          )}
                        </For>
                      </ol>
                    )}
                  </For>
                </section>
              );
            };
            return (
              <div class="lineups">
                <Show when={tabbed()}>
                  <Tabs
                    class="lineup-views"
                    label="Game numbers"
                    tabs={VIEWS}
                    selected={view()}
                    onSelect={setView}
                    id={(v) => `${panel}-${v}`}
                    controls={panel}
                  >
                    {(v) => v}
                  </Tabs>
                </Show>
                <Show when={tabbed() && view() === "Charts"}>
                  <div id={panel} role="tabpanel" aria-labelledby={`${panel}-Charts`}>
                    <p class="lineup-key">
                      <For each={sides(t())}>
                        {({ team, side }) => (
                          <span class={{ ally: side === "ally", enemy: side === "enemy" }}>{Result(team)}</span>
                        )}
                      </For>
                    </p>
                    <div class="stat-charts">
                      <For each={charted()}>{Chart}</For>
                    </div>
                  </div>
                </Show>
                <For each={tabbed() && view() === "Charts" ? [] : sides(t())}>
                  {({ team, side }) => (
                    <table class={{ lineup: true, ally: side === "ally", enemy: side === "enemy" }}>
                      <caption>{Result(team)}</caption>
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

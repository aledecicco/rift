import { createMemo, createSignal, Errored, For, Loading, onCleanup, Show } from "solid-js";
import {
  championIcon,
  fetchCatalog,
  fetchChampSelect,
  fetchLiveGame,
  fetchStats,
  onChampSelect,
  onLiveGame,
} from "./api";
import { BoardsPage } from "./BoardsPage";
import { ChampionPage } from "./ChampionPage";
import { ChampSelectPanel } from "./ChampSelectPanel";
import { DraftHelp } from "./DraftHelp";
import { GamesPage } from "./GamesPage";
import { GoalCard } from "./GoalCard";
import { InsightsPage } from "./InsightsPage";
import { LanePlan } from "./LanePlan";
import { LiveGamePanel } from "./LiveGamePanel";
import { PatchNotesPage } from "./PatchNotesPage";
import { PlayButton } from "./PlayButton";
import { ProfilePage } from "./ProfilePage";
import { SignIn } from "./SignIn";
import {
  intervalText,
  percent,
  ROLE_LABEL,
  type SortKey,
  sortRows,
  TIER_RULE,
  tierRows,
  titleCase,
  withMargin,
} from "./tier";
import {
  type ChampSelect,
  type LivePlayer,
  RANKS,
  type RankFilter,
  REGIONS,
  type Region,
  ROLES,
  type Role,
} from "./types";
import { UpdateBanner } from "./UpdateBanner";

export function App() {
  const [rank, setRank] = createSignal<RankFilter>("ALL");
  const [role, setRole] = createSignal<Role | null>(null);
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<SortKey>("winLow");
  const [selected, setSelected] = createSignal<string | null>(null);
  const [champSelect, setChampSelect] = createSignal<ChampSelect | null>(null);
  const [region, setRegion] = createSignal<Region>("EUW1");
  const [riotId, setRiotId] = createSignal("");
  const [player, setPlayer] = createSignal<{ region: Region; riotId: string } | null>(null);

  /** A page that replaces the champion list, or `null` for the list itself. */
  const [page, setPage] = createSignal<"patch-notes" | "games" | "insights" | "boards" | null>(null);

  const openChampion = (slug: string) => {
    setPage(null);
    setPlayer(null);
    setSelected(slug);
  };
  const searchPlayer = (e: SubmitEvent) => {
    e.preventDefault();
    if (!riotId().trim()) return;
    setPage(null);
    setPlayer({ region: region(), riotId: riotId().trim() });
  };

  // Listen before reading the current state, so no change between the two is missed.
  const stopListening = onChampSelect(setChampSelect).then((stop) => {
    fetchChampSelect().then(setChampSelect, () => {});
    return stop;
  });
  const [liveGame, setLiveGame] = createSignal<LivePlayer[] | null>(null);
  const stopLiveGame = onLiveGame(setLiveGame).then((stop) => {
    fetchLiveGame().then(setLiveGame, () => {});
    return stop;
  });
  onCleanup(() => {
    stopListening.then((stop) => stop());
    stopLiveGame.then((stop) => stop());
  });

  const catalog = createMemo(() => fetchCatalog());
  const stats = createMemo(() => fetchStats(rank()));

  const allRows = createMemo(() => tierRows(catalog(), stats().snapshot));
  const rows = createMemo(() => sortRows(allRows(), { role: role(), query: query(), sort: sort() }));

  const SortHeader = (props: { key: SortKey; label: string; title?: string }) => (
    <th class="num">
      <button
        type="button"
        class={["sort", { active: sort() === props.key }]}
        title={props.title}
        onClick={() => setSort(props.key)}
      >
        {props.label}
      </button>
    </th>
  );

  return (
    <div class="app">
      <UpdateBanner />
      <header>
        <h1>Rift</h1>
        <Errored fallback={null}>
          <Loading fallback={null}>
            <span class="meta">Patch {catalog().patch}</span>
            <button type="button" class="link" onClick={() => setPage("patch-notes")}>
              What changed
            </button>
            <button type="button" class="link" onClick={() => setPage("games")}>
              Your games
            </button>
            <button type="button" class="link" onClick={() => setPage("insights")}>
              Insights
            </button>
            <button type="button" class="link" onClick={() => setPage("boards")}>
              Boards
            </button>
            <SignIn />
            <Show when={stats().mocked}>
              <span class="badge" title="No stats server configured. Set RIFT_STATS_URL to use real data.">
                Mock stats
              </span>
            </Show>
          </Loading>
        </Errored>
        <form class="player-search" aria-label="Find a player" onSubmit={searchPlayer}>
          <select aria-label="Region" value={region()} onChange={(e) => setRegion(e.currentTarget.value as Region)}>
            <For each={REGIONS}>{(r) => <option value={r}>{r}</option>}</For>
          </select>
          <input
            type="search"
            aria-label="Riot ID"
            placeholder="Name#TAG"
            value={riotId()}
            onInput={(e) => setRiotId(e.currentTarget.value)}
          />
          <button type="submit">Find player</button>
        </form>
      </header>

      <nav class="filters">
        <div class="roles">
          <button type="button" class={{ active: role() === null }} onClick={() => setRole(null)}>
            All roles
          </button>
          <For each={ROLES}>
            {(r) => (
              <button type="button" class={{ active: role() === r }} onClick={() => setRole(r)}>
                {ROLE_LABEL[r]}
              </button>
            )}
          </For>
        </div>
        <select aria-label="Rank" value={rank()} onChange={(e) => setRank(e.currentTarget.value as RankFilter)}>
          <For each={RANKS}>{(r) => <option value={r}>{r === "ALL" ? "All ranks" : titleCase(r)}</option>}</For>
        </select>
        <input
          type="search"
          placeholder="Search champion"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </nav>

      <main>
        <Errored fallback={(err) => <p class="error">Could not load data. {String(err())}</p>}>
          <Loading fallback={<p class="meta">Loading champions…</p>}>
            <Show when={champSelect()}>
              {(select) => (
                <>
                  <ChampSelectPanel select={select()} catalog={catalog()} onOpen={openChampion} />
                  <DraftHelp
                    select={select()}
                    catalog={catalog()}
                    snapshot={stats().snapshot}
                    rank={rank()}
                    onOpen={openChampion}
                  />
                </>
              )}
            </Show>
            <Show when={liveGame()}>
              {(players) => (
                <>
                  <LanePlan players={players()} catalog={catalog()} rank={rank()} />
                  <LiveGamePanel
                    players={players()}
                    region={region()}
                    catalog={catalog()}
                    onOpenPlayer={(riotId) => setPlayer({ region: region(), riotId })}
                  />
                </>
              )}
            </Show>
            <Show
              when={page() === null}
              fallback={
                page() === "games" ? (
                  <GamesPage catalog={catalog()} snapshot={stats().snapshot} onBack={() => setPage(null)} />
                ) : page() === "insights" ? (
                  <InsightsPage catalog={catalog()} onBack={() => setPage(null)} />
                ) : page() === "boards" ? (
                  <BoardsPage catalog={catalog()} onBack={() => setPage(null)} />
                ) : (
                  <PatchNotesPage catalog={catalog()} onBack={() => setPage(null)} onOpen={openChampion} />
                )
              }
            >
              <Show
                when={player()}
                fallback={
                  <Show
                    when={selected()}
                    fallback={
                      <>
                        <PlayButton />
                        <GoalCard />
                        <table>
                          <thead>
                            <tr>
                              <th class="num">#</th>
                              <th>Champion</th>
                              <th>Role</th>
                              <SortHeader key="winLow" label="Tier" title={TIER_RULE} />
                              <SortHeader key="winRate" label="Win rate" />
                              <SortHeader key="pickRate" label="Pick rate" />
                              <SortHeader key="banRate" label="Ban rate" />
                              <SortHeader key="games" label="Games" />
                            </tr>
                          </thead>
                          <tbody>
                            <For each={rows()} keyed={(row) => `${row.champion.id}:${row.role}`}>
                              {(row, i) => (
                                <tr>
                                  <td class="num dim">{i() + 1}</td>
                                  <td class="champ">
                                    <img
                                      src={championIcon(catalog().version, row().champion.slug)}
                                      alt=""
                                      width="32"
                                      height="32"
                                      loading="lazy"
                                    />
                                    <button type="button" class="link" onClick={() => setSelected(row().champion.slug)}>
                                      {row().champion.name}
                                    </button>
                                  </td>
                                  <td class="dim">{ROLE_LABEL[row().role]}</td>
                                  <td class="num">
                                    <span
                                      class={["tier", row().tier ? `tier-${row().tier}` : "unsure"]}
                                      title={row().tier ? TIER_RULE : "Too few games to place it yet."}
                                    >
                                      {row().tier ?? "–"}
                                    </span>
                                  </td>
                                  <td
                                    class={[
                                      "num",
                                      { good: row().winLow >= 0.5, bad: row().winHigh < 0.5, dim: !row().tier },
                                    ]}
                                    title={intervalText(row())}
                                  >
                                    {withMargin(row())}
                                  </td>
                                  <td class="num">{percent(row().pickRate)}</td>
                                  <td class="num">{percent(row().banRate)}</td>
                                  <td class="num dim">{row().games.toLocaleString()}</td>
                                </tr>
                              )}
                            </For>
                          </tbody>
                        </table>
                      </>
                    }
                  >
                    {(slug) => (
                      <ChampionPage
                        slug={slug()}
                        version={catalog().version}
                        rank={rank()}
                        roles={allRows().filter((r) => r.champion.slug === slug())}
                        onBack={() => setSelected(null)}
                      />
                    )}
                  </Show>
                }
              >
                {(p) => (
                  <ProfilePage
                    region={p().region}
                    riotId={p().riotId}
                    catalog={catalog()}
                    onBack={() => setPlayer(null)}
                    onOpen={openChampion}
                  />
                )}
              </Show>
            </Show>
          </Loading>
        </Errored>
      </main>

      <footer>
        Rift isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially
        involved in producing or managing Riot Games properties. Riot Games, and all associated properties are
        trademarks or registered trademarks of Riot Games, Inc.
      </footer>
    </div>
  );
}

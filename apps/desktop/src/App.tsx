import { createMemo, createSignal, Errored, For, Loading, onCleanup, Show } from "solid-js";
import { championIcon, fetchCatalog, fetchChampSelect, fetchStats, onChampSelect } from "./api";
import { ChampionPage } from "./ChampionPage";
import { ChampSelectPanel } from "./ChampSelectPanel";
import { percent, ROLE_LABEL, type SortKey, sortRows, tierRows, titleCase } from "./tier";
import { type ChampSelect, RANKS, type RankFilter, ROLES, type Role } from "./types";
import { UpdateBanner } from "./UpdateBanner";

export function App() {
  const [rank, setRank] = createSignal<RankFilter>("ALL");
  const [role, setRole] = createSignal<Role | null>(null);
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<SortKey>("winRate");
  const [selected, setSelected] = createSignal<string | null>(null);
  const [champSelect, setChampSelect] = createSignal<ChampSelect | null>(null);

  // Listen before reading the current state, so no change between the two is missed.
  const stopListening = onChampSelect(setChampSelect).then((stop) => {
    fetchChampSelect().then(setChampSelect, () => {});
    return stop;
  });
  onCleanup(() => {
    stopListening.then((stop) => stop());
  });

  const catalog = createMemo(() => fetchCatalog());
  const stats = createMemo(() => fetchStats(rank()));

  const allRows = createMemo(() => tierRows(catalog(), stats().snapshot));
  const rows = createMemo(() => sortRows(allRows(), { role: role(), query: query(), sort: sort() }));

  const SortHeader = (props: { key: SortKey; label: string }) => (
    <th class="num">
      <button type="button" class={["sort", { active: sort() === props.key }]} onClick={() => setSort(props.key)}>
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
            <Show when={stats().mocked}>
              <span class="badge" title="No stats server configured. Set RIFT_STATS_URL to use real data.">
                Mock stats
              </span>
            </Show>
          </Loading>
        </Errored>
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
        <select value={rank()} onChange={(e) => setRank(e.currentTarget.value as RankFilter)}>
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
              {(select) => <ChampSelectPanel select={select()} catalog={catalog()} onOpen={setSelected} />}
            </Show>
            <Show
              when={selected()}
              fallback={
                <table>
                  <thead>
                    <tr>
                      <th class="num">#</th>
                      <th>Champion</th>
                      <th>Role</th>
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
                          <td class={["num", { good: row().winRate >= 0.52, bad: row().winRate < 0.48 }]}>
                            {percent(row().winRate)}
                          </td>
                          <td class="num">{percent(row().pickRate)}</td>
                          <td class="num">{percent(row().banRate)}</td>
                          <td class="num dim">{row().games.toLocaleString()}</td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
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

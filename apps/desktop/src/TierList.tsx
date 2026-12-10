import { createMemo, createSignal, For } from "solid-js";
import { championIcon } from "./api";
import { Icon } from "./icons";
import { nextSort, percent, ROLE_LABEL, type Sort, type SortKey, sortRows, type TierRow, titleCase } from "./tier";
import { type Catalog, RANKS, type RankFilter, ROLES, type Role } from "./types";

interface Props {
  catalog: Catalog;
  rows: TierRow[];
  rank: RankFilter;
  onRank: (rank: RankFilter) => void;
  onOpen: (slug: string) => void;
}

/** Every champion in every role, sortable by any number either way. */
export function TierList(props: Props) {
  const [role, setRole] = createSignal<Role | null>(null);
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<Sort>({ key: "tier", direction: "descending" });
  const rows = createMemo(() => sortRows(props.rows, { role: role(), query: query(), sort: sort() }));

  const SortHeader = (h: { key: SortKey; label: string }) => {
    const active = () => sort().key === h.key;
    return (
      <th class="num" aria-sort={active() ? sort().direction : "none"}>
        <button type="button" class={["sort", { active: active() }]} onClick={() => setSort(nextSort(sort(), h.key))}>
          <Icon name={active() && sort().direction === "ascending" ? "up" : "down"} size={14} />
          {h.label}
        </button>
      </th>
    );
  };

  return (
    <article class="tier-list">
      <nav class="toolbar" aria-label="Filters">
        <fieldset class="segmented" aria-label="Role">
          <button type="button" aria-pressed={role() === null ? "true" : "false"} onClick={() => setRole(null)}>
            All roles
          </button>
          <For each={ROLES}>
            {(r) => (
              <button type="button" aria-pressed={role() === r ? "true" : "false"} onClick={() => setRole(r)}>
                {ROLE_LABEL[r]}
              </button>
            )}
          </For>
        </fieldset>
        <input
          type="search"
          aria-label="Search champion"
          placeholder="Search champion"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <fieldset class="segmented rank-filter" aria-label="Rank">
          <For each={RANKS}>
            {(r) => (
              <button type="button" aria-pressed={props.rank === r ? "true" : "false"} onClick={() => props.onRank(r)}>
                {r === "ALL" ? "All ranks" : titleCase(r)}
              </button>
            )}
          </For>
        </fieldset>
      </nav>
      <table>
        <thead>
          <tr>
            <th class="num">#</th>
            <th>Champion</th>
            <th>Role</th>
            <SortHeader key="tier" label="Tier" />
            <SortHeader key="winRate" label="Win rate" />
            <SortHeader key="pickRate" label="Pick" />
            <SortHeader key="banRate" label="Ban" />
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
                    src={championIcon(props.catalog.version, row().champion.slug)}
                    alt=""
                    width="28"
                    height="28"
                    loading="lazy"
                  />
                  <button type="button" class="link" onClick={() => props.onOpen(row().champion.slug)}>
                    {row().champion.name}
                  </button>
                </td>
                <td class="dim">{ROLE_LABEL[row().role]}</td>
                <td class="num">
                  <span class={["tier", row().tier ? `tier-${row().tier}` : "unsure"]}>{row().tier ?? "–"}</span>
                </td>
                <td class={["num", { good: row().winLow >= 0.5, bad: row().winHigh < 0.5, dim: !row().tier }]}>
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
    </article>
  );
}

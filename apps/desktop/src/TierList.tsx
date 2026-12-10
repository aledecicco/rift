import { createMemo, createSignal, For } from "solid-js";
import { championIcon } from "./api";
import { Icon, LANE_ICON } from "./icons";
import { nextSort, percent, ROLE_LABEL, type Sort, type SortKey, sortRows, type TierRow, titleCase } from "./tier";
import { type Catalog, RANKS, type RankFilter, ROLES, type Role } from "./types";

interface Props {
  catalog: Catalog;
  rows: TierRow[];
  /** The role shown; null for every role. */
  role: Role | null;
  onRole: (role: Role | null) => void;
  rank: RankFilter;
  onRank: (rank: RankFilter) => void;
  onOpen: (slug: string) => void;
}

/** Every champion in every role, sortable by any number either way. */
export function TierList(props: Props) {
  const [query, setQuery] = createSignal("");
  const [sort, setSort] = createSignal<Sort>({ key: "tier", direction: "descending" });
  const rows = createMemo(() => sortRows(props.rows, { role: props.role, query: query(), sort: sort() }));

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
          <button
            type="button"
            aria-pressed={props.role === null ? "true" : "false"}
            onClick={() => props.onRole(null)}
          >
            All roles
          </button>
          <For each={ROLES}>
            {(r) => (
              <button type="button" aria-pressed={props.role === r ? "true" : "false"} onClick={() => props.onRole(r)}>
                <Icon name={LANE_ICON[r]} />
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
            <SortHeader key="tier" label="Tier" />
            <th>Champion</th>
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
                <td class="num place">{i() + 1}</td>
                <td class="tier-cell">
                  <span class={["tier", row().tier ? `tier-${row().tier}` : "unsure"]}>{row().tier ?? "–"}</span>
                </td>
                <td>
                  <div class="name-plate">
                    <img
                      src={championIcon(props.catalog.version, row().champion.slug)}
                      alt=""
                      width="40"
                      height="40"
                      loading="lazy"
                    />
                    <button type="button" class="name" onClick={() => props.onOpen(row().champion.slug)}>
                      {row().champion.name}
                    </button>
                    <span class="role">
                      <Icon name={LANE_ICON[row().role]} size={14} />
                      {ROLE_LABEL[row().role]}
                    </span>
                  </div>
                </td>
                <td class={["num", "rate", { good: row().winLow >= 0.5, bad: row().winHigh < 0.5, dim: !row().tier }]}>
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

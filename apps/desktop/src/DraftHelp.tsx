import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchMatchups, fetchMyChampions } from "./api";
import { champions, damageOf, readComp } from "./comp";
import { banSuggestions, likelyOpponent, myRole, type Suggestion, suggest } from "./draft";
import { OpponentNotes } from "./OpponentNotes";
import { percent, ROLE_LABEL } from "./tier";
import type { Catalog, ChampionId, ChampSelect, RankFilter, StatsSnapshot } from "./types";

interface Props {
  select: ChampSelect;
  catalog: Catalog;
  snapshot: StatsSnapshot;
  rank: RankFilter;
  onOpen: (slug: string) => void;
}

/**
 * Three picks from the champions the player plays, each with its reason. A choice to make, never
 * a pick made for them, and only from what champion select already shows.
 */
export function DraftHelp(props: Props) {
  const role = () => myRole(props.select);
  const pool = createMemo(() => fetchMyChampions().catch((): ChampionId[] => []));
  const table = createMemo(() => {
    const r = role();
    return r && pool().length > 0 ? fetchMatchups(pool(), r, props.rank).catch(() => []) : Promise.resolve([]);
  });
  const champion = (id: ChampionId | null) => props.catalog.champions.find((c) => c.id === id);
  const opponent = () => {
    const r = role();
    return r ? champion(likelyOpponent(props.select, r, props.snapshot)) : undefined;
  };
  const comp = () =>
    readComp(
      champions(
        props.select.allies.filter((p) => !p.is_me).map((p) => p.champion),
        props.catalog.champions,
      ),
      champions(
        props.select.enemies.map((p) => p.champion),
        props.catalog.champions,
      ),
    );
  const banning = () => props.select.phase === "PLANNING" || props.select.allies.find((p) => p.is_me)?.acting === "ban";
  const bans = () => (banning() ? banSuggestions(props.select, props.snapshot) : []);
  const rate = (id: ChampionId) => {
    const row = props.snapshot.rows.find((r) => r.champion === id && r.role === role());
    return row ? percent(row.wins / row.games) : "";
  };
  const picks = () => suggest(props.select, pool(), props.snapshot, new Map(table().map((m) => [m.champion, m])));
  const reason = (s: Suggestion) => {
    if (s.matchup) {
      const vs = champion(s.matchup.opponent)?.name ?? "them";
      return `${percent(s.matchup.wins / s.matchup.games)} vs ${vs} · ${s.matchup.games.toLocaleString("en-US")} games`;
    }
    const r = role();
    return `${percent(s.wins / s.games)}${r ? ` as ${ROLE_LABEL[r]}` : ""} · ${s.games.toLocaleString("en-US")} games`;
  };

  return (
    <Show when={role()}>
      {(r) => (
        <section class="draft-help" aria-label="Picks from your champions">
          <h3>
            From your champions · {ROLE_LABEL[r()]}
            <Show when={opponent()}>{(o) => <span class="dim"> · vs {o().name}</span>}</Show>
          </h3>
          <Show when={opponent()}>
            {(o) => (
              <OpponentNotes
                opponent={o().slug}
                name={(slug) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug}
              />
            )}
          </Show>
          <Show when={bans().length > 0}>
            <div class="ban-picks">
              <span class="third">
                <b>Ban</b>
                <span>{ROLE_LABEL[r()]}</span>
              </span>
              <ol aria-label="Bans to consider">
                <For each={bans()}>
                  {(id) => (
                    <Show when={champion(id)}>
                      {(c) => (
                        <li>
                          <button type="button" onClick={() => props.onOpen(c().slug)}>
                            <img src={championIcon(props.catalog.version, c().slug)} alt="" width="32" height="32" />
                            <span class="name">{c().name}</span>
                            <span class="dim">{rate(id)}</span>
                          </button>
                        </li>
                      )}
                    </Show>
                  )}
                </For>
              </ol>
            </div>
          </Show>
          <Show when={comp().lines.length > 0}>
            <ul class="comp-read" aria-label="Team shapes">
              <For each={comp().lines}>{(line) => <li>{line}</li>}</For>
            </ul>
          </Show>
          <Errored fallback={<p class="meta">Rift could not read your champions from the client.</p>}>
            <Loading fallback={<p class="meta">Reading your champions…</p>}>
              <Show when={pool().length > 0} fallback={<p class="meta">No champions of yours to pick from yet.</p>}>
                <Show
                  when={picks().length > 0}
                  fallback={<p class="meta">None of your recent champions is free for this role.</p>}
                >
                  <ol class="suggestions">
                    <For each={picks()}>
                      {(s) => (
                        <Show when={champion(s.champion)}>
                          {(c) => (
                            <li>
                              <button type="button" class="link pick" onClick={() => props.onOpen(c().slug)}>
                                <img
                                  src={championIcon(props.catalog.version, c().slug)}
                                  alt=""
                                  width="32"
                                  height="32"
                                />
                                {c().name}
                              </button>
                              <span class="dim">{reason(s)}</span>
                              <Show when={comp().missing !== null && damageOf(c()) === comp().missing}>
                                <span class="tag">Balances your damage</span>
                              </Show>
                            </li>
                          )}
                        </Show>
                      )}
                    </For>
                  </ol>
                  <p class="meta">Ideas, not orders: the champion you play best is often the right pick.</p>
                </Show>
              </Show>
            </Loading>
          </Errored>
        </section>
      )}
    </Show>
  );
}

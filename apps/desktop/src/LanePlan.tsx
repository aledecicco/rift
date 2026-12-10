import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchBenchmark, fetchMatchups } from "./api";
import { lane, spikes } from "./lane";
import { OpponentNotes } from "./OpponentNotes";
import { clock } from "./PacePanel";
import { percent, winInterval } from "./tier";
import type { Catalog, LivePlayer, RankFilter } from "./types";

/** Minutes the spike timeline spans. */
const SPAN = 20 * 60;

/**
 * The plan for the player's lane, shown from the loading screen: the matchup this patch, when each
 * side usually completes its items, and the player's own record and notes against the opponent.
 * Before the game starts, from public numbers and the player's own games.
 */
export function LanePlan(props: { players: LivePlayer[]; catalog: Catalog; rank: RankFilter }) {
  const pair = () => lane(props.players);
  return (
    <Show when={pair()}>
      {(p) => {
        const role = () => p().me.position ?? "MIDDLE";
        const champion = (slug: string) => props.catalog.champions.find((c) => c.slug === slug);
        const name = (slug: string) => champion(slug)?.name ?? slug;
        const mine = createMemo(() => fetchBenchmark(p().me.champion, role(), props.rank).catch(() => null));
        const theirs = createMemo(() => fetchBenchmark(p().opponent.champion, role(), props.rank).catch(() => null));
        const matchup = createMemo(async () => {
          const id = champion(p().me.champion)?.id;
          const opponent = champion(p().opponent.champion)?.id;
          if (id === undefined || opponent === undefined) return null;
          const all = await fetchMatchups([id], role(), props.rank).catch(() => []);
          return all[0]?.opponents.find((o) => o.opponent === opponent) ?? null;
        });
        const timeline = () => spikes(mine(), theirs());
        return (
          <section class="lane-plan" aria-label="Lane plan">
            <h3>
              <img src={championIcon(props.catalog.version, p().me.champion)} alt="" width="28" height="28" />
              {name(p().me.champion)} <span class="dim">against</span> {name(p().opponent.champion)}
              <img src={championIcon(props.catalog.version, p().opponent.champion)} alt="" width="28" height="28" />
            </h3>
            <Errored fallback={null}>
              <Loading fallback={<p class="meta">Reading the matchup…</p>}>
                <Show when={matchup()}>
                  {(m) => (
                    <p class="thirds">
                      <span class="third">
                        <b>This patch</b>
                        <span>
                          {name(p().me.champion)} {percent(m().wins / m().games)}
                        </span>
                      </span>
                      <span class="dim">
                        likely {winInterval(m().wins, m().games).map(percent).join("–")} · {m().games} games
                      </span>
                    </p>
                  )}
                </Show>
                <Show when={timeline().length > 0}>
                  <ol class="spikes" aria-label="Item timeline">
                    <For each={timeline()}>
                      {(s) => (
                        <li
                          class={["spike", s.who]}
                          style={{ left: `${Math.min(100, (s.at / SPAN) * 100)}%` }}
                          title={`${s.who === "you" ? "You" : name(p().opponent.champion)}: item ${s.item} at ${clock(s.at)}`}
                        >
                          <span>
                            {s.who === "you" ? "You" : name(p().opponent.champion)}, {s.item === 1 ? "1st" : "2nd"} item
                            · {clock(s.at)}
                          </span>
                        </li>
                      )}
                    </For>
                  </ol>
                </Show>
              </Loading>
            </Errored>
            <OpponentNotes opponent={p().opponent.champion} name={name} />
          </section>
        );
      }}
    </Show>
  );
}

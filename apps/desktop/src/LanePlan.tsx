import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchBenchmark, fetchMatchups } from "./api";
import { championBySlug } from "./catalog";
import { clock, percent, whole } from "./format";
import { ChampionIcon } from "./GameIcons";
import { lane } from "./lane";
import { OpponentNotes } from "./OpponentNotes";
import { Skeleton } from "./States";
import type { Benchmark, Catalog, LivePlayer, RankFilter } from "./types";

/** Typical seconds into the game of the first and second core item, where known. */
const firstTwo = (b: Benchmark | null) => [b?.core_item_times[0]?.mid, b?.core_item_times[1]?.mid];
const time = (seconds: number | undefined) => (seconds === undefined ? "–" : clock(seconds));

/**
 * The plan for the player's lane, shown from the loading screen: the matchup this patch, when each
 * side usually completes its first two items, and the player's own record and notes against the
 * opponent. Before the game starts, from public numbers and the player's own games.
 */
export function LanePlan(props: {
  players: LivePlayer[];
  catalog: Catalog;
  rank: RankFilter;
  onOpen: (slug: string) => void;
}) {
  const pair = () => lane(props.players);
  return (
    <Show when={pair()}>
      {(p) => {
        const role = () => p().me.position ?? "MIDDLE";
        const champion = (slug: string) => championBySlug(props.catalog, slug);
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
        const times = () => [
          { side: "you", who: "You", at: firstTwo(mine()) },
          { side: "them", who: name(p().opponent.champion), at: firstTwo(theirs()) },
        ];
        return (
          <section class="lane-plan" aria-label="Lane plan">
            <h3>
              <span class="dim">vs</span>
              <button type="button" class="link pick" onClick={() => props.onOpen(p().opponent.champion)}>
                <ChampionIcon
                  catalog={props.catalog}
                  slug={p().opponent.champion}
                  skin={p().opponent.skin}
                  size={28}
                  decorative
                />
                {name(p().opponent.champion)}
              </button>
            </h3>
            <Errored fallback={null}>
              <Loading fallback={<Skeleton label="Reading the matchup…" rows={3} height={32} />}>
                <Show when={matchup()}>
                  {(m) => (
                    <p class="thirds">
                      <span class="third">
                        <b>Lane win rate</b>
                        <span>{percent(m().wins / m().games)}</span>
                      </span>
                      <span class="dim">this patch · {whole(m().games)} games</span>
                    </p>
                  )}
                </Show>
                <Show when={times().some((row) => row.at.some((t) => t !== undefined))}>
                  <table class="item-times" aria-label="Item times">
                    <thead>
                      <tr>
                        <th scope="col">Item times</th>
                        <th scope="col">1st</th>
                        <th scope="col">2nd</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={times()}>
                        {(row) => (
                          <tr class={row.side}>
                            <th scope="row">{row.who}</th>
                            <td>{time(row.at[0])}</td>
                            <td>{time(row.at[1])}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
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

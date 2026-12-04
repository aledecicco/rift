import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchBenchmark } from "./api";
import { ROLE_LABEL } from "./tier";
import type { RankFilter, Role, Spread } from "./types";

/** The minutes players compare themselves at. */
const MARKS = [10, 15, 20];
const ORDINAL = ["First", "Second", "Third", "Fourth"];

const range = (s: Spread, show: (n: number) => string) => `${show(s.low)}–${show(s.high)}`;
const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export const clock = (seconds: number) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** How games on this champion usually go, so a player can measure their own against it. */
export function PacePanel(props: { slug: string; lane: Role; rank: RankFilter }) {
  const benchmark = createMemo(() => fetchBenchmark(props.slug, props.lane, props.rank));
  return (
    <section class="pace-panel" aria-label="Typical pace">
      <h3>Typical pace · {ROLE_LABEL[props.lane]}</h3>
      <Errored fallback={(err) => <p class="error">Could not load the pace. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading…</p>}>
          <Show when={benchmark()} fallback={<p class="meta">Too few games recorded to show a pace yet.</p>}>
            {(b) => (
              <>
                <p class="meta">
                  The middle half of {b().games.toLocaleString("en-US")} games. The overlay compares your CS with this
                  as you play.
                </p>
                <table>
                  <thead>
                    <tr>
                      <th>Minute</th>
                      <th class="num">CS</th>
                      <th class="num">Gold</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={MARKS.filter((m) => b().cs[m - 1])}>
                      {(minute) => (
                        <tr>
                          <td>{minute}</td>
                          <td class="num">{range(b().cs[minute - 1] as Spread, whole)}</td>
                          <td class="num">
                            {b().gold[minute - 1] ? range(b().gold[minute - 1] as Spread, whole) : "–"}
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
                <Show when={b().core_item_times.length > 0}>
                  <ul class="item-times" aria-label="Core item timings">
                    <For each={b().core_item_times}>
                      {(time, i) => (
                        <li>
                          {ORDINAL[i()]} item by {clock(time.mid)} <span class="dim">({range(time, clock)})</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </>
            )}
          </Show>
        </Loading>
      </Errored>
    </section>
  );
}

import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchBenchmark } from "./api";
import { ROLE_LABEL } from "./tier";
import type { RankFilter, Role, Spread } from "./types";

/** The minutes players compare themselves at. */
const MARKS = [10, 15, 20];
const ORDINAL = ["First", "Second", "Third", "Fourth"];

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export const clock = (seconds: number) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** How games on this champion usually go, as the middle game: CS and gold by minute, and core item times. */
export function PacePanel(props: { slug: string; lane: Role; rank: RankFilter }) {
  const benchmark = createMemo(() => fetchBenchmark(props.slug, props.lane, props.rank));
  return (
    <section class="pace-panel" aria-label="Typical pace">
      <h3>Typical pace · {ROLE_LABEL[props.lane]}</h3>
      <Errored fallback={(err) => <p class="error">Could not load the pace. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading…</p>}>
          <Show when={benchmark()} fallback={<p class="meta">No pace for this rank yet.</p>}>
            {(b) => (
              <>
                <ul class="thirds" aria-label="Pace by minute">
                  <For each={MARKS.filter((m) => b().cs[m - 1])}>
                    {(minute) => (
                      <li class="third">
                        <b>{minute} min</b>
                        <span>
                          <small>CS</small> {whole((b().cs[minute - 1] as Spread).mid)}
                        </span>
                        <Show when={b().gold[minute - 1]}>
                          {(gold) => (
                            <span>
                              <small>Gold</small> {whole(gold().mid)}
                            </span>
                          )}
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={b().core_item_times.length > 0}>
                  <ul class="thirds" aria-label="Core item timings">
                    <For each={b().core_item_times}>
                      {(time, i) => (
                        <li class="third">
                          <b>{ORDINAL[i()]} item</b>
                          <span>{clock(time.mid)}</span>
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

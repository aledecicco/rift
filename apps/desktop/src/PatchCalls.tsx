import { createMemo, For, Loading, Show } from "solid-js";
import { fetchPatchCalls } from "./api";
import { callChip, calledRate, rateText, result, trackLabel } from "./calls";
import { whole } from "./format";
import { ChampionIcon } from "./GameIcons";
import { LineChart } from "./LineChart";
import { ROLE_LABEL } from "./tier";
import type { PatchCalls as Calls, Catalog, PatchCall } from "./types";

const RESULT = { right: "As predicted", wrong: "Not as predicted", close: "Too close to tell" };

const [TRACK_WIDTH, TRACK_HEIGHT] = [120, 28];

/** A call's win rate day by day: the real one as a line, the called one dashed, the one before faint. */
function Track(props: { call: PatchCall }) {
  const rules = () => {
    const called = calledRate(props.call);
    return [
      { class: "before", y: props.call.before.rate },
      ...(called === null ? [] : [{ class: "called", y: called }]),
    ];
  };
  return (
    <Show when={trackLabel(props.call)} fallback="–">
      {(label) => (
        <LineChart
          class="call-track"
          label={label()}
          width={TRACK_WIDTH}
          height={TRACK_HEIGHT}
          pad={1}
          lines={[{ points: props.call.track.map((d) => [d.day, d.rate] as const) }]}
          rules={rules()}
          says={(i) => `Day ${props.call.track[i]?.day} · ${rateText(props.call.track[i]?.rate ?? 0)}`}
        />
      )}
    </Show>
  );
}

/**
 * Crit's predictions for a patch: for each champion whose numbers changed, the win rate on the
 * patch before, the one Crit predicted from the patch's numbers alone, the one the patch's own
 * games show so far, that win rate day by day, and whether it went the way predicted. Under it,
 * how earlier patches' predictions went. Absent without the stats server, and when no champion's
 * numbers changed.
 */
export function PatchCalls(props: { catalog: Catalog; patch?: string; onOpen: (slug: string) => void }) {
  const calls = createMemo(() => fetchPatchCalls(props.patch).catch((): Calls | null => null));
  return (
    <Loading fallback={null}>
      <Show when={(calls()?.champions.length ?? 0) > 0 && calls()}>
        {(c) => (
          <section class="patch-calls" aria-label="Crit's predictions">
            <h3>Crit's predictions</h3>
            <p class="meta">
              Where Crit expected each changed champion's win rate to land on {c().to}, and where it is so far.
              <Show when={c().miss}>
                {(miss) => <> Its predictions usually land within {miss().toFixed(1)} points.</>}
              </Show>
            </p>
            <table>
              <thead>
                <tr>
                  <th scope="col">Champion</th>
                  <th scope="col">On {c().from}</th>
                  <th scope="col">Predicted</th>
                  <th scope="col">On {c().to}</th>
                  <th scope="col">Day by day</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                <For each={c().champions}>
                  {(call) => (
                    <tr>
                      <th scope="row">
                        <button type="button" class="note-head" onClick={() => props.onOpen(call.slug)}>
                          <ChampionIcon catalog={props.catalog} slug={call.slug} size={32} decorative />
                          {call.name}
                          <span class="dim">{ROLE_LABEL[call.role]}</span>
                        </button>
                      </th>
                      <td class="before">{rateText(call.before.rate)}</td>
                      <td class="called">
                        <span class={["call-chip", callChip(call).kind]}>{callChip(call).text}</span>
                        <Show when={calledRate(call)}>{(rate) => <b>{rateText(rate())}</b>}</Show>
                      </td>
                      <td class="so-far">
                        <Show when={call.now} fallback={<span class="dim">No games yet</span>}>
                          {(now) => (
                            <>
                              <b>{rateText(now().rate)}</b>
                              <small class="dim">{whole(now().games)} games</small>
                            </>
                          )}
                        </Show>
                      </td>
                      <td>
                        <Track call={call} />
                      </td>
                      <td class="went">
                        <Show when={result(call)} fallback="–">
                          {(r) => (
                            <>
                              <Show when={r().kind}>{(kind) => <b class={kind()}>{RESULT[kind()]}</b>}</Show>
                              <Show when={r().off}>{(off) => <small class="dim">{off()}</small>}</Show>
                            </>
                          )}
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <Show when={c().record.length > 0}>
              <ul class="calls-record" aria-label="Earlier predictions">
                <For each={c().record}>
                  {(r) => (
                    <li>
                      <b>
                        {r.right} of {r.calls}
                      </b>{" "}
                      clear moves on {r.patch} went the way Crit said.
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </section>
        )}
      </Show>
    </Loading>
  );
}

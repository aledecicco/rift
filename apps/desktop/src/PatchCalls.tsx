import { createMemo, For, Loading, Show } from "solid-js";
import { championIcon, fetchPatchCalls } from "./api";
import { callText, outcome, rateText } from "./calls";
import { ROLE_LABEL } from "./tier";
import type { PatchCalls as Calls, Catalog } from "./types";

/**
 * Rift's calls for a patch: for each champion whose numbers changed, its win rate on the patch
 * before, the win rate Rift called from the patch's numbers alone, the win rate the patch's own
 * games show once it has them, and how far the call was off. Under it, how earlier patches' calls
 * went. Absent without the stats server, and when no champion's numbers changed.
 */
export function PatchCalls(props: { catalog: Catalog; patch?: string; onOpen: (slug: string) => void }) {
  const calls = createMemo(() => fetchPatchCalls(props.patch).catch((): Calls | null => null));
  return (
    <Loading fallback={null}>
      <Show when={(calls()?.champions.length ?? 0) > 0 && calls()}>
        {(c) => (
          <section class="patch-calls" aria-label="Rift's calls">
            <h3>Rift's calls</h3>
            <p class="meta">
              Made from the patch's numbers, before its games. Win rates are in each champion's most played role.
            </p>
            <table>
              <thead>
                <tr>
                  <th scope="col">Champion</th>
                  <th scope="col">On {c().from}</th>
                  <th scope="col">Called</th>
                  <th scope="col">On {c().to}</th>
                  <th scope="col">Off by</th>
                </tr>
              </thead>
              <tbody>
                <For each={c().champions}>
                  {(call) => (
                    <tr>
                      <th scope="row">
                        <button type="button" class="note-head" onClick={() => props.onOpen(call.slug)}>
                          <img src={championIcon(props.catalog.version, call.slug)} alt="" width="28" height="28" />
                          {call.name}
                          <span class="dim">{ROLE_LABEL[call.role]}</span>
                        </button>
                      </th>
                      <td>{rateText(call.before.rate)}</td>
                      <td class="called">{callText(call)}</td>
                      <td>
                        <Show when={call.now} fallback="–">
                          {(now) => (
                            <>
                              {rateText(now().rate)}{" "}
                              <span class="dim">{now().games.toLocaleString("en-US")} games</span>
                            </>
                          )}
                        </Show>
                      </td>
                      <td class={outcome(call)?.kind}>{outcome(call)?.text ?? "–"}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <Show when={c().record.length > 0}>
              <ul class="calls-record" aria-label="Earlier calls">
                <For each={c().record}>
                  {(r) => (
                    <li>
                      Patch {r.patch}: <b>{r.right}</b> of <b>{r.calls}</b> calls went the way called.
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

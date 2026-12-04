import { createSignal, For, onCleanup, Show } from "solid-js";
import { itemIcon, onOverlay } from "./api";
import { progressText, STATE_LABEL } from "./goals";
import type { Overlay as OverlayData } from "./types";

/** The in-game overlay window. It only repeats the build picked before the game. */
export function Overlay() {
  const [overlay, setOverlay] = createSignal<OverlayData | null>(null);
  const stop = onOverlay(setOverlay);
  onCleanup(() => void stop.then((unlisten) => unlisten()));

  const nextItem = () => overlay()?.items.find((i) => !i.owned)?.item.id;

  return (
    <Show when={overlay()}>
      {(o) => (
        <section class="overlay" aria-label="Overlay">
          <p class="cs">
            <span class="dim">CS/min</span> {o().cs_per_minute.toFixed(1)}
          </p>
          <Show when={o().goal}>
            {(goal) => (
              <p class={["goal", goal().state]}>
                <span class="state">{STATE_LABEL[goal().state]}</span> {progressText(goal())}
              </p>
            )}
          </Show>
          <Show when={o().pace}>
            {(pace) => (
              <p class={["pace", pace().standing]} title="CS against players on this champion and role, this patch">
                <span class="dim">Pace</span> {pace().cs} CS{" "}
                <span class="dim">
                  · usually {Math.round(pace().typical.low)}–{Math.round(pace().typical.high)}
                </span>
              </p>
            )}
          </Show>
          <Show when={o().next_skill}>
            {(skill) => (
              <p class={{ skill: true, now: skill().now }}>
                <span class="dim">{skill().now ? "Level up" : "Next level"}</span> <kbd>{skill().ability}</kbd>
              </p>
            )}
          </Show>
          <ol class="path" aria-label="Build path">
            <For each={o().items}>
              {(entry) => (
                <li class={{ owned: entry.owned, next: entry.item.id === nextItem() }} title={entry.item.name}>
                  <img src={itemIcon(o().version, entry.item.id)} alt={entry.item.name} width="28" height="28" />
                </li>
              )}
            </For>
          </ol>
        </section>
      )}
    </Show>
  );
}

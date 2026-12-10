import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { itemIcon, onOverlay, onOverlayHeld } from "./api";
import { maxOrder } from "./BuildPanel";
import { FULL_CLEAR, preciseClock } from "./clear";
import { progressText, STATE_LABEL } from "./goals";
import { Icon } from "./icons";
import type { Overlay as OverlayData } from "./types";

/**
 * The in-game overlay window. It only repeats the build picked before the game. It stays faint and
 * lets the mouse through, until Tab holds it forward and it can be dragged.
 */
export function Overlay() {
  const [overlay, setOverlay] = createSignal<OverlayData | null>(null);
  const [held, setHeld] = createSignal(false);
  const stops = [onOverlay(setOverlay), onOverlayHeld(setHeld)];
  onCleanup(() => stops.forEach((stop) => void stop.then((unlisten) => unlisten())));

  const drag = (event: MouseEvent) => {
    if (held() && event.button === 0) void getCurrentWindow().startDragging();
  };

  const nextItem = () => overlay()?.items.find((i) => !i.owned)?.item.id;

  return (
    <Show when={overlay()}>
      {(o) => (
        <section class={{ overlay: true, held: held() }} aria-label="Overlay" onMouseDown={drag}>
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
                <span class="dim">· usually {Math.round(pace().typical.mid)}</span>
              </p>
            )}
          </Show>
          <Show when={o().ghost}>
            {(ghost) => (
              <p
                class={["ghost", ghost().cs >= ghost().best ? "ahead" : "behind"]}
                title="CS against your best game on this champion, at the same moment"
              >
                <span class="dim">Your best</span> {ghost().best} CS{" "}
                <span class="dim">· {signed(ghost().cs - ghost().best)}</span>
              </p>
            )}
          </Show>
          <Show when={o().clear}>
            {(split) => (
              <p class="clear" title="Your first jungle clear against your fastest full clear on this champion">
                <span class="dim">First clear</span>{" "}
                <b>{split().camp < FULL_CLEAR ? `Camp ${split().camp}/${FULL_CLEAR}` : preciseClock(split().at)}</b>{" "}
                <Show when={split().best}>
                  {(best) => {
                    const ahead = () => Math.round((best() - split().at) * 10) / 10;
                    return <Gap by={ahead()} side={sideOf(ahead())} unit="s" />;
                  }}
                </Show>
              </p>
            )}
          </Show>
          <Show when={o().next_skill}>
            {(skill) => (
              <>
                <p class={{ skill: true, now: skill().now }}>
                  <span class="dim">{skill().now ? "Level up" : "Next level"}</span> <kbd>{skill().ability}</kbd>
                </p>
                <p class="max">
                  <span class="dim">Max</span> {maxOrder(o().skill_order).join(" › ")}
                </p>
              </>
            )}
          </Show>
          <Show when={o().next_item_gold != null}>
            <p class="gold">
              <span class="dim">Next item</span>{" "}
              {o().next_item_gold ? (
                <>
                  {o().next_item_gold?.toLocaleString("en-US")} <span class="dim">gold to go</span>
                </>
              ) : (
                "gold in hand"
              )}
            </p>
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

/** `+3`, `−2` or `even`. */
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "even");

type Side = "ahead" | "behind" | "even";

/** The side a gap falls on by its sign alone. */
const sideOf = (by: number): Side => (by > 0 ? "ahead" : by < 0 ? "behind" : "even");

/**
 * How far the player is from a mark, `by` above it or below: ahead with an up arrow, behind with a
 * down arrow, in the side colours; even signed and uncoloured, or "Even" when level. Colour is never
 * the only signal.
 */
function Gap(props: { by: number; side: Side; unit?: "s" }) {
  const amount = () => {
    const n = Math.abs(props.by);
    return props.unit === "s" ? `${n.toFixed(1)} s` : `${n}`;
  };
  return (
    <b class={["gap", props.side]}>
      <Show when={props.side !== "even"} fallback={props.by === 0 ? "Even" : `${props.by > 0 ? "+" : "−"}${amount()}`}>
        <Icon name={props.side === "ahead" ? "up" : "down"} size={12} />
        {amount()}
      </Show>
    </b>
  );
}

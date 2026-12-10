import type { JSX } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { itemIcon, onOverlay, onOverlayHeld } from "./api";
import { maxOrder } from "./BuildPanel";
import { FULL_CLEAR, preciseClock } from "./clear";
import { progressParts, STATE_LABEL } from "./goals";
import { Icon } from "./icons";
import { clock } from "./PacePanel";
import type { Overlay as OverlayData } from "./types";

/**
 * The in-game overlay window. It only repeats the build picked before the game and the player's own
 * numbers. It stays faint and lets the mouse through, until Tab holds it forward and it can be dragged.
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
          <Line class="cs" label="CS/min">
            <b>{o().cs_per_minute.toFixed(1)}</b>
          </Line>
          <Show when={o().goal}>
            {(goal) => {
              const parts = () => progressParts(goal());
              return (
                <Line class={`goal ${goal().state}`} label={STATE_LABEL[goal().state]}>
                  <b>{parts().value}</b>
                  <Show when={parts().detail}>
                    {(detail) => (
                      <>
                        {" "}
                        <span class="dim">{detail()}</span>
                      </>
                    )}
                  </Show>
                </Line>
              );
            }}
          </Show>
          <Show when={o().pace}>
            {(pace) => {
              const expected = () => Math.round(pace().typical.mid);
              return (
                <Line
                  class="pace"
                  label="CS"
                  title="Your CS against what players on this champion and role have by now, this patch"
                >
                  <b>{pace().cs}</b> <Gap by={pace().cs - expected()} side={pace().standing} />{" "}
                  <span class="dim">expected {expected()}</span>
                </Line>
              );
            }}
          </Show>
          <Show when={o().clear}>
            {(split) => (
              <Line
                class="clear"
                label="First clear"
                title="Your first jungle clear against your fastest full clear on this champion"
              >
                <b>{split().camp < FULL_CLEAR ? `Camp ${split().camp}/${FULL_CLEAR}` : preciseClock(split().at)}</b>
                <Show when={split().best}>
                  {(best) => {
                    const ahead = () => Math.round((best() - split().at) * 10) / 10;
                    return (
                      <>
                        {" "}
                        <Gap by={ahead()} side={sideOf(ahead())} unit="s" />
                      </>
                    );
                  }}
                </Show>
              </Line>
            )}
          </Show>
          <For each={RESPAWN_LINES}>
            {(line) => {
              const times = () =>
                o()
                  .respawns.filter((r) => r.buff === line.buff)
                  .slice(0, RESPAWNS_SHOWN)
                  .map((r) => clock(r.at));
              return (
                <Show when={times().length > 0}>
                  <Line class="respawns" label={line.label} title="When the camps of your first clear come back">
                    <b>{times().join(" · ")}</b>
                  </Line>
                </Show>
              );
            }}
          </For>
          <Show when={o().next_skill}>
            {(skill) => (
              <>
                <Line class={skill().now ? "skill now" : "skill"} label={skill().now ? "Level up" : "Next level"}>
                  <kbd>{skill().ability}</kbd>
                </Line>
                <Line class="max" label="Max">
                  <b>{maxOrder(o().skill_order).join(" › ")}</b>
                </Line>
              </>
            )}
          </Show>
          <Show when={o().next_item}>
            {(next) => (
              <>
                <Line class="gold" label="Next item">
                  {next().gold ? (
                    <>
                      <b>{gold(next().gold)}</b> <span class="dim">gold to go</span>
                    </>
                  ) : (
                    <b>Gold in hand</b>
                  )}
                </Line>
                <Show when={next().parts.length > 0}>
                  <ol class="parts" aria-label="Its parts">
                    <For each={next().parts}>
                      {(part) => (
                        <li class={{ held: part.price === null, affordable: part.affordable }} title={part.item.name}>
                          <img src={itemIcon(o().version, part.item.id)} alt={part.item.name} width="20" height="20" />
                          <Show when={part.price}>{(price) => <b>{gold(price())}</b>}</Show>
                        </li>
                      )}
                    </For>
                  </ol>
                </Show>
              </>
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

const gold = (n: number) => n.toLocaleString("en-US");

/** Respawns shown on each line. */
const RESPAWNS_SHOWN = 3;
/** Small camps and buffs come back on lines of their own: a buff takes five minutes, the rest 2:15. */
const RESPAWN_LINES = [
  { label: "Camps up", buff: false },
  { label: "Buffs up", buff: true },
] as const;

/**
 * One line of the overlay, read in a glance: a label in the fixed first column, then a hero in Saira
 * caps, then at most a gap and a short dim detail.
 */
function Line(props: { class: string; label: string; title?: string; children: JSX.Element }) {
  return (
    <p class={props.class} title={props.title}>
      <span class="label">{props.label}</span> {props.children}
    </p>
  );
}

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
        <Icon name={props.side === "ahead" ? "up" : "down"} size={12} label={props.side} />
        {amount()}
      </Show>
    </b>
  );
}

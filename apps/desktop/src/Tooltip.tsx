import { type JSX, render } from "@solidjs/web";
import { createEffect, createMemo, createSignal, Errored, For, Loading, onCleanup, Show } from "solid-js";
import { fetchItems } from "./api";
import { whole } from "./format";
import type { ItemDetail, Rune } from "./types";

/** What a tooltip shows; nothing shows while it returns nothing. */
type Content = () => JSX.Element;

interface Shown {
  anchor: HTMLElement | SVGElement;
  content: Content;
}

const ID = "tooltip";
/** How long the pointer rests on an anchor before its tooltip shows. */
const OPEN_MS = 150;
/** Moving on to another anchor within this long of a tooltip closing shows the next at once. */
const WARM_MS = 400;
/** Off the anchor, as popovers sit. */
const GAP = 4;
/** Kept clear of the window's edge. */
const EDGE = 8;

const [shown, setShown] = createSignal<Shown | null>(null);
// The same value for the event handlers, which run outside any tracking scope.
let current: Shown | null = null;
let waiting: ReturnType<typeof setTimeout> | undefined;
let closedAt = Number.NEGATIVE_INFINITY;
let host: HTMLElement | undefined;
let listening = false;

function Layer() {
  let panel: HTMLDivElement | undefined;
  const body = createMemo(() => shown()?.content());
  // Under the anchor, centred on it; above when there is no room below, and always inside the window.
  const place = () => {
    const anchor = current?.anchor;
    if (!panel || !anchor || panel.hidden) return;
    const box = anchor.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const below = box.bottom + GAP;
    const above = box.top - GAP - height;
    const top = below + height > window.innerHeight - EDGE && above >= EDGE ? above : below;
    const centred = box.left + box.width / 2 - width / 2;
    const left = Math.min(Math.max(centred, EDGE), Math.max(EDGE, window.innerWidth - EDGE - width));
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
  };
  createEffect(body, place);
  // An item's stats arrive after its name: the panel grows, and may no longer fit where it sat.
  const grown = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place);
  onCleanup(() => grown?.disconnect());
  return (
    <div
      ref={(el) => {
        panel = el;
        grown?.observe(el);
      }}
      id={ID}
      class="tooltip"
      role="tooltip"
      hidden={!body()}
    >
      {body()}
    </div>
  );
}

function close(anchor?: HTMLElement | SVGElement) {
  clearTimeout(waiting);
  if (!current || (anchor && current.anchor !== anchor)) return;
  current.anchor.removeAttribute("aria-describedby");
  current = null;
  closedAt = performance.now();
  setShown(null);
}

function show(next: Shown) {
  if (!host?.isConnected) {
    host = document.createElement("div");
    document.body.append(host);
    render(() => <Layer />, host);
  }
  if (!listening) {
    listening = true;
    // Whatever moves the page or starts something else puts the tooltip away.
    window.addEventListener("scroll", () => close(), true);
    window.addEventListener("pointerdown", () => close(), true);
    window.addEventListener("blur", () => close());
    window.addEventListener("keydown", (e) => e.key === "Escape" && close(), true);
  }
  current?.anchor.removeAttribute("aria-describedby");
  current = next;
  next.anchor.setAttribute("aria-describedby", ID);
  setShown(next);
}

function open(anchor: HTMLElement | SVGElement, content: Content) {
  clearTimeout(waiting);
  if (current?.anchor === anchor) return;
  const next = { anchor, content };
  if (current || performance.now() - closedAt < WARM_MS) show(next);
  else waiting = setTimeout(() => show(next), OPEN_MS);
}

/** Keyboard focus, as the browser judges it; a click's focus is not. */
function byKeyboard(target: EventTarget | null) {
  try {
    return target instanceof Element && target.matches(":focus-visible");
  } catch {
    return true;
  }
}

/**
 * A tooltip for the element it is the `ref` of, shown while the pointer rests on it or the keyboard
 * focuses it: `<li ref={tip(() => "Champion level")}>`. `content` is read when the tooltip opens and
 * may return text, a card, or nothing for no tooltip.
 */
export function tip(content: Content): (el: HTMLElement | SVGElement) => void {
  let anchor: HTMLElement | SVGElement | undefined;
  onCleanup(() => anchor && close(anchor));
  return (el) => {
    anchor = el;
    el.addEventListener("pointerenter", () => open(el, content));
    el.addEventListener("pointerleave", () => close(el));
    el.addEventListener("focusin", (e) => byKeyboard(e.target) && open(el, content));
    el.addEventListener("focusout", () => close(el));
  };
}

/** A tooltip's card: a name, what sits beside it, then whatever follows. */
export function TipCard(props: { name: string; meta?: string; class?: string; children?: JSX.Element }) {
  return (
    <div class={["tip-card", props.class]}>
      <p class="tip-head">
        <b>{props.name}</b>
        <Show when={props.meta}>
          <span>{props.meta}</span>
        </Show>
      </p>
      {props.children}
    </div>
  );
}

/** A name over a sentence about it: a rune, a badge, a column. */
export const noteTip = (note: () => { name: string; text: string }) =>
  tip(() => (
    <TipCard name={note().name}>
      <Show when={note().text !== note().name}>
        <p class="tip-text">{note().text}</p>
      </Show>
    </TipCard>
  ));

export const runeTip = (rune: Rune) => noteTip(() => ({ name: rune.name, text: rune.summary }));

/** The store's items by ID, asked for once; a failed ask is made again by the next tooltip. */
let store: Promise<Map<number, ItemDetail>> | undefined;
const itemDetails = () => {
  store ??= fetchItems().then(
    (items) => new Map(items.map((item) => [item.id, item])),
    (error) => {
      store = undefined;
      throw error;
    },
  );
  return store;
};

/** What an item's tooltip needs of it: the price shows when given. */
export interface TippedItem {
  id: number;
  name: string;
  gold?: number;
}

function ItemCard(props: TippedItem) {
  const detail = createMemo(async () => {
    const id = props.id;
    return (await itemDetails()).get(id);
  });
  return (
    <TipCard class="item" name={props.name} meta={props.gold ? `${whole(props.gold)} gold` : undefined}>
      <Errored fallback={null}>
        <Loading fallback={null}>
          <Show when={detail()}>
            {(d) => (
              <>
                <Show when={d().blurb}>
                  <p class="tip-text dim">{d().blurb}</p>
                </Show>
                <Show when={d().stats.length > 0}>
                  <ul class="tip-stats" aria-label="Stats">
                    <For each={d().stats}>
                      {(line) => {
                        const [value, ...stat] = line.split(" ");
                        return (
                          <li>
                            <b>{value}</b> {stat.join(" ")}
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </Show>
                <For each={d().passives}>
                  {(passive) => (
                    <p class="tip-passive">
                      <b>
                        {passive.name || (passive.active ? "Active" : "Passive")}
                        <Show when={passive.active && passive.name}>
                          <span>Active</span>
                        </Show>
                      </b>
                      {passive.text}
                    </p>
                  )}
                </For>
              </>
            )}
          </Show>
        </Loading>
      </Errored>
    </TipCard>
  );
}

/** An item's tooltip: its name and price at once, then its stats and passives as the store words them. */
export const itemTip = (item: TippedItem | (() => TippedItem)) =>
  tip(() => <ItemCard {...(typeof item === "function" ? item() : item)} />);

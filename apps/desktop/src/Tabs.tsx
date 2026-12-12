import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

/**
 * A row of tabs, one selected: a click or the arrow keys pick, Home and End jump to the ends, and
 * Tab leaves the row from the selected one. `children` draws a tab's face; the panel it shows is
 * the caller's, named by `controls`.
 */
export function Tabs<T extends string | number>(props: {
  label: string;
  tabs: readonly T[];
  selected: T;
  onSelect: (tab: T) => void;
  children: (tab: T) => JSX.Element;
  class?: string;
  /** Each tab's id, for the panel's `aria-labelledby`. */
  id?: (tab: T) => string;
  /** The panel's id. */
  controls?: string;
  /** Nothing can be picked and nothing reads as selected. */
  disabled?: boolean;
}) {
  const buttons = new Map<T, HTMLButtonElement>();
  const go = (to: number) => {
    const next = props.tabs[(to + props.tabs.length) % props.tabs.length];
    if (next === undefined) return;
    props.onSelect(next);
    buttons.get(next)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const at = props.tabs.indexOf(props.selected);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: props.tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };
  const selected = (tab: T) => !props.disabled && props.selected === tab;
  return (
    <div class={props.class} role="tablist" aria-label={props.label} onKeyDown={onKeyDown}>
      <For each={props.tabs}>
        {(tab) => (
          <button
            ref={(el) => buttons.set(tab, el)}
            type="button"
            role="tab"
            id={props.id?.(tab)}
            disabled={props.disabled}
            aria-selected={selected(tab) ? "true" : "false"}
            aria-controls={props.controls}
            tabindex={selected(tab) ? 0 : -1}
            onClick={() => props.onSelect(tab)}
          >
            {props.children(tab)}
          </button>
        )}
      </For>
    </div>
  );
}

import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

/**
 * Bars standing where content will be, so the page keeps its shape when the content arrives. Give
 * it the rows and row height of what it stands in for; `label` says what is loading to a screen
 * reader.
 */
export function Skeleton(props: { label: string; rows?: number; height?: number }) {
  return (
    <div class="skeleton" role="status">
      <span class="sr-only">{props.label}</span>
      <For each={Array.from({ length: props.rows ?? 3 }, (_, i) => i)}>
        {() => <span class="skeleton-bar" style={{ height: `${props.height ?? 48}px` }} />}
      </For>
    </div>
  );
}

/** Something did not load or did not work: a plain sentence, and a way to try again where there is one. */
export function Failed(props: { children: JSX.Element; retry?: () => void }) {
  return (
    <p class="failed" role="alert">
      <span>{props.children}</span>
      <Show when={props.retry}>
        {(retry) => (
          <button type="button" onClick={() => retry()()}>
            Try again
          </button>
        )}
      </Show>
    </p>
  );
}

/**
 * An `<Errored>` fallback that says `sentence` and offers to try again. The reason goes to the
 * console: the player cannot act on it.
 */
export const failed = (sentence: string) => (error: () => unknown, reset: () => void) => {
  console.error(sentence, error());
  return <Failed retry={reset}>{sentence}</Failed>;
};

/** Keeps the reason an action failed out of the interface: logs it and gives back the sentence to show. */
export function failure(sentence: string, error: unknown): string {
  console.error(sentence, error);
  return sentence;
}

/** Nothing here yet: what is missing, then what brings it. */
export function Empty(props: { title: string; children?: JSX.Element }) {
  return (
    <div class="empty">
      <b>{props.title}</b>
      <Show when={props.children}>
        <p>{props.children}</p>
      </Show>
    </div>
  );
}

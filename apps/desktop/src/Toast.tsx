import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { failure } from "./States";

interface Shown {
  id: number;
  text: string;
  failed: boolean;
}

/** How long a toast stays. */
const STAY_MS = 5000;
/** At most this many at once; an older one makes room. */
const MOST = 3;

const [toasts, setToasts] = createSignal<Shown[]>([]);
let last = 0;
let host: HTMLElement | undefined;

function Layer() {
  return (
    <div class="toasts">
      <For each={toasts()}>
        {(t) => (
          <p class={["toast", { failed: t.failed }]} role="status">
            <b>{t.failed ? "Failed" : "Done"}</b>
            <span>{t.text}</span>
          </p>
        )}
      </For>
    </div>
  );
}

/**
 * Says how something the player just did went, at the foot of the window, for a few seconds:
 * `toast("Rune page imported.")`. For what happens once and needs no reply; progress stays where
 * the action is.
 */
export function toast(text: string, failed = false) {
  if (!host?.isConnected) {
    host = document.createElement("div");
    document.body.append(host);
    render(() => <Layer />, host);
  }
  last += 1;
  const id = last;
  setToasts((all) => [...all.slice(1 - MOST), { id, text, failed }]);
  setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), STAY_MS);
}

/** A toast that something failed: the plain sentence on screen, the reason in the console. */
export const toastFailure = (sentence: string, error: unknown) => toast(failure(sentence, error), true);

/** Puts every toast away. */
export const clearToasts = () => setToasts([]);

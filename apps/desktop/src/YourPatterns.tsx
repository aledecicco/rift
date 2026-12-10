import { For, Show } from "solid-js";
import { patterns } from "./tilt";
import type { GameRecord } from "./types";
import { VerdictTile } from "./VerdictTile";

/** How the player does in the situations tilt guard watches and at each time of day, as verdicts. */
export function YourPatterns(props: { games: GameRecord[] }) {
  const found = () => patterns(props.games);
  return (
    <Show when={found().length > 0}>
      <section class="patterns" aria-label="Your patterns">
        <h3>Your patterns</h3>
        <ul class="verdicts">
          <For each={found()}>
            {(p) => (
              <VerdictTile
                label={p.label}
                rate={p.rate}
                other={p.other}
                against={p.against}
                verdict={p.verdict}
                meaning={p.meaning}
              />
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchGames } from "./api";
import { percent, winInterval } from "./tier";
import { SITUATION_TEXT, type Tally, warnings } from "./tilt";

export const line = (t: Tally) => {
  const [low, high] = winInterval(t.wins, t.games);
  return `${SITUATION_TEXT[t.situation]} you win ${percent(t.wins / t.games)} (likely ${percent(low)}–${percent(high)}, ${t.games} games), against ${percent(t.otherWins / t.otherGames)} otherwise.`;
};

/**
 * Before the next game: a word when the player's own games say they do worse in the situation
 * they are in now. A fact about them, never a lock.
 */
export function TiltGuard(props: { now?: number }) {
  const games = createMemo(() => fetchGames());
  const found = () => warnings(games(), props.now ?? Date.now());
  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Show when={found().length > 0}>
          <section class="tilt-guard" aria-label="Before you queue">
            <h3>Before you queue</h3>
            <ul>
              <For each={found()}>{(t) => <li>{line(t)}</li>}</For>
            </ul>
            <p class="meta">From your own games on this computer. A break is often the best next game.</p>
          </section>
        </Show>
      </Loading>
    </Errored>
  );
}

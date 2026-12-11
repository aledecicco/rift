import { createMemo, createSignal, Loading, Show } from "solid-js";
import { fetchBenchmark, setGoal } from "./api";
import { oneThing } from "./gaps";
import { describeGoal } from "./goals";
import type { Benchmark, GameRecord } from "./types";

/** The one thing to work on after a game, and a click that makes it the next focus goal. */
export function OneThing(props: { game: GameRecord; name: string; online?: boolean }) {
  // Without the stats server the usual numbers are made up, so the game is read on its own.
  const benchmark = createMemo(() => {
    const role = props.game.role;
    return props.online && role
      ? fetchBenchmark(props.game.champion, role, "ALL").catch((): Benchmark | null => null)
      : Promise.resolve(null);
  });
  const found = () => oneThing(props.game, benchmark(), props.name);
  const [status, setStatus] = createSignal("");
  const adopt = async () => {
    const thing = found();
    if (!thing) return;
    try {
      await setGoal(thing.goal);
      setStatus("Goal set. The overlay tracks it next game.");
    } catch (e) {
      setStatus(`Could not set the goal: ${String(e)}`);
    }
  };
  return (
    <Loading fallback={null}>
      <Show when={found()}>
        {(thing) => (
          <section class="one-thing" aria-label="The one thing">
            <h4>The one thing</h4>
            <p>{thing().text}</p>
            <button type="button" onClick={() => void adopt()}>
              Make “{describeGoal(thing().goal)}” my focus goal
            </button>
            <span class="meta" role="status">
              {status()}
            </span>
          </section>
        )}
      </Show>
    </Loading>
  );
}

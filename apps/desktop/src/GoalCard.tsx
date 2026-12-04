import { createSignal, For, onCleanup, Show } from "solid-js";
import { fetchGoals, onGoals, setGoal } from "./api";
import { describeGoal, GOAL_KINDS, type GoalKind, goalNumber, makeGoal } from "./goals";
import type { GoalSummary } from "./types";

/** Results shown as dots, newest last. */
const RECENT = 10;

/** One goal to work on, game after game. The overlay tracks it; this card sets it and keeps score. */
export function GoalCard() {
  const [summary, setSummary] = createSignal<GoalSummary | null>(null);
  const [editing, setEditing] = createSignal(false);
  const [kind, setKind] = createSignal<GoalKind>("cs_at_ten");
  const [n, setN] = createSignal(GOAL_KINDS[0]?.start ?? 0);
  const [error, setError] = createSignal<string | null>(null);

  fetchGoals().then(setSummary, (e) => setError(String(e)));
  const stop = onGoals(setSummary);
  onCleanup(() => void stop.then((unlisten) => unlisten()));

  const spec = () => GOAL_KINDS.find((k) => k.kind === kind()) ?? GOAL_KINDS[0];
  const edit = () => {
    const goal = summary()?.goal;
    if (goal) {
      setKind(goal.kind);
      setN(goalNumber(goal));
    }
    setEditing(true);
  };
  const save = (goal: Parameters<typeof setGoal>[0]) =>
    setGoal(goal).then(
      (s) => {
        setSummary(s);
        setEditing(false);
        setError(null);
      },
      (e) => setError(String(e)),
    );
  const recent = () => (summary()?.results ?? []).slice(-RECENT);

  return (
    <section class="goal-card" aria-label="Focus goal">
      <Show
        when={editing()}
        fallback={
          <>
            <Show
              when={summary()?.goal}
              fallback={
                <p>
                  <strong>Pick one thing to work on.</strong>{" "}
                  <span class="dim">Rift tracks it in the overlay and keeps your streak.</span>
                </p>
              }
            >
              {(goal) => (
                <p>
                  <span class="dim">Focus goal</span> <strong>{describeGoal(goal())}</strong>
                  <Show when={(summary()?.streak ?? 0) > 0}>
                    <span class="streak"> · {summary()?.streak} in a row</span>
                  </Show>
                </p>
              )}
            </Show>
            <Show when={recent().length > 0}>
              <ol class="results" aria-label="Recent games">
                <For each={recent()}>
                  {(result) => (
                    <li
                      class={["result-dot", result.met ? "met" : "missed"]}
                      title={`${describeGoal(result.goal)}: ${result.value}`}
                    >
                      {result.met ? "Met" : "Missed"}
                    </li>
                  )}
                </For>
              </ol>
            </Show>
            <button type="button" onClick={edit}>
              {summary()?.goal ? "Change" : "Set a goal"}
            </button>
          </>
        }
      >
        <form
          aria-label="Set focus goal"
          onSubmit={(e) => {
            e.preventDefault();
            save(makeGoal(kind(), n()));
          }}
        >
          <select
            aria-label="Goal"
            value={kind()}
            onChange={(e) => {
              // Solid applies both writes together, so the new kind's start is looked up here.
              const next = e.currentTarget.value as GoalKind;
              setKind(next);
              setN(GOAL_KINDS.find((k) => k.kind === next)?.start ?? 0);
            }}
          >
            <For each={GOAL_KINDS}>{(k) => <option value={k.kind}>{k.label}</option>}</For>
          </select>
          <input
            type="number"
            aria-label={kind().startsWith("deaths") ? "At most" : "Target"}
            min={spec()?.min}
            step={spec()?.step}
            value={n()}
            onInput={(e) => setN(e.currentTarget.valueAsNumber)}
          />
          <button type="submit">Save</button>
          <Show when={summary()?.goal}>
            <button type="button" onClick={() => save(null)}>
              No goal
            </button>
          </Show>
          <button type="button" class="link" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      </Show>
      <Show when={error()}>{(message) => <p class="error">{message()}</p>}</Show>
    </section>
  );
}

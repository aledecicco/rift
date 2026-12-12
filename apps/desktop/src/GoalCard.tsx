import { createMemo, createSignal, Errored, For, Loading, onCleanup, Show } from "solid-js";
import { fetchGoals, onGoals, setGoal } from "./api";
import { describeGoal, GOAL_KINDS, type GoalKind, goalNumber, makeGoal, reached } from "./goals";
import { failure } from "./States";
import { tip } from "./Tooltip";
import type { GoalResult, GoalSummary } from "./types";

/** Results shown as dots, newest last. */
const RECENT = 10;

/** One goal to work on, game after game. The overlay tracks it; this card sets it and keeps score. */
export function GoalCard() {
  const [summary, setSummary] = createSignal<GoalSummary | null>(null);
  const [editing, setEditing] = createSignal(false);
  const [kind, setKind] = createSignal<GoalKind>("cs_at_ten");
  const [n, setN] = createSignal(GOAL_KINDS[0]?.start ?? 0);
  const [error, setError] = createSignal<string | null>(null);

  fetchGoals().then(setSummary, (e) => setError(failure("Could not read your goal.", e)));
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
      (e) => setError(failure("Could not save the goal.", e)),
    );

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
                  <strong>Pick one thing to work on.</strong>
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
            <GoalResults results={summary()?.results ?? []} />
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
          <fieldset class="segmented goal-kinds" aria-label="Goal">
            <For each={GOAL_KINDS}>
              {(k) => (
                <button
                  type="button"
                  aria-pressed={kind() === k.kind ? "true" : "false"}
                  onClick={() => {
                    setKind(k.kind);
                    setN(k.start);
                  }}
                >
                  {k.label}
                </button>
              )}
            </For>
          </fieldset>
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

/** The goal's latest results as dots, met or missed, newest last. */
function GoalResults(props: { results: GoalResult[] }) {
  const recent = () => props.results.slice(-RECENT);
  return (
    <Show when={recent().length > 0}>
      <ol class="results" aria-label="Recent games">
        <For each={recent()}>
          {(result) => (
            <li
              class={["result-dot", result.met ? "met" : "missed"]}
              ref={tip(() => `${describeGoal(result.goal)}: ${result.value}`)}
            >
              {result.met ? "Met" : "Missed"}
            </li>
          )}
        </For>
      </ol>
    </Show>
  );
}

/** The focus goal as a lower third with its streak and latest results, for a running game. Read-only. */
export function FocusGoal() {
  const summary = createMemo(() => fetchGoals());
  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Show when={summary().goal}>
          {(goal) => (
            <section class="focus-goal" aria-label="Focus goal">
              <span class="third">
                <b>Focus goal</b>
                <span>{describeGoal(goal())}</span>
              </span>
              <Show when={summary().streak > 0}>
                <span class="streak">{summary().streak} in a row</span>
              </Show>
              <GoalResults results={summary().results} />
            </section>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}

/**
 * How the focus goal went in one game, as a verdict tile: the number the game reached, MET or
 * MISSED in the side colours, the goal, and the run of goals met that it extends.
 */
export function GoalVerdict(props: { result: GoalResult; streak?: number }) {
  const call = () => (props.result.met ? "better" : "worse");
  return (
    <li class={["verdict-tile", "goal-verdict", call()]} aria-label="Focus goal">
      <span class="goal-head">
        <span class="tile-label">Focus goal</span>
        <span class="tile-hero">
          <strong>{reached(props.result)}</strong>
          <span class={["call", call()]}>{props.result.met ? "Met" : "Missed"}</span>
        </span>
      </span>
      <span class="goal-foot">
        <span class="tile-label">{describeGoal(props.result.goal)}</span>
        <Show when={props.result.met && (props.streak ?? 0) > 1}>
          <span class="plate-runs">
            <span class="run">{props.streak} in a row</span>
          </span>
        </Show>
      </span>
    </li>
  );
}

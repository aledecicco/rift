import { createMemo, For, Show } from "solid-js";
import { FormRead } from "./FormRead";
import { Icon } from "./icons";
import { patterns, sessionForm } from "./tilt";
import type { GameRecord } from "./types";
import { VerdictTile } from "./VerdictTile";
import type { Verdict } from "./verdict";

/** The player's patterns by which way they go, each group under its title. */
const GROUPS: { verdict: Verdict; title: string }[] = [
  { verdict: "better", title: "You win more" },
  { verdict: "worse", title: "You win less" },
  { verdict: "same", title: "No difference" },
];

/**
 * How the player's session stands now, as Play reads it, then how they do in the situations tilt
 * guard watches and at each time of day, grouped by which way it goes, and the way to Insights.
 */
export function YourForm(props: { games: GameRecord[]; now: number; onInsights?: () => void }) {
  const found = createMemo(() => patterns(props.games));
  return (
    <Show when={props.games.some((g) => g.won !== null)}>
      <section class="your-form" aria-label="Your form">
        <h3>Your form</h3>
        <FormRead form={sessionForm(props.games, props.now)} />
        <For each={GROUPS}>
          {(group) => {
            const these = () => found().filter((p) => p.verdict === group.verdict);
            return (
              <Show when={these().length > 0}>
                <h4>{group.title}</h4>
                <ul class="verdicts" aria-label={group.title}>
                  <For each={these()}>
                    {(p) => (
                      <VerdictTile
                        label={p.label}
                        rate={p.rate}
                        other={p.other}
                        against={p.against}
                        verdict={p.verdict}
                      />
                    )}
                  </For>
                </ul>
              </Show>
            );
          }}
        </For>
        <Show when={props.onInsights}>
          {(open) => (
            <button type="button" class="link" onClick={() => open()()}>
              All insights <Icon name="right" />
            </button>
          )}
        </Show>
      </section>
    </Show>
  );
}

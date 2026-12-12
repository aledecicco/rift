import { createSignal, Show } from "solid-js";
import { acceptMatch, declineMatch } from "./api";
import { failure } from "./States";
import type { QueuePhase } from "./types";

/** The match found, answered from Crit as from the client's own buttons. */
export function ReadyCheck(props: { phase: QueuePhase | null }) {
  const [error, setError] = createSignal("");
  const answer = (call: () => Promise<void>, verb: string) => {
    setError("");
    call().catch((e) => setError(failure(`Could not ${verb}.`, e)));
  };
  return (
    <Show when={props.phase === "ready_check" || props.phase === "accepted"}>
      <section class="ready-check" aria-label="Match found" role="alert">
        <span class="tally" aria-hidden="true" />
        <strong>Match found</strong>
        <Show
          when={props.phase === "ready_check"}
          fallback={<span class="dim">Accepted · waiting for the others</span>}
        >
          <button type="button" class="accept" onClick={() => answer(acceptMatch, "accept")}>
            Accept
          </button>
          <button type="button" class="decline" onClick={() => answer(declineMatch, "decline")}>
            Decline
          </button>
        </Show>
        <Show when={error()}>
          <span class="error">{error()}</span>
        </Show>
      </section>
    </Show>
  );
}

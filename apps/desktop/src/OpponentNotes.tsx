import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchGames } from "./api";
import { against } from "./journal";

/** The player's own record and notes against the champion they are likely to face. */
export function OpponentNotes(props: { opponent: string; name: (slug: string) => string }) {
  const games = createMemo(() => fetchGames());
  const record = () => against(games(), props.opponent);
  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Show when={record().wins + record().losses + record().notes.length > 0}>
          <section class="opponent-notes" aria-label={`Your notes against ${props.name(props.opponent)}`}>
            <p class="third">
              <b>You vs {props.name(props.opponent)}</b>
              <span>
                {record().wins}W {record().losses}L
              </span>
            </p>
            <Show when={record().notes.length > 0}>
              <ul>
                <For each={record().notes}>
                  {(n) => (
                    <li>
                      <span class="dim">On {props.name(n.champion)}:</span> {n.note}
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </section>
        </Show>
      </Loading>
    </Errored>
  );
}

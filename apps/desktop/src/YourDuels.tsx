import { For, Show } from "solid-js";
import { recordText, seasonName } from "./duels";
import type { DuelHome } from "./types";

/** The player's duel seasons: where they stand in this month's, then where past ones ended. */
export function YourDuels(props: { home: DuelHome }) {
  const month = () => seasonName(props.home.season.id);
  return (
    <Show when={props.home.standing || props.home.placements.length > 0}>
      <section class="your-duels" aria-label="Your duels">
        <h3>Your duels</h3>
        <Show when={props.home.standing}>
          {(mine) => (
            <div class="thirds">
              <span class="third">
                <b>{month()} points</b>
                <span>{mine().points}</span>
              </span>
              <Show when={mine().rank}>
                {(rank) => (
                  <span class="third">
                    <b>Place</b>
                    <span>#{rank()}</span>
                  </span>
                )}
              </Show>
              <span class="third">
                <b>Won–lost</b>
                <span>{recordText(mine().record)}</span>
              </span>
            </div>
          )}
        </Show>
        <Show when={props.home.placements.length > 0}>
          <h4>Past seasons</h4>
          <ul class="thirds" aria-label="Past seasons">
            <For each={props.home.placements}>
              {(p) => (
                <li class="third">
                  <b>
                    {seasonName(p.season)} {p.season.slice(0, 4)}
                  </b>
                  <span>
                    #{p.rank} of {p.players} · {p.points} {p.points === 1 ? "point" : "points"}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
    </Show>
  );
}

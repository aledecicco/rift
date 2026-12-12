import { For, onSettled, Show } from "solid-js";
import { type Detail, GameRow } from "./GameRow";
import type { GameLine } from "./gameline";
import { Empty } from "./States";
import type { Catalog } from "./types";

// The live views read these from here.
export { BadgeRuns } from "./BadgePlates";
export { GameReview } from "./GameReview";

interface Props {
  catalog: Catalog;
  /** The player's games, newest first. */
  games: GameLine[];
  /** What opening a game needs. */
  detail: Detail;
  /** The game to open, by when it ended, as when Home opens one here; none starts open without it. */
  selected?: number;
  now?: () => number;
}

/** The player's games, each opening both teams, and its review when Crit recorded it. */
export function GamesPage(props: Props) {
  let chosen: HTMLElement | undefined;
  onSettled(() => {
    if (props.selected !== undefined) chosen?.scrollIntoView({ block: "start" });
  });
  return (
    <article class="games-page">
      <h2>Your games</h2>
      <Show
        when={props.games.length > 0}
        fallback={<Empty title="No games yet">Play a game with Crit open to see it here.</Empty>}
      >
        <ol class="game-rows" aria-label="Your games">
          <For each={props.games} keyed={(g) => g.endedAt}>
            {(g) => (
              <GameRow
                ref={(el) => {
                  if (g().endedAt === props.selected) chosen = el;
                }}
                line={g()}
                catalog={props.catalog}
                now={(props.now ?? Date.now)()}
                detail={props.detail}
                open={g().endedAt === props.selected}
              />
            )}
          </For>
        </ol>
      </Show>
    </article>
  );
}

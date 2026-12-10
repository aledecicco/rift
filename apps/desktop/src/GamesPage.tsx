import { For, onSettled, Show } from "solid-js";
import { type Detail, GameRow } from "./GameRow";
import type { GameLine } from "./gameline";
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
  /** The game to open first, by when it ended; the latest without one. */
  selected?: number;
  now?: () => number;
}

/** The player's own games, recorded on this computer, each opening its review and both teams. */
export function GamesPage(props: Props) {
  const first = () => props.selected ?? props.games[0]?.endedAt;
  let chosen: HTMLElement | undefined;
  onSettled(() => {
    if (props.selected !== undefined) chosen?.scrollIntoView({ block: "start" });
  });
  return (
    <article class="games-page">
      <h2>Your games</h2>
      <Show
        when={props.games.length > 0}
        fallback={<p class="meta">Play a game with Rift open and it shows up here, with each death explained.</p>}
      >
        <ol class="game-rows" aria-label="Your games">
          <For each={props.games} keyed={(g) => g.endedAt}>
            {(g) => (
              <GameRow
                ref={(el) => {
                  if (g().endedAt === first()) chosen = el;
                }}
                line={g()}
                catalog={props.catalog}
                now={(props.now ?? Date.now)()}
                detail={props.detail}
                open={g().endedAt === first()}
              />
            )}
          </For>
        </ol>
      </Show>
    </article>
  );
}

import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { championArt } from "./api";
import { championName } from "./catalog";
import { percent } from "./format";
import { type Favourites, ownSkin } from "./skins";
import type { Catalog } from "./types";

/** A champion the player plays, as a card shows it. */
export interface Played {
  slug: string;
  games: number;
  wins: number;
  /** A line under the numbers, as where the player's curve on the champion stands. */
  note?: JSX.Element;
}

/**
 * The player's champions as art cards, the same on Home and their profile: the name over the
 * games played, the win rate beside them, in the skin they wear most. A card opens the champion.
 */
export function ChampionCards(props: {
  champions: Played[];
  catalog: Catalog;
  favourites: Favourites;
  onOpen?: (slug: string) => void;
}) {
  return (
    <ul class="pool-cards">
      <For each={props.champions}>
        {(c) => (
          <li>
            <button type="button" class="pool-card" onClick={() => props.onOpen?.(c.slug)}>
              <img src={championArt("loading", c.slug, ownSkin(props.favourites, c.slug))} alt="" />
              <span class="pool-name">{championName(props.catalog, c.slug)}</span>
              <span class="pool-games">{c.games} games</span>
              <span class={["pool-rate", c.wins / c.games >= 0.5 ? "good" : "bad"]}>{percent(c.wins / c.games)}</span>
              <Show when={c.note}>
                <span class="pool-note">{c.note}</span>
              </Show>
            </button>
          </li>
        )}
      </For>
    </ul>
  );
}

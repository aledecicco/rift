import { createEffect, createMemo, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { championIcon, fetchBadgeRarity, fetchGames, fetchTimelines, onGames } from "./api";
import { BadgeChips, YourBadges } from "./BadgePlates";
import { badgesByGame, type Rarity, rarities } from "./badges";
import { GameReview } from "./GameReview";
import { clock } from "./PacePanel";
import type { Catalog, GameRecord, OwnGame, StatsSnapshot } from "./types";
import { YourChampions } from "./YourChampions";
import { YourPatterns } from "./YourPatterns";
import { YourYear } from "./YourYear";

// The live views read these from here.
export { BadgeRuns } from "./BadgePlates";
export { GameReview } from "./GameReview";

interface Props {
  catalog: Catalog;
  snapshot: StatsSnapshot;
  /** Whether the Rift stats server answers: without it nothing goes on the boards. */
  online?: boolean;
  /** The game to show first, by when it ended; the latest without one. */
  selected?: number;
}

const deathsText = (n: number) => (n === 1 ? "1 death" : `${n} deaths`);

/** The player's own games, recorded on this computer, each with its deaths explained. */
export function GamesPage(props: Props) {
  const [version, setVersion] = createSignal(0);
  const stop = onGames(() => setVersion((v) => v + 1));
  onCleanup(() => void stop.then((unlisten) => unlisten()));
  const games = createMemo(() => {
    version();
    return fetchGames();
  });
  const [chosen, setChosen] = createSignal<number | null>(null);
  const game = () => games().find((g) => g.ended_at === (chosen() ?? props.selected)) ?? games()[0];
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
  // Badges come with the games' timelines from the Rift server; the page shows without them.
  const [owned, setOwned] = createSignal<OwnGame[]>([]);
  createEffect(version, () => {
    fetchTimelines()
      .then((t) => setOwned(t.games))
      .catch(() => setOwned([]));
  });
  const badges = createMemo(() => badgesByGame(owned()));
  const badgesOf = (g: GameRecord) => badges().get(g.ended_at) ?? [];
  // How rare each badge is comes from the Rift stats server too; without it plates show no rarity.
  const [rarity, setRarity] = createSignal(new Map<string, Rarity>());
  fetchBadgeRarity()
    .then((found) => setRarity(rarities(found)))
    .catch(() => undefined);

  return (
    <article class="games-page">
      <h2>Your games</h2>
      <Loading fallback={<p class="meta">Reading your games…</p>}>
        <Show
          when={game()}
          fallback={<p class="meta">Play a game with Rift open and it shows up here, with each death explained.</p>}
        >
          {(shown) => (
            <div class="games">
              <ol class="game-list" aria-label="Recent games">
                <For each={games()}>
                  {(g) => (
                    <li class={g.won === null ? "" : g.won ? "win" : "loss"}>
                      <button
                        type="button"
                        class={{ chosen: g.ended_at === shown().ended_at }}
                        aria-pressed={g.ended_at === shown().ended_at ? "true" : "false"}
                        onClick={() => void setChosen(g.ended_at)}
                      >
                        <span class="result">{g.won === null ? "–" : g.won ? "W" : "L"}</span>
                        <img src={championIcon(props.catalog.version, g.champion)} alt="" width="28" height="28" />
                        <span class="name">{name(g.champion)}</span>
                        <span class="dim num">
                          {clock(g.seconds)} · {deathsText(g.deaths.length)}
                        </span>
                        <Show when={badgesOf(g).length > 0}>
                          <span class="game-badge-row">
                            <BadgeChips badges={badgesOf(g)} max={2} />
                          </span>
                        </Show>
                      </button>
                    </li>
                  )}
                </For>
              </ol>
              <div>
                <GameReview
                  game={shown()}
                  name={name}
                  badges={badgesOf(shown())}
                  rarity={rarity()}
                  online={props.online}
                  onChange={() => setVersion((v) => v + 1)}
                />
                <YourPatterns games={games()} />
                <YourBadges games={owned()} rarity={rarity()} />
                <YourChampions
                  games={games()}
                  catalog={props.catalog}
                  snapshot={props.snapshot}
                  online={props.online}
                />
                <YourYear games={games()} name={name} />
              </div>
            </div>
          )}
        </Show>
      </Loading>
    </article>
  );
}

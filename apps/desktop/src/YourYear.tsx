import { For, Show } from "solid-js";
import { preciseClock } from "./clear";
import { percent } from "./tier";
import type { GameRecord } from "./types";
import { WRAPPED_GAMES, wrapped } from "./wrapped";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The player's year in League, looked back on from the games Rift recorded. */
export function YourYear(props: { games: GameRecord[]; name: (slug: string) => string; now?: number }) {
  const year = () => wrapped(props.games, props.now ?? Date.now());
  return (
    <section class="your-year" aria-label="Your year">
      <Show
        when={year()}
        fallback={<p class="meta">Your year in League appears here after {WRAPPED_GAMES} games this year.</p>}
      >
        {(y) => {
          const cards = () => {
            const { best, nemesis, killer, fastestClear: clear, mostPlayed: main } = y();
            const won = (t: { wins: number; games: number }) => percent(t.wins / t.games);
            return [
              { label: "Games", value: `${y().games}`, detail: `${Math.round(y().hours)} hours` },
              { label: "Won", value: percent(y().wins / y().games), detail: `${y().wins} games` },
              { label: "Your main", value: props.name(main.champion), detail: `${main.games} games, ${won(main)} won` },
              best && {
                label: "Your best",
                value: props.name(best.champion),
                detail: `${won(best)} won in ${best.games} games`,
              },
              { label: "Longest win streak", value: `${y().longestStreak}`, detail: "games in a row" },
              {
                label: "Busiest month",
                value: MONTHS[y().busiestMonth.month],
                detail: `${y().busiestMonth.games} games`,
              },
              nemesis && {
                label: "Your nemesis",
                value: props.name(nemesis.champion),
                detail: `beaten ${nemesis.wins} of ${nemesis.games} times`,
              },
              killer && {
                label: "Killed you most",
                value: props.name(killer.champion),
                detail: `${killer.deaths} times`,
              },
              clear && {
                label: "Fastest full clear",
                value: preciseClock(clear.seconds),
                detail: `on ${props.name(clear.champion)}`,
              },
            ].filter((c) => !!c);
          };
          return (
            <>
              <h3>Your {y().year}</h3>
              <ul class="year-cards">
                <For each={cards()}>
                  {(c) => (
                    <li class="year-card">
                      <span class="dim">{c.label}</span>
                      <strong class="year-value">{c.value}</strong>
                      <span class="dim">{c.detail}</span>
                    </li>
                  )}
                </For>
              </ul>
            </>
          );
        }}
      </Show>
    </section>
  );
}

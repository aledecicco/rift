import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchBenchmark, fetchGames } from "./api";
import { Icon } from "./icons";
import { ROLE_LABEL } from "./tier";
import type { Benchmark, GameRecord, Pace, RankFilter, Role } from "./types";

/** The minutes players compare their CS at. */
const MARKS = [10, 15, 20];
/** Your pace comes from your latest games on the champion in the role. */
export const RECENT_GAMES = 10;

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
export const clock = (seconds: number) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[half] as number) : ((sorted[half - 1] as number) + (sorted[half] as number)) / 2;
};

/** CS at one minute mark: yours, the usual for the champion and role, and where yours stands. */
interface Mark {
  minute: number;
  you: number | null;
  usual: number | null;
  /** Ahead or behind once yours leaves the middle half of players; null with nothing to compare. */
  standing: Pace["standing"] | null;
}

function marks(newestFirst: GameRecord[], slug: string, role: Role, benchmark: Benchmark | null): Mark[] {
  const mine = newestFirst.filter((g) => g.champion === slug && g.role === role).slice(0, RECENT_GAMES);
  return MARKS.flatMap((minute) => {
    const reached = mine.flatMap((g) => g.cs[minute - 1] ?? []);
    const you = reached.length > 0 ? Math.round(median(reached)) : null;
    const usual = benchmark?.cs[minute - 1] ?? null;
    if (you === null && usual === null) return [];
    const standing =
      you === null || usual === null ? null : you > usual.high ? "ahead" : you < usual.low ? "behind" : "even";
    return [{ minute, you, usual: usual?.mid ?? null, standing }];
  });
}

/**
 * CS at 10, 15 and 20 minutes on this champion and role: yours from your latest games beside the usual,
 * or the usual alone before you have played it there.
 */
export function PacePanel(props: { slug: string; lane: Role; rank: RankFilter }) {
  const benchmark = createMemo(() => fetchBenchmark(props.slug, props.lane, props.rank));
  const games = createMemo(() => fetchGames());
  const shown = () => marks(games(), props.slug, props.lane, benchmark());
  return (
    <Errored fallback={(err) => <p class="error">Could not load the pace: {String(err())}</p>}>
      <Loading>
        <Show when={shown().length > 0}>
          <section class="pace-panel" aria-label="Pace">
            <h3>Pace · {ROLE_LABEL[props.lane]}</h3>
            <ul class="thirds" aria-label="CS by minute">
              <For each={shown()}>
                {(mark) => (
                  <li class="third">
                    <b>CS at {mark.minute}:00</b>
                    <Show when={mark.you !== null}>
                      <span class={["you", mark.standing]}>
                        <small>You</small> {mark.you}
                        <Show when={mark.standing === "ahead" || mark.standing === "behind"}>
                          <span role="img" aria-label={mark.standing === "ahead" ? "Ahead" : "Behind"}>
                            <Icon name={mark.standing === "ahead" ? "up" : "down"} size={14} />
                          </span>
                        </Show>
                      </span>
                    </Show>
                    <Show when={mark.usual}>
                      {(usual) => (
                        <span>
                          <small>Usual</small> {whole(usual())}
                        </span>
                      )}
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>
      </Loading>
    </Errored>
  );
}

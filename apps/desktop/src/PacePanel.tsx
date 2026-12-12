import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchBenchmark, fetchGames } from "./api";
import { Icon } from "./icons";
import { LENGTH_EDGES, MIN_LENGTH_GAMES, phaseLabel } from "./lengths";
import { percent, ROLE_LABEL } from "./tier";
import type { Benchmark, GameRecord, LengthStats, Pace, RankFilter, Role } from "./types";

/** CS a minute is read over the first 20 minutes, before games start to end. */
const CS_MINUTES = 20;
/** Your CS a minute comes from your latest games on the champion in the role. */
export const RECENT_GAMES = 10;
const ITEMS = ["First item", "Second item", "Third item"];

export const clock = (seconds: number) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[half] as number) : ((sorted[half - 1] as number) + (sorted[half] as number)) / 2;
};

/** CS a minute: yours, the usual for the champion and role, and where yours stands. */
interface Farm {
  you: number | null;
  usual: number | null;
  /** Ahead or behind once yours leaves the middle half of players; null with nothing to compare. */
  standing: Pace["standing"] | null;
}

function farm(mine: GameRecord[], benchmark: Benchmark | null): Farm | null {
  const reached = mine.slice(0, RECENT_GAMES).flatMap((g) => g.cs[CS_MINUTES - 1] ?? []);
  const you = reached.length > 0 ? median(reached) : null;
  const usual = benchmark?.cs[CS_MINUTES - 1] ?? null;
  if (you === null && usual === null) return null;
  const standing =
    you === null || usual === null ? null : you > usual.high ? "ahead" : you < usual.low ? "behind" : "even";
  return { you, usual: usual?.mid ?? null, standing };
}

/** The champion's win rate in games of each length, for the lengths with enough games to say. */
function byLength(lengths: LengthStats | undefined) {
  const edges = [0, ...LENGTH_EDGES];
  return edges.flatMap((from, i) => {
    const games = lengths?.games[i] ?? 0;
    if (games < MIN_LENGTH_GAMES) return [];
    return [{ label: phaseLabel({ from, to: edges[i + 1] ?? null }), rate: (lengths?.wins[i] ?? 0) / games }];
  });
}

const perMinute = (cs: number) => (cs / CS_MINUTES).toFixed(1);

/**
 * How the champion plays in this role, and how you play it: its win rate by game length, when its
 * first three items are usually done, then your record and your CS a minute beside the usual.
 */
export function PacePanel(props: { slug: string; lane: Role; rank: RankFilter; lengths?: LengthStats }) {
  const benchmark = createMemo(() => fetchBenchmark(props.slug, props.lane, props.rank));
  const games = createMemo(() => fetchGames());
  const mine = () => games().filter((g) => g.champion === props.slug && g.role === props.lane);
  const wins = () => byLength(props.lengths);
  const items = () =>
    ITEMS.flatMap((label, i) => {
      const usual = benchmark()?.core_item_times[i];
      return usual ? [{ label, at: usual.mid }] : [];
    });
  const record = () => {
    const decided = mine().filter((g) => g.won !== null);
    const won = decided.filter((g) => g.won).length;
    return decided.length > 0 ? { won, lost: decided.length - won, rate: won / decided.length } : null;
  };
  const cs = () => farm(mine(), benchmark());
  return (
    <Errored fallback={(err) => <p class="error">Could not load the pace: {String(err())}</p>}>
      <Loading>
        <Show when={wins().length > 0 || items().length > 0 || record() || cs()}>
          <section class="pace-panel" aria-label="Pace">
            <h3>Pace · {ROLE_LABEL[props.lane]}</h3>
            <Show when={wins().length > 0}>
              <h4 id="pace-wins">Win rate by game length</h4>
              <ul class="thirds" aria-labelledby="pace-wins">
                <For each={wins()}>
                  {(length) => (
                    <li class="third">
                      <b>{length.label}</b>
                      <span class={length.rate >= 0.5 ? "good" : "bad"}>{percent(length.rate)}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={items().length > 0}>
              <h4 id="pace-items">Items usually done by</h4>
              <ul class="thirds" aria-labelledby="pace-items">
                <For each={items()}>
                  {(item) => (
                    <li class="third">
                      <b>{item.label}</b>
                      <span>{clock(item.at)}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={record() || cs()}>
              <h4 id="pace-you">{record() ? "Your games" : "Farm"}</h4>
              <ul class="thirds" aria-labelledby="pace-you">
                <Show when={record()}>
                  {(r) => (
                    <li class="third">
                      <b>Record</b>
                      <span>
                        {r().won} <small>Won</small> {r().lost} <small>Lost</small>
                      </span>
                      <span class={r().rate >= 0.5 ? "good" : "bad"}>{percent(r().rate)}</span>
                    </li>
                  )}
                </Show>
                <Show when={cs()}>
                  {(f) => (
                    <li class="third">
                      <b>CS a minute</b>
                      <Show when={f().you}>
                        {(you) => (
                          <span class={["you", f().standing]}>
                            <small>You</small> {perMinute(you())}
                            <Show when={f().standing === "ahead" || f().standing === "behind"}>
                              <span role="img" aria-label={f().standing === "ahead" ? "Ahead" : "Behind"}>
                                <Icon name={f().standing === "ahead" ? "up" : "down"} size={14} />
                              </span>
                            </Show>
                          </span>
                        )}
                      </Show>
                      <Show when={f().usual}>
                        {(usual) => (
                          <span>
                            <small>Usual</small> {perMinute(usual())}
                          </span>
                        )}
                      </Show>
                    </li>
                  )}
                </Show>
              </ul>
            </Show>
          </section>
        </Show>
      </Loading>
    </Errored>
  );
}

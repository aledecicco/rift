import { For, Show } from "solid-js";
import { championIcon } from "./api";
import { type Curve, curves, type Progress, typicalClick } from "./curves";
import { poolDoctor } from "./pool";
import { percent, ROLE_LABEL } from "./tier";
import type { Catalog, GameRecord, StatsSnapshot } from "./types";

const PROGRESS_TEXT: Record<Progress["kind"], (p: Progress) => string> = {
  clicked: (p) => `Clicked around game ${p.kind === "clicked" ? p.at : 0}`,
  climbing: () => "Still climbing",
  steady: () => "Steady from the start",
  early: () => "Too few games for a curve",
};

/** CS at 10 over the player's games on a champion, as a small line. */
function Sparkline(props: { values: number[] }) {
  const points = () => {
    const max = Math.max(...props.values, 1);
    const min = Math.min(...props.values, 0);
    const step = props.values.length > 1 ? 100 / (props.values.length - 1) : 0;
    return props.values
      .map((v, i) => `${(i * step).toFixed(1)},${(28 - ((v - min) / (max - min || 1)) * 26).toFixed(1)}`)
      .join(" ");
  };
  return (
    <svg class="sparkline" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points()} />
    </svg>
  );
}

/** Learning curves for each champion the player has played, and what their pool lacks. */
export function YourChampions(props: { games: GameRecord[]; catalog: Catalog; snapshot: StatsSnapshot }) {
  const all = () => curves(props.games);
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
  const advice = () => poolDoctor(props.games, props.catalog, props.snapshot);
  return (
    <section class="your-champions" aria-label="Your champions">
      <h3>Your champions</h3>
      <Show when={typicalClick(all())}>
        {(at) => <p>Your champions usually click around game {at()}: that is how long a new one takes you.</p>}
      </Show>
      <ul class="curves">
        <For each={all()}>
          {(c: Curve) => (
            <li class="curve">
              <img src={championIcon(props.catalog.version, c.champion)} alt="" width="24" height="24" />
              <span>{name(c.champion)}</span>
              <span class="dim">
                {c.games} games · {percent(c.wins / c.games)}
              </span>
              <Show when={c.rolling.length > 1}>
                <Sparkline values={c.rolling} />
              </Show>
              <span class="progress">{PROGRESS_TEXT[c.progress.kind](c.progress)}</span>
            </li>
          )}
        </For>
      </ul>
      <Show when={advice()}>
        {(a) => (
          <div class="pool-doctor">
            <h4>Your {ROLE_LABEL[a().role]} pool</h4>
            <Show when={a().notes.length > 0} fallback={<p>No gaps: deep enough, varied, and no weak link.</p>}>
              <ul>
                <For each={a().notes}>{(n) => <li>{n}</li>}</For>
              </ul>
            </Show>
            <Show when={a().suggestion}>
              {(s) => (
                <p class="suggestion">
                  <img src={championIcon(props.catalog.version, s().slug)} alt="" width="24" height="24" />
                  <span>
                    Try <strong>{name(s().slug)}</strong>. {s().reason}
                  </span>
                </p>
              )}
            </Show>
          </div>
        )}
      </Show>
    </section>
  );
}

import { For, Show } from "solid-js";
import { championIcon } from "./api";
import { type Curve, curves, type Progress, typicalClick } from "./curves";
import { poolDoctor } from "./pool";
import { percent, ROLE_LABEL } from "./tier";
import type { Catalog, GameRecord, StatsSnapshot } from "./types";

/** Where a champion's curve stands; nothing before it has one. */
function progressText(p: Progress): string | null {
  switch (p.kind) {
    case "clicked":
      return `Clicked around game ${p.at}`;
    case "climbing":
      return "Still climbing";
    case "steady":
      return "Steady from the start";
    case "early":
      return null;
  }
}

/** CS at 10 over the player's games on a champion, from zero, as a small line. Needs two values. */
function Sparkline(props: { values: number[] }) {
  const points = () => {
    const top = Math.max(...props.values);
    const step = 100 / (props.values.length - 1);
    return props.values.map((v, i) => `${(i * step).toFixed(1)},${(28 - (v / top) * 26).toFixed(1)}`).join(" ");
  };
  return (
    <svg class="sparkline" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points()} />
    </svg>
  );
}

/** Learning curves for each champion the player has played, and what their pool lacks. */
export function YourChampions(props: {
  games: GameRecord[];
  catalog: Catalog;
  snapshot: StatsSnapshot;
  /** Whether the stats server answers; without it the snapshot is made up and the doctor reads games alone. */
  online?: boolean;
}) {
  const all = () => curves(props.games);
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
  const snapshot = () => (props.online ? props.snapshot : { ...props.snapshot, rows: [], bans: [], total_matches: 0 });
  const advice = () => poolDoctor(props.games, props.catalog, snapshot());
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
              <Show when={progressText(c.progress)}>{(text) => <span class="progress">{text()}</span>}</Show>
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

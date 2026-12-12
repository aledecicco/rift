import { createMemo, For, Show } from "solid-js";
import { ChampionCards } from "./ChampionCards";
import { championName } from "./catalog";
import { type Curve, curves, type Progress, typicalClick, WINDOW } from "./curves";
import { whole } from "./format";
import { ChampionIcon } from "./GameIcons";
import { LineChart } from "./LineChart";
import { poolDoctor } from "./pool";
import { favouriteSkins } from "./skins";
import { ROLE_LABEL } from "./tier";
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
  return (
    <LineChart
      class="sparkline"
      width={100}
      height={30}
      stretch
      yFromZero
      pad={2}
      lines={[{ points: props.values.map((value, i) => [i, value] as const) }]}
      says={(i) => `Games ${i + 1} to ${i + WINDOW} · ${whole(props.values[i] ?? 0)} CS at 10`}
    />
  );
}

/** Learning curves for each champion the player has played, and what their pool lacks. */
export function YourChampions(props: {
  games: GameRecord[];
  catalog: Catalog;
  snapshot: StatsSnapshot;
  /** Whether the stats server answers; without it the snapshot is made up and the doctor reads games alone. */
  online?: boolean;
  onOpen?: (slug: string) => void;
}) {
  const all = () => curves(props.games);
  const favourites = createMemo(() => favouriteSkins(props.games));
  const name = (slug: string) => championName(props.catalog, slug);
  const snapshot = () => (props.online ? props.snapshot : { ...props.snapshot, rows: [], bans: [], total_matches: 0 });
  const advice = () => poolDoctor(props.games, props.catalog, snapshot());
  return (
    <section class="your-champions" aria-label="Your champions">
      <h3>Your champions</h3>
      <Show when={typicalClick(all())}>{(at) => <p>A new champion usually clicks for you around game {at()}.</p>}</Show>
      <ChampionCards
        champions={all().map((c: Curve) => ({
          slug: c.champion,
          games: c.games,
          wins: c.wins,
          note: (c.rolling.length > 1 || progressText(c.progress)) && (
            <>
              <span>{progressText(c.progress)}</span>
              <Show when={c.rolling.length > 1}>
                <Sparkline values={c.rolling} />
              </Show>
            </>
          ),
        }))}
        catalog={props.catalog}
        favourites={favourites()}
        onOpen={props.onOpen}
      />
      <Show when={advice()}>
        {(a) => (
          <div class="pool-doctor">
            <h4>Your {ROLE_LABEL[a().role]} pool</h4>
            <Show when={a().notes.length > 0} fallback={<p>No gaps.</p>}>
              <ul>
                <For each={a().notes}>{(n) => <li>{n}</li>}</For>
              </ul>
            </Show>
            <Show when={a().suggestion}>
              {(s) => (
                <p class="suggestion">
                  <ChampionIcon catalog={props.catalog} slug={s().slug} size={24} decorative />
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

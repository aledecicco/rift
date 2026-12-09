import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchBuild, fetchTimelines, watchMoment } from "./api";
import { DEVIATION_TEXT, type Experiment, fromBuild, loadExperiments, report, saveExperiments } from "./experiments";
import { fingerprint } from "./fingerprint";
import { OPENED_TEXT } from "./GamesPage";
import { habits } from "./habits";
import { throws } from "./throws";
import { percent, ROLE_LABEL, winInterval } from "./tier";
import type { Catalog, ChampionId, OwnGame, Role } from "./types";
import { MIN_GAMES as WINS_GAMES, whatWins } from "./wins";

const likely = (wins: number, games: number) => winInterval(wins, games).map(percent).join("–");
const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/** What the player's own games, read minute by minute from Riot's records, say about them. */
export function InsightsPage(props: { catalog: Catalog; onBack: () => void; now?: () => number }) {
  const data = createMemo(() => fetchTimelines());
  const games = () => data().games;
  const timelines = () => games().map((g) => g.timeline);
  const name = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id)?.name ?? `#${id}`;

  return (
    <article class="insights">
      <button type="button" class="back" onClick={() => props.onBack()}>
        ← All champions
      </button>
      <h2>What your games say</h2>
      <Errored fallback={(err) => <p class="error">Could not read your games. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Reading your games from Riot…</p>}>
          <Show
            when={data().available}
            fallback={
              <p class="meta">Rift reads your games through the Rift server, which this build does not reach.</p>
            }
          >
            <p class="meta">
              From {games().length} of your games, minute by minute, as Riot recorded them.
              <Show when={data().missing > 0}> {data().missing} more arrive once Riot publishes them.</Show>
            </p>
            <WhatWins timelines={timelines()} />
            <Habits timelines={timelines()} />
            <Fingerprint timelines={timelines()} />
            <Throws games={games()} name={name} />
            <Experiments games={games()} catalog={props.catalog} name={name} now={props.now ?? Date.now} />
          </Show>
        </Loading>
      </Errored>
    </article>
  );
}

function WhatWins(props: { timelines: OwnGame["timeline"][] }) {
  const found = () => whatWins(props.timelines);
  return (
    <section aria-label="What wins your games">
      <h3>What wins your games</h3>
      <Show
        when={found().length > 0}
        fallback={
          <p class="meta">Needs {WINS_GAMES} games with a clear difference. So far, nothing early stands out.</p>
        }
      >
        <ul>
          <For each={found()}>
            {(f) => (
              <li>
                With {f.metric.label} above {whole(f.median)}, your usual, you win{" "}
                <strong>{percent(f.above.wins / f.above.games)}</strong>{" "}
                <span class="dim">
                  (likely {likely(f.above.wins, f.above.games)}, {f.above.games} games)
                </span>
                ; otherwise {percent(f.below.wins / f.below.games)}{" "}
                <span class="dim">
                  (likely {likely(f.below.wins, f.below.games)}, {f.below.games} games)
                </span>
                .
                <Show when={!f.clear}>
                  <span class="dim"> Could still be chance.</span>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}

function Habits(props: { timelines: OwnGame["timeline"][] }) {
  const found = () => habits(props.timelines);
  return (
    <section aria-label="Habits">
      <h3>Habits that cost you</h3>
      <Show
        when={found().length > 0}
        fallback={<p class="meta">None of the habits Rift knows shows up often and costs you.</p>}
      >
        <ul>
          <For each={found()}>
            {(h) => (
              <li>
                <strong>{h.habit.text}</strong>, in {h.shown} of {h.games} games. You win {percent(h.withIt)} then,{" "}
                {percent(h.without)} otherwise. <span class="dim">{h.habit.advice}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}

/** The player's fingerprint as a radar, each axis on its own fixed scale. */
function Fingerprint(props: { timelines: OwnGame["timeline"][] }) {
  const print = () => fingerprint(props.timelines);
  const point = (i: number, n: number, r: number) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    return [100 + Math.cos(angle) * r, 100 + Math.sin(angle) * r] as const;
  };
  return (
    <section aria-label="Fingerprint">
      <h3>How you play</h3>
      <Show when={print()} fallback={<p class="meta">Needs ten games.</p>}>
        {(axes) => (
          <div class="fingerprint">
            <svg viewBox="0 0 200 200" role="img" aria-label="Your play style">
              <For each={[0.25, 0.5, 0.75, 1]}>
                {(ring) => (
                  <polygon
                    class="ring"
                    points={axes()
                      .map((_, i) => point(i, axes().length, ring * 80).join(","))
                      .join(" ")}
                  />
                )}
              </For>
              <polygon
                class="shape"
                points={axes()
                  .map((a, i) => point(i, axes().length, a.score * 80).join(","))
                  .join(" ")}
              />
            </svg>
            <ul>
              <For each={axes()}>
                {(a) => (
                  <li title={`Full scale: ${a.axis.scale}`}>
                    {a.axis.label} <strong>{Math.round(a.score * 100)}</strong>
                    <span class="dim"> / 100 · full: {a.axis.scale}</span>
                  </li>
                )}
              </For>
            </ul>
          </div>
        )}
      </Show>
    </section>
  );
}

function Throws(props: { games: OwnGame[]; name: (id: ChampionId) => string }) {
  const found = () => throws(props.games).slice(0, 5);
  const [opened, setOpened] = createSignal<Record<string, string>>({});
  const watch = async (matchId: string, gameId: number, at: number) => {
    try {
      setOpened({ ...opened(), [matchId]: OPENED_TEXT[await watchMoment(gameId, at)] });
    } catch (e) {
      setOpened({ ...opened(), [matchId]: `Could not open the replay. ${String(e)}` });
    }
  };
  return (
    <section aria-label="Thrown games">
      <h3>Where the lead slipped</h3>
      <Show when={found().length > 0} fallback={<p class="meta">No lost game where your team led by 1,500 gold.</p>}>
        <ul>
          <For each={found()}>
            {(t) => (
              <li>
                {props.name(t.game.timeline.champion)},{" "}
                {new Date(t.game.ended_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}: your team
                led by {whole(t.peak)} at {t.peakMinute}:00. From {t.from}:00 to {t.to}:00 the lead fell {whole(t.drop)}{" "}
                gold
                {t.deaths + t.objectivesLost > 0
                  ? `, with ${[
                      t.deaths > 0 ? `${t.deaths} death${t.deaths > 1 ? "s" : ""} of yours` : "",
                      t.objectivesLost > 0
                        ? `${t.objectivesLost} objective${t.objectivesLost > 1 ? "s" : ""} lost`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" and ")}`
                  : ""}
                .{" "}
                <Show when={t.gameId}>
                  {(id) => (
                    <button
                      type="button"
                      class="link"
                      onClick={() => void watch(t.game.timeline.match_id, id(), t.from * 60)}
                    >
                      Watch from {t.from - 1}:45
                    </button>
                  )}
                </Show>
                <Show when={opened()[t.game.timeline.match_id]}>{(text) => <span class="meta"> {text()}</span>}</Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}

function Experiments(props: {
  games: OwnGame[];
  catalog: Catalog;
  name: (id: ChampionId) => string;
  now: () => number;
}) {
  const [all, setAll] = createSignal(loadExperiments());
  const [error, setError] = createSignal("");
  const update = (next: Experiment[]) => {
    saveExperiments(next);
    setAll(next);
  };
  const played = () => {
    const seen = new Map<string, { champion: ChampionId; role: Role }>();
    for (const g of [...props.games].reverse()) {
      const { champion, role } = g.timeline;
      if (role && !seen.has(`${champion}-${role}`)) seen.set(`${champion}-${role}`, { champion, role });
    }
    return [...seen.values()];
  };
  const [choice, setChoice] = createSignal(0);
  const start = async () => {
    setError("");
    const pick = played()[choice()];
    const slug = props.catalog.champions.find((c) => c.id === pick?.champion)?.slug;
    if (!pick || !slug) return;
    try {
      update([...all(), fromBuild(pick.champion, await fetchBuild(slug, pick.role, "ALL"), props.now())]);
    } catch (e) {
      setError(`Could not read this patch's build. ${String(e)}`);
    }
  };

  return (
    <section aria-label="Experiments">
      <h3>Experiments</h3>
      <p class="meta">
        Commit to a build for a while. Rift checks every game against it, item by item, skill by skill, and compares the
        games that kept it with your games before.
      </p>
      <For each={all()}>
        {(exp) => {
          const r = () => report(exp, props.games);
          return (
            <div class="experiment">
              <h4>
                {props.name(exp.champion)} · {ROLE_LABEL[exp.role]}
                <button type="button" class="link" onClick={() => update(all().filter((e) => e.id !== exp.id))}>
                  End
                </button>
              </h4>
              <p class="dim">
                {exp.items.map((i) => i.name).join(" → ")} · max {exp.maxOrder.join(" > ")}
                {exp.keystone ? ` · ${exp.keystone.name}` : ""}
              </p>
              <p>
                Kept the plan in {r().followed.games} game{r().followed.games === 1 ? "" : "s"}
                <Show when={r().followed.games > 0}>, winning {percent(r().followed.wins / r().followed.games)}</Show>.
                <Show when={r().baseline.games > 0}>
                  {" "}
                  Before: {percent(r().baseline.wins / r().baseline.games)} over {r().baseline.games}.
                </Show>
              </p>
              <Show when={r().strayed.length > 0}>
                <ul>
                  <For each={r().strayed}>
                    {(s) => (
                      <li class="dim">
                        {s.game.timeline.win ? "Win" : "Loss"}:{" "}
                        {s.how.map((d) => DEVIATION_TEXT(d, exp.keystone?.name ?? "")).join("; ")}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          );
        }}
      </For>
      <Show when={played().length > 0}>
        <div class="experiment-start">
          <select
            aria-label="Champion and role"
            value={choice()}
            onChange={(e) => setChoice(Number(e.currentTarget.value))}
          >
            <For each={played()}>
              {(p, i) => (
                <option value={i()}>
                  {props.name(p.champion)} · {ROLE_LABEL[p.role]}
                </option>
              )}
            </For>
          </select>
          <button type="button" onClick={() => void start()}>
            Start from this patch's build
          </button>
        </div>
      </Show>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </section>
  );
}

import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchBuild, fetchTimelines } from "./api";
import { DEVIATION_TEXT, type Experiment, fromBuild, loadExperiments, report, saveExperiments } from "./experiments";
import { fingerprint } from "./fingerprint";
import { habits } from "./habits";
import { watchFrom } from "./replay";
import { throws } from "./throws";
import { ROLE_LABEL } from "./tier";
import { verdict } from "./tilt";
import type { Catalog, ChampionId, OwnGame, Role } from "./types";
import { Call, VerdictTile } from "./VerdictTile";
import { verdictOf, whole } from "./verdict";
import { whatWins } from "./wins";

const count = (n: number) => Math.round(n).toLocaleString("en-US");
const games = (n: number) => (n === 1 ? "1 game" : `${n} games`);

/** The blocks this page reads from the player's games, named while they cannot be read. */
const BLOCKS = [
  "What wins your games",
  "Habits that cost you",
  "How you play",
  "Where the lead slipped",
  "Experiments",
];

/** What the player's own games, read minute by minute from Riot's records, say about them. */
export function InsightsPage(props: {
  catalog: Catalog;
  now?: () => number;
  /** Whether the Rift stats server answers: every block here reads from it. */
  online?: boolean;
}) {
  return (
    <article class="insights">
      <h2>What your games say</h2>
      <Show when={props.online} fallback={<OffAir />}>
        <Readings catalog={props.catalog} now={props.now ?? Date.now} />
      </Show>
    </article>
  );
}

/** The blocks, switched off. */
function OffAir() {
  return (
    <ul class="off-air" aria-label="Insights">
      <For each={BLOCKS}>{(b) => <li aria-disabled="true">{b}</li>}</For>
    </ul>
  );
}

function Readings(props: { catalog: Catalog; now: () => number }) {
  const data = createMemo(() => fetchTimelines());
  const owned = () => data().games;
  const timelines = () => owned().map((g) => g.timeline);
  const champion = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id);
  const name = (id: ChampionId) => champion(id)?.name ?? `#${id}`;
  const icon = (id: ChampionId) => championIcon(props.catalog.version, champion(id)?.slug ?? "");

  return (
    <Errored fallback={(err) => <p class="error">Could not read your games: {String(err())}</p>}>
      <Loading fallback={<p class="meta">Reading your games from Riot…</p>}>
        <Show when={data().available} fallback={<OffAir />}>
          <div class="thirds">
            <span class="third">
              <b>Games</b>
              <span>{owned().length}</span>
            </span>
            <Show when={data().missing > 0}>
              <span class="third">
                <b>On the way</b>
                <span>{data().missing}</span>
              </span>
            </Show>
          </div>
          <WhatWins timelines={timelines()} />
          <Habits timelines={timelines()} />
          <Fingerprint timelines={timelines()} />
          <Throws games={owned()} name={name} icon={icon} />
          <Experiments games={owned()} catalog={props.catalog} name={name} icon={icon} now={props.now} />
        </Show>
      </Loading>
    </Errored>
  );
}

/** Early numbers that go with the player's wins, where their games show it clearly. */
function WhatWins(props: { timelines: OwnGame["timeline"][] }) {
  const found = () => whatWins(props.timelines).filter((f) => f.clear);
  return (
    <Show when={found().length > 0}>
      <section aria-label="What wins your games">
        <h3>What wins your games</h3>
        <ul class="verdicts">
          <For each={found()}>
            {(f) => {
              const [rate, other] = [f.above.wins / f.above.games, f.below.wins / f.below.games];
              const call = verdictOf(rate, other);
              return (
                <VerdictTile
                  label={`${f.metric.title} over ${count(f.median)}`}
                  rate={rate}
                  other={other}
                  against="otherwise"
                  verdict={call}
                  meaning={`With ${f.metric.label} above ${count(f.median)}, your usual, you win ${call === "worse" ? "less" : "more"}.`}
                />
              );
            }}
          </For>
        </ul>
      </section>
    </Show>
  );
}

/** Known mistakes that show up often in the player's games and cost them. */
function Habits(props: { timelines: OwnGame["timeline"][] }) {
  const found = () => habits(props.timelines);
  return (
    <Show when={found().length > 0}>
      <section aria-label="Habits that cost you">
        <h3>Habits that cost you</h3>
        <ul class="verdicts">
          <For each={found()}>
            {(h) => (
              <VerdictTile
                label={h.habit.title}
                rate={h.withIt}
                other={h.without}
                against="without it"
                verdict={verdictOf(h.withIt, h.without)}
                meaning={h.habit.advice}
              >
                <span class="tile-label">
                  In {h.shown} of {games(h.games)}
                </span>
              </VerdictTile>
            )}
          </For>
        </ul>
      </section>
    </Show>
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
    <Show when={print()}>
      {(axes) => (
        <section aria-label="How you play">
          <h3>How you play</h3>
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
            <ul class="axes">
              <For each={axes()}>
                {(a) => (
                  <li>
                    <span class="tile-label">{a.axis.label}</span>
                    <strong>{Math.round(a.score * 100)}</strong>
                    <span class="meta">100 is {a.axis.scale}</span>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </section>
      )}
    </Show>
  );
}

/** Lost games the player's team led, and the minutes the lead fell the most. */
function Throws(props: { games: OwnGame[]; name: (id: ChampionId) => string; icon: (id: ChampionId) => string }) {
  const found = () => throws(props.games).slice(0, 5);
  const [opened, setOpened] = createSignal<Record<string, string>>({});
  const [watching, setWatching] = createSignal(false);
  const watch = async (matchId: string, gameId: number, at: number) => {
    setWatching(true);
    await watchFrom(gameId, at, (text) => setOpened({ ...opened(), [matchId]: text }));
    setWatching(false);
  };
  const date = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <Show when={found().length > 0}>
      <section aria-label="Where the lead slipped">
        <h3>Where the lead slipped</h3>
        <ol class="throws">
          <For each={found()}>
            {(t) => (
              <li>
                <img src={props.icon(t.game.timeline.champion)} alt="" width="40" height="40" />
                <span class="throw-name">
                  <b>{props.name(t.game.timeline.champion)}</b>
                  <span class="tile-label">{date(t.game.ended_at)}</span>
                </span>
                <span class="throw-drop">
                  <strong>−{count(t.drop)}</strong>
                  <span class="tile-label">
                    gold, {t.from}:00 to {t.to}:00
                  </span>
                </span>
                <span class="throw-facts tile-label">
                  <span>
                    Led by {count(t.peak)} at {t.peakMinute}:00
                  </span>
                  <Show when={t.deaths > 0}>
                    <span>{t.deaths === 1 ? "1 death" : `${t.deaths} deaths`}</span>
                  </Show>
                  <Show when={t.objectivesLost > 0}>
                    <span>{t.objectivesLost === 1 ? "1 objective lost" : `${t.objectivesLost} objectives lost`}</span>
                  </Show>
                </span>
                <Show when={t.gameId}>
                  {(id) => (
                    <button
                      type="button"
                      class="link"
                      disabled={watching()}
                      onClick={() => void watch(t.game.timeline.match_id, id(), t.from * 60)}
                    >
                      Watch from {t.from - 1}:45
                    </button>
                  )}
                </Show>
                <Show when={opened()[t.game.timeline.match_id]}>{(text) => <p class="meta">{text()}</p>}</Show>
              </li>
            )}
          </For>
        </ol>
      </section>
    </Show>
  );
}

function Experiments(props: {
  games: OwnGame[];
  catalog: Catalog;
  name: (id: ChampionId) => string;
  icon: (id: ChampionId) => string;
  now: () => number;
}) {
  // Read again after each change, and when the client shows another account.
  const [changes, setChanges] = createSignal(0);
  const all = () => (changes(), loadExperiments());
  const [error, setError] = createSignal("");
  const update = (next: Experiment[]) => {
    saveExperiments(next);
    setChanges((n) => n + 1);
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
      setError(`Could not read this patch's build: ${String(e)}`);
    }
  };

  return (
    <Show when={all().length + played().length > 0}>
      <section aria-label="Experiments">
        <h3>Experiments</h3>
        <p class="meta">Follow this patch's build on one champion, and see how the games that keep it go.</p>
        <For each={all()}>
          {(exp) => {
            const r = () => report(exp, props.games);
            const call = () =>
              verdict({
                games: r().followed.games,
                wins: r().followed.wins,
                otherGames: r().baseline.games,
                otherWins: r().baseline.wins,
              });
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
                <div class="thirds">
                  <span class="third">
                    <b>Kept the plan</b>
                    <span>{games(r().followed.games)}</span>
                  </span>
                  <Show when={r().followed.games > 0}>
                    <span class="third">
                      <b>Won</b>
                      <span>{whole(r().followed.wins / r().followed.games)}</span>
                    </span>
                  </Show>
                  <Show when={r().baseline.games > 0}>
                    <span class="third">
                      <b>Before</b>
                      <span>{whole(r().baseline.wins / r().baseline.games)}</span>
                    </span>
                  </Show>
                  <Show when={call()}>{(v) => <Call verdict={v()} />}</Show>
                </div>
                <Show when={r().strayed.length > 0}>
                  <ul class="strayed">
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
          <fieldset class="picker" aria-label="Champion and role">
            <For each={played()}>
              {(p, i) => (
                <button type="button" aria-pressed={choice() === i() ? "true" : "false"} onClick={() => setChoice(i())}>
                  <img src={props.icon(p.champion)} alt="" width="28" height="28" />
                  {props.name(p.champion)} · {ROLE_LABEL[p.role]}
                </button>
              )}
            </For>
          </fieldset>
          <button type="button" onClick={() => void start()}>
            Start from this patch's build
          </button>
        </Show>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
      </section>
    </Show>
  );
}

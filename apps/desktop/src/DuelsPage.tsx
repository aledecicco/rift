import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { duelAnswer, duelQueue, fetchDuelLadder } from "./api";
import { recordText, resultText, rival, ruleLabel, secondsLeft, stageText, wonShare } from "./duels";
import type { DuelLadder, DuelStanding, DuelView } from "./types";

/**
 * Duels: the player's rating and record, the queue for a ranked duel, the duel that is on, who
 * they have duelled, and the ladder.
 */
export function DuelsPage(props: { view: DuelView | null; now?: () => number }) {
  return (
    <article class="duels">
      <h2>Duels</h2>
      <Show
        when={props.view}
        fallback={
          <p class="meta">
            Duels are 1v1s Rift sets up and referees, with a record against every opponent and a ladder of their own.
            They need the Rift server and your Riot sign-in: sign in with Riot, top right, once it is open.
          </p>
        }
      >
        {(view) => <Arena view={view()} now={props.now ?? Date.now} />}
      </Show>
    </article>
  );
}

function Arena(props: { view: DuelView; now: () => number }) {
  const home = () => props.view.home;
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const act = async (call: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await call();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const share = () => wonShare(home().record);
  return (
    <>
      <section class="duel-standing" aria-label="Your standing">
        <div class="duel-rating">
          <strong class="num">{home().standing.rating}</strong>
          <span class="dim">
            {home().standing.rank
              ? `Rating · #${home().standing.rank} in your region`
              : "Rating · unranked until your first queue duel"}
          </span>
        </div>
        <dl>
          <div>
            <dt>Ranked</dt>
            <dd class="num">{recordText(home().standing.record)}</dd>
          </div>
          <div>
            <dt>All duels</dt>
            <dd class="num">
              {recordText(home().record)}
              <Show when={share() !== null}>
                <span class="dim"> · {share()}%</span>
              </Show>
            </dd>
          </div>
        </dl>
      </section>

      <section class="duel-now" aria-label="Play">
        <Show
          when={home().active}
          fallback={
            <>
              <button
                type="button"
                class={["duel-queue", home().queued ? "waiting" : ""]}
                disabled={busy()}
                onClick={() => void act(() => duelQueue(!home().queued))}
              >
                {home().queued ? "Leave the queue" : "Find a duel"}
              </button>
              <span class="meta" role="status">
                {home().queued
                  ? "Looking for someone near your rating. Keep Rift and the League client open."
                  : "Classic rule, any champion, against someone near your rating. Only queue duels move the ladder."}
              </span>
            </>
          }
        >
          {(duel) => (
            <div class="duel-active">
              <strong>
                {duel().ranked ? "Ranked duel" : "Duel"} against {rival(duel(), props.view.me).name} ·{" "}
                {ruleLabel(duel().terms.rule)}
              </strong>
              <span class="meta" role="status">
                {stageText(props.view)}
              </span>
            </div>
          )}
        </Show>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
      </section>

      <Show when={home().last}>
        {(last) => (
          <section
            class={["duel-result", last().state === "void" ? "" : last().winner === props.view.me ? "win" : "loss"]}
            aria-label="Last duel"
          >
            <strong>{resultText(last(), props.view.me).title}</strong>
            <span>{resultText(last(), props.view.me).line}</span>
          </section>
        )}
      </Show>

      <Show when={home().outgoing.length > 0}>
        <section aria-label="Challenges sent">
          <h3>Challenges sent</h3>
          <ul class="duel-list">
            <For each={home().outgoing}>
              {(d) => (
                <li>
                  <span>
                    {d.opponent.name} · {ruleLabel(d.terms.rule)}
                  </span>
                  <span class="dim num">{secondsLeft(d, props.now())} s</span>
                  <button type="button" disabled={busy()} onClick={() => void act(() => duelAnswer(d.id, "cancel"))}>
                    Cancel
                  </button>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>

      <Show when={home().versus.length > 0}>
        <section aria-label="Head to head">
          <h3>Head to head</h3>
          <table class="duel-table">
            <thead>
              <tr>
                <th scope="col">Opponent</th>
                <th scope="col">Won–lost</th>
                <th scope="col">Won</th>
              </tr>
            </thead>
            <tbody>
              <For each={home().versus}>
                {(v) => (
                  <tr>
                    <th scope="row">{v.opponent.name}</th>
                    <td>{recordText(v.record)}</td>
                    <td>{wonShare(v.record)}%</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
      </Show>

      <Ladder me={props.view.me} />
    </>
  );
}

const NO_LADDER: DuelLadder = { top: [], me: null };

function Row(props: { standing: DuelStanding; me: string }) {
  return (
    <tr class={{ mine: props.standing.player.puuid === props.me }}>
      <td>{props.standing.rank ?? ""}</td>
      <th scope="row">{props.standing.player.name}</th>
      <td>{props.standing.rating}</td>
      <td>{recordText(props.standing.record)}</td>
    </tr>
  );
}

function Ladder(props: { me: string }) {
  const [world, setWorld] = createSignal(false);
  const ladder = createMemo(() => fetchDuelLadder(world()).catch(() => NO_LADDER));
  return (
    <section aria-label="Ladder">
      <div class="duel-ladder-head">
        <h3>Ladder</h3>
        <fieldset class="segmented" aria-label="Ladder of">
          <button type="button" aria-pressed={world() ? "false" : "true"} onClick={() => setWorld(false)}>
            Your region
          </button>
          <button type="button" aria-pressed={world() ? "true" : "false"} onClick={() => setWorld(true)}>
            World
          </button>
        </fieldset>
      </div>
      <Loading fallback={<p class="meta">Reading the ladder…</p>}>
        <Show
          when={ladder().top.length > 0}
          fallback={<p class="meta">Nobody has played a queue duel here yet. The first one tops the ladder.</p>}
        >
          <table class="duel-table ladder">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Player</th>
                <th scope="col">Rating</th>
                <th scope="col">Won–lost</th>
              </tr>
            </thead>
            <tbody>
              <For each={ladder().top}>{(s) => <Row standing={s} me={props.me} />}</For>
              <Show when={ladder().me && !ladder().top.some((s) => s.player.puuid === props.me) && ladder().me}>
                {(mine) => <Row standing={mine()} me={props.me} />}
              </Show>
            </tbody>
          </table>
        </Show>
      </Loading>
    </section>
  );
}

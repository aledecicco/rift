import { createSignal, For, onCleanup, Show } from "solid-js";
import { duelAnswer } from "./api";
import { championById } from "./catalog";
import { CHALLENGE_SECONDS, recordText, ruleLabel, secondsLeft, termsLines } from "./duels";
import { ChampionIcon } from "./GameIcons";
import { failure } from "./States";
import type { Catalog, ChampionId, Duel, DuelView } from "./types";

/**
 * A challenge that has just arrived, over whatever the player was looking at: who it is from,
 * what it is played to, their record against them, and a minute to answer.
 */
export function DuelChallenge(props: { view: DuelView | null; catalog: Catalog; now?: () => number }) {
  const incoming = () => props.view?.home.incoming[0] ?? null;
  return (
    <Show when={incoming()} keyed>
      {(duel) => <Card duel={duel} view={props.view as DuelView} catalog={props.catalog} now={props.now ?? Date.now} />}
    </Show>
  );
}

function Card(props: { duel: Duel; view: DuelView; catalog: Catalog; now: () => number }) {
  const [now, setNow] = createSignal(props.now());
  const tick = setInterval(() => setNow(props.now()), 250);
  onCleanup(() => clearInterval(tick));
  const [answered, setAnswered] = createSignal(false);
  const [error, setError] = createSignal("");
  const champion = (id: ChampionId) => championById(props.catalog, id);
  const name = (id: ChampionId) => champion(id)?.name ?? `#${id}`;
  const left = () => secondsLeft(props.duel, now());
  const versus = () => props.view.home.versus.find((v) => v.opponent.puuid === props.duel.challenger.puuid);
  /** The champions the duel is set to, the challenger's first; none when the pick is free. */
  const picks = (): [ChampionId, ChampionId] | null => {
    const lock = props.duel.terms.champions;
    if (lock.kind === "mirror") return [lock.champion, lock.champion];
    return lock.kind === "each" ? [lock.challenger, lock.opponent] : null;
  };
  const answer = async (what: "accept" | "decline") => {
    setAnswered(true);
    setError("");
    try {
      await duelAnswer(props.duel.id, what);
    } catch (e) {
      setError(failure("That did not go through.", e));
      setAnswered(false);
    }
  };
  const portrait = (id: ChampionId | undefined) => (
    <Show when={id !== undefined && champion(id)}>
      {(c) => <ChampionIcon catalog={props.catalog} slug={c().slug} size={72} />}
    </Show>
  );
  return (
    <div class="duel-scrim">
      <section class="duel-card" role="alertdialog" aria-label={`Duel challenge from ${props.duel.challenger.name}`}>
        <p class="duel-kicker">
          <span class="tally" aria-hidden="true" />
          Duel · {ruleLabel(props.duel.terms.rule)}
        </p>
        <div class="duel-versus">
          <div class="duel-side">
            {portrait(picks()?.[0])}
            <strong>{props.duel.challenger.name}</strong>
            <span class="dim">challenges you</span>
          </div>
          <span class="duel-vs" aria-hidden="true">
            VS
          </span>
          <div class="duel-side mine">
            {portrait(picks()?.[1])}
            <strong>You</strong>
            <Show when={versus()} fallback={<span class="dim">First duel between you</span>}>
              {(v) => <span class="dim">You are {recordText(v().record)} against them</span>}
            </Show>
          </div>
        </div>
        <ul class="duel-terms">
          <For each={termsLines(props.duel, props.view.me, name)}>{(line) => <li>{line}</li>}</For>
        </ul>
        <div
          class="duel-clock"
          role="timer"
          aria-label={`${left()} seconds to answer`}
          style={{ "--left": `${(left() / CHALLENGE_SECONDS) * 100}%` }}
        >
          <span />
        </div>
        <div class="duel-actions">
          <button
            type="button"
            class="accept"
            disabled={answered() || left() === 0}
            onClick={() => void answer("accept")}
          >
            Accept
          </button>
          <button type="button" class="decline" disabled={answered()} onClick={() => void answer("decline")}>
            Decline
          </button>
          <span class="dim num">{left()} s</span>
        </div>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
      </section>
    </div>
  );
}

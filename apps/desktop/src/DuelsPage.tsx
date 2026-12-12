import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { duelAnswer, duelJoin, duelQueue, fetchDuelSeason } from "./api";
import {
  recordText,
  resultText,
  rival,
  ruleLabel,
  seasonName,
  seasonText,
  secondsLeft,
  stageText,
  wonShare,
} from "./duels";
import { Empty, failure, Skeleton } from "./States";
import type { DuelStanding, DuelStandings, DuelView } from "./types";

/**
 * Duels: the month's season with the player's place in it, the queue for a season duel, the duel
 * that is on, who they have duelled, the season's standings and where past seasons ended.
 */
export function DuelsPage(props: { view: DuelView | null; now?: () => number }) {
  return (
    <article class="duels">
      <h2>Duels</h2>
      <Show when={props.view} fallback={<Empty title="No duels yet">Sign in with Riot to duel.</Empty>}>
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
      setError(failure("That did not go through.", e));
    }
    setBusy(false);
  };
  const season = () => home().season;
  const share = () => wonShare(home().record);
  return (
    <>
      <section class="duel-standing" aria-label="Season">
        <div class="duel-rating">
          <Show when={home().standing} fallback={<strong>{seasonName(season().id)} season</strong>}>
            {(mine) => (
              <>
                <strong class="num">{mine().points}</strong>
                <span class="dim">
                  {seasonName(season().id)} points{mine().rank ? ` · #${mine().rank}` : ""}
                </span>
              </>
            )}
          </Show>
        </div>
        <dl>
          <div>
            <dt>Season</dt>
            <dd class="num">{home().standing ? recordText(home().standing?.record ?? home().record) : "–"}</dd>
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
              <Show
                when={season().joined}
                fallback={
                  <button type="button" class="duel-queue" disabled={busy()} onClick={() => void act(duelJoin)}>
                    Join {seasonName(season().id)}
                  </button>
                }
              >
                <button
                  type="button"
                  class={["duel-queue", home().queued ? "waiting" : ""]}
                  disabled={busy() || season().state !== "running"}
                  onClick={() => void act(() => duelQueue(!home().queued))}
                >
                  {home().queued ? "Leave the queue" : "Find a duel"}
                </button>
              </Show>
              <span class="meta" role="status">
                {home().queued ? "Looking for an opponent" : seasonText(season())}
              </span>
            </>
          }
        >
          {(duel) => (
            <div class="duel-active">
              <strong>
                {duel().ranked ? "Season duel" : "Duel"} against {rival(duel(), props.view.me).name} ·{" "}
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

      <Standings me={props.view.me} season={season().id} />

      <Show when={home().placements.length > 0}>
        <section aria-label="Past seasons">
          <h3>Past seasons</h3>
          <table class="duel-table">
            <thead>
              <tr>
                <th scope="col">Season</th>
                <th scope="col">Place</th>
                <th scope="col">Points</th>
              </tr>
            </thead>
            <tbody>
              <For each={home().placements}>
                {(p) => (
                  <tr>
                    <th scope="row">
                      {seasonName(p.season)} {p.season.slice(0, 4)}
                    </th>
                    <td>
                      #{p.rank} of {p.players}
                    </td>
                    <td>{p.points}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
      </Show>
    </>
  );
}

function Row(props: { standing: DuelStanding; me: string }) {
  return (
    <tr class={{ mine: props.standing.player.puuid === props.me }}>
      <td>{props.standing.rank ?? ""}</td>
      <th scope="row">{props.standing.player.name}</th>
      <td>{props.standing.points}</td>
      <td>{recordText(props.standing.record)}</td>
    </tr>
  );
}

function Standings(props: { me: string; season: string }) {
  const standings = createMemo((): Promise<DuelStandings | null> => fetchDuelSeason().catch(() => null));
  return (
    <section aria-label="Standings">
      <h3>{seasonName(props.season)} standings</h3>
      <Loading fallback={<Skeleton label="Loading…" rows={5} height={40} />}>
        <Show
          when={(standings()?.top.length ?? 0) > 0 && standings()}
          fallback={<Empty title="No duels yet">Challenge a player to start the ladder.</Empty>}
        >
          {(table) => (
            <table class="duel-table ladder">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Player</th>
                  <th scope="col">Points</th>
                  <th scope="col">Won–lost</th>
                </tr>
              </thead>
              <tbody>
                <For each={table().top}>{(s) => <Row standing={s} me={props.me} />}</For>
                <Show when={!table().top.some((s) => s.player.puuid === props.me) && table().me}>
                  {(mine) => <Row standing={mine()} me={props.me} />}
                </Show>
              </tbody>
            </table>
          )}
        </Show>
      </Loading>
    </section>
  );
}

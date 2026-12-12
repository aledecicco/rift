import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchStats } from "./api";
import { championById, championBySlug } from "./catalog";
import { percent } from "./format";
import { type Drafted, forecast, gamesOf, headline, phaseAt, phaseLabel } from "./lengths";
import type { Catalog, LivePlayer, RankFilter, StatsSnapshot } from "./types";

interface Props {
  allies: Drafted[];
  enemies: Drafted[];
  snapshot: StatsSnapshot;
  catalog: Catalog;
  /** Seconds into the running game; absent during the draft. */
  at?: number | null;
}

/**
 * The clock: how the game leans the longer it runs. At each game length, the win rate of each
 * team's champions in ranked games of that length this patch, averaged over the team; the minute
 * the lean passes to the other team; and the champion on each side whose win rate moves most with
 * the length. Shows nothing until both teams have three champions with games behind them.
 */
export function Forecast(props: Props) {
  const found = createMemo(() => forecast(props.allies, props.enemies, props.snapshot));
  const name = (id: number) => championById(props.catalog, id)?.name ?? "";
  const now = () => (props.at === null || props.at === undefined ? null : phaseAt(props.at));
  return (
    <Show when={found()}>
      {(f) => (
        <section class="draft-help forecast" aria-label="The clock">
          <h3>The clock</h3>
          <p class="forecast-head">{headline(f())}</p>
          <table class="forecast-table">
            <thead>
              <tr>
                <th scope="col">Games that end</th>
                <th scope="col">Your five win</th>
                <th scope="col">Their five win</th>
              </tr>
            </thead>
            <tbody>
              <For each={f().phases}>
                {(phase, i) => (
                  <tr aria-current={now() === i() ? "true" : undefined}>
                    <th scope="row">
                      {phaseLabel(phase)}
                      <Show when={now() === i()}>
                        <span class="forecast-now">Now</span>
                      </Show>
                    </th>
                    <td class={{ more: phase.lean === "yours" }}>{percent(phase.yours)}</td>
                    <td class={{ more: phase.lean === "theirs" }}>{percent(phase.theirs)}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
          <Show when={f().swings.length > 0}>
            <ul class="forecast-swings" aria-label="Who the clock matters to">
              <For each={f().swings}>
                {(swing) => (
                  <li>
                    <b>
                      {swing.side === "yours" ? "Your" : "Their"} {name(swing.champion)}
                    </b>{" "}
                    wins {percent(swing.best.rate)} of {gamesOf(f().phases[swing.best.phase] ?? { from: 0, to: 20 })},{" "}
                    {percent(swing.worst.rate)} of {gamesOf(f().phases[swing.worst.phase] ?? { from: 0, to: 20 })}.
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </section>
      )}
    </Show>
  );
}

/** The clock of the running game, from the players the game shows, with the length the game is in marked. */
export function GameClock(props: { players: LivePlayer[]; catalog: Catalog; rank: RankFilter; at: number | null }) {
  const stats = createMemo(() => fetchStats(props.rank));
  const team = (ally: boolean): Drafted[] =>
    props.players
      .filter((p) => p.ally === ally)
      .flatMap((p) => {
        const champion = championBySlug(props.catalog, p.champion);
        return champion ? [{ champion: champion.id, role: p.position }] : [];
      });
  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Forecast
          allies={team(true)}
          enemies={team(false)}
          snapshot={stats().snapshot}
          catalog={props.catalog}
          at={props.at}
        />
      </Loading>
    </Errored>
  );
}

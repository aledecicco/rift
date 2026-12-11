import { createMemo, For, Loading, Show } from "solid-js";
import { fetchLaneLevels } from "./api";
import type { Catalog, ChampionId, LaneLevel } from "./types";

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
/** A row leans to a side only when its number is a twentieth above the other. */
const LEAN = 1.05;

/**
 * Your lane, level by level: one of each ability and an attack from the player's champion and
 * from the likely lane opponent at each level, worked out from their abilities. Shows nothing
 * unless both can be worked out.
 */
export function LaneLevels(props: { mine: ChampionId; theirs: ChampionId; catalog: Catalog }) {
  const levels = createMemo(() => fetchLaneLevels(props.mine, props.theirs).catch((): LaneLevel[] | null => null));
  const name = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id)?.name ?? "";
  return (
    <Loading fallback={null}>
      <Show when={(levels()?.length ?? 0) > 0 && levels()}>
        {(rows) => (
          <section class="draft-help lane-levels" aria-label="Your lane, level by level">
            <h3>Your lane, level by level</h3>
            <p class="meta">One of each ability and an attack, before items and resists.</p>
            <table>
              <thead>
                <tr>
                  <th scope="col">Level</th>
                  <th scope="col">Your {name(props.mine)}</th>
                  <th scope="col">Their {name(props.theirs)}</th>
                </tr>
              </thead>
              <tbody>
                <For each={rows()}>
                  {(row) => (
                    <tr>
                      <th scope="row">{row.level}</th>
                      <td class={{ more: row.yours > row.theirs * LEAN }}>{whole(row.yours)}</td>
                      <td class={{ more: row.theirs > row.yours * LEAN }}>{whole(row.theirs)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </section>
        )}
      </Show>
    </Loading>
  );
}

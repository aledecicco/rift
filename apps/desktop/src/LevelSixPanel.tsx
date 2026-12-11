import { createMemo, For, Loading, Show } from "solid-js";
import { fetchLevelSix } from "./api";
import { spikes, spikeText } from "./levelsix";
import type { Catalog, ChampionId, LevelSix } from "./types";

/**
 * Level 6: the champions on each team whose damage grows the most the level their ultimate comes,
 * worked out from their abilities. Shows nothing until a drafted champion's ultimate can be
 * worked out.
 */
export function LevelSixPanel(props: { allies: ChampionId[]; enemies: ChampionId[]; catalog: Catalog }) {
  const key = () => [...props.allies, ...props.enemies].join(",");
  const found = createMemo(() => {
    const champions = key().split(",").filter(Boolean).map(Number);
    return champions.length === 0 ? [] : fetchLevelSix(champions).catch((): LevelSix[] => []);
  });
  const name = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id)?.name ?? "";
  return (
    <Loading fallback={null}>
      <Show when={spikes(found(), props.allies, props.enemies).length > 0}>
        <section class="draft-help level-six" aria-label="Level 6">
          <h3>Level 6</h3>
          <p class="meta">One of each ability and an attack, before items and resists.</p>
          <ul>
            <For each={spikes(found(), props.allies, props.enemies)}>
              {(spike) => (
                <li>
                  <b>
                    {spike.side === "yours" ? "Your" : "Their"} {name(spike.champion)}
                  </b>{" "}
                  deals {spikeText(spike)}.
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
    </Loading>
  );
}

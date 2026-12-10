import { createMemo, Errored, For, Loading } from "solid-js";
import { fetchBuild, itemIcon, runeIcon } from "./api";
import { maxOrder } from "./BuildPanel";
import { ROLE_LABEL } from "./tier";
import type { RankFilter, Role, Rune } from "./types";

/**
 * The build for the champion and position in the running game: core items in order, the skill max order
 * and the rune page. Read-only, since the game has started.
 */
export function GameBuild(props: { slug: string; position: Role; rank: RankFilter; version: string }) {
  const build = createMemo(() => fetchBuild(props.slug, props.position, props.rank));
  return (
    <section class="game-build" aria-label="Build">
      <Errored fallback={<p class="meta">No build for this champion in this role.</p>}>
        <Loading fallback={<p class="meta">Loading build…</p>}>
          <header class="build-head">
            <h3>Build</h3>
            <span class="meta">
              {ROLE_LABEL[props.position]} · {build().games.toLocaleString()} games
            </span>
          </header>
          <dl class="build-rows">
            <dt>Core</dt>
            <dd>
              <ol class="core-items" aria-label="Core items">
                <For each={build().core_items}>
                  {(item) => (
                    <li>
                      <img src={itemIcon(props.version, item.id)} alt="" width="40" height="40" />
                      {item.name}
                    </li>
                  )}
                </For>
              </ol>
            </dd>
            <dt>Max</dt>
            <dd class="max-order">{maxOrder(build().skill_order).join(" › ")}</dd>
            <dt>Runes</dt>
            <dd class="rune-row">
              <For each={build().primary.runes.slice(0, 1)}>
                {(keystone) => (
                  <>
                    <img src={runeIcon(keystone.icon)} alt="" width="32" height="32" />
                    <span class="keystone">{keystone.name}</span>
                  </>
                )}
              </For>
              <Runes runes={build().primary.runes.slice(1)} size={24} />
              <span class="split" />
              <Runes runes={build().secondary.runes} size={24} />
              <span class="split" />
              <Runes runes={build().shards} size={18} />
            </dd>
          </dl>
        </Loading>
      </Errored>
    </section>
  );
}

function Runes(props: { runes: Rune[]; size: number }) {
  return (
    <For each={props.runes}>
      {(rune) => (
        <img src={runeIcon(rune.icon)} alt={rune.name} title={rune.name} width={props.size} height={props.size} />
      )}
    </For>
  );
}

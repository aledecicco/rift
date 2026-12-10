import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchBuild, importItems, importRunes, importSpells, itemIcon, runeIcon, spellIcon } from "./api";
import { percent, ROLE_LABEL } from "./tier";
import type { Ability, BuildView, Item, RankFilter, Role, RuneStyleView } from "./types";

interface Props {
  slug: string;
  version: string;
  rank: RankFilter;
  /** Roles the champion is played in, most played first. Must not be empty. */
  roles: Role[];
  /** True during champion select, the only time the player imports. */
  canImport: boolean;
}

const ABILITIES: Ability[] = ["Q", "W", "E", "R"];

/** Basic abilities in the order the skill order takes them to rank 5. */
export function maxOrder(order: Ability[]): Ability[] {
  const maxedAt = (ability: Ability) => {
    let rank = 0;
    const level = order.findIndex((a) => a === ability && ++rank === 5);
    return level === -1 ? order.length : level;
  };
  return (["Q", "W", "E"] as const).toSorted((a, b) => maxedAt(a) - maxedAt(b));
}

export function BuildPanel(props: Props) {
  const [chosen, setChosen] = createSignal<Role | null>(null);
  const role = () => chosen() ?? (props.roles[0] as Role);
  const build = createMemo(() => fetchBuild(props.slug, role(), props.rank));
  const [status, setStatus] = createSignal<string | null>(null);

  // Riot allows writing to the client only on the player's request, so these run from clicks.
  const run = <T,>(action: (slug: string, role: Role, rank: RankFilter) => Promise<T>, done: (result: T) => string) => {
    setStatus("Importing…");
    action(props.slug, role(), props.rank).then(
      (result) => setStatus(done(result)),
      (err) => setStatus(String(err)),
    );
  };

  return (
    <section class="build">
      <div class="build-head">
        <h3>Build</h3>
        <Show when={props.roles.length > 1}>
          <div class="tabs">
            <For each={props.roles}>
              {(r) => (
                <button
                  type="button"
                  class={{ active: role() === r }}
                  onClick={() => {
                    setChosen(r);
                    setStatus(null);
                  }}
                >
                  {ROLE_LABEL[r]}
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
      <Show when={props.canImport}>
        <div class="imports">
          <button
            type="button"
            onClick={() =>
              run(importRunes, (replaced) =>
                replaced ? `Runes written over your page “${replaced}”.` : "Rune page imported into the client.",
              )
            }
          >
            Import runes
          </button>
          <button type="button" onClick={() => run(importSpells, () => "Summoner spells set.")}>
            Import spells
          </button>
          <button type="button" onClick={() => run(importItems, () => "Item set added to the shop.")}>
            Import items
          </button>
          <Show when={status()}>
            {(text) => (
              <span class="meta" role="status">
                {text()}
              </span>
            )}
          </Show>
        </div>
      </Show>
      <Errored fallback={(err) => <p class="error">Could not load the build. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading build…</p>}>
          <BuildBody build={build()} version={props.version} />
        </Loading>
      </Errored>
    </section>
  );
}

function BuildBody(props: { build: BuildView; version: string }) {
  return (
    <>
      <p class="meta">
        {percent(props.build.wins / props.build.games)} win rate · {props.build.games.toLocaleString()} games
      </p>

      <div class="build-grid">
        <div>
          <h4>Runes</h4>
          <div class="rune-columns">
            <RuneColumn style={props.build.primary} />
            <div>
              <RuneColumn style={props.build.secondary} />
              <ul class="runes shards" aria-label="Shards">
                <For each={props.build.shards}>
                  {(shard) => (
                    <li>
                      <img src={runeIcon(shard.icon)} alt="" width="20" height="20" />
                      {shard.name}
                    </li>
                  )}
                </For>
              </ul>
            </div>
          </div>
        </div>

        <div>
          <h4>Summoner spells</h4>
          <ul class="icons">
            <For each={props.build.summoner_spells}>
              {(spell) => (
                <li>
                  <img src={spellIcon(props.version, spell.image)} alt="" width="32" height="32" />
                  {spell.name}
                </li>
              )}
            </For>
          </ul>

          <h4>Starting items</h4>
          <ItemList items={props.build.starting_items} version={props.version} label="Starting items" />

          <h4>Core items</h4>
          <ItemList items={props.build.core_items} version={props.version} label="Core items" />
        </div>
      </div>

      <h4>Skill order</h4>
      <p class="max-order">{maxOrder(props.build.skill_order).join(" › ")}</p>
      <table class="skills">
        <tbody>
          <For each={ABILITIES}>
            {(ability) => (
              <tr>
                <th class="key" scope="row">
                  {ability}
                </th>
                <For each={props.build.skill_order}>
                  {(taken, level) => (
                    <td class={{ taken: taken === ability }}>{taken === ability ? level() + 1 : ""}</td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </>
  );
}

function RuneColumn(props: { style: RuneStyleView }) {
  return (
    <ul class="runes" aria-label={props.style.name}>
      <li class="style">
        <img src={runeIcon(props.style.icon)} alt="" width="24" height="24" />
        {props.style.name}
      </li>
      <For each={props.style.runes}>
        {(rune) => (
          <li title={rune.summary}>
            <img src={runeIcon(rune.icon)} alt="" width="28" height="28" />
            {rune.name}
          </li>
        )}
      </For>
    </ul>
  );
}

function ItemList(props: { items: Item[]; version: string; label: string }) {
  return (
    <ol class="icons items" aria-label={props.label}>
      <For each={props.items}>
        {(item) => (
          <li title={`${item.gold} gold`}>
            <img src={itemIcon(props.version, item.id)} alt="" width="32" height="32" />
            {item.name}
          </li>
        )}
      </For>
    </ol>
  );
}

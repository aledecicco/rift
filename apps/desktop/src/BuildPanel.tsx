import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchBuild, importItems, importRunes, importSpells, itemIcon, runeIcon, spellIcon } from "./api";
import { percent, ROLE_LABEL } from "./tier";
import type { Ability, BuildChoice, Item, RankFilter, Role, RuneStyleView } from "./types";

interface Props {
  slug: string;
  version: string;
  rank: RankFilter;
  /** Roles the champion is played in, most played first. Must not be empty. */
  roles: Role[];
  /** Hears the role picked from the tabs, for what follows the build's role. */
  onRole?: (role: Role) => void;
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
  const builds = () => [build(), ...build().alternatives];
  // A pick holds for the builds it was made among; other builds open on their main one. Imports act on the pick.
  const shownFor = () => `${props.slug}/${role()}/${props.rank}`;
  const [picked, setPicked] = createSignal({ for: "", choice: 0 });
  const choice = () => (picked().for === shownFor() ? picked().choice : 0);
  const [status, setStatus] = createSignal<string | null>(null);

  // Riot allows writing to the client only on the player's request, so these run from clicks.
  const run = <T,>(
    action: (slug: string, role: Role, rank: RankFilter, choice: number) => Promise<T>,
    done: (result: T) => string,
  ) => {
    setStatus("Importing…");
    action(props.slug, role(), props.rank, choice()).then(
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
                    props.onRole?.(r);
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
      <Errored fallback={(err) => <p class="error">Could not load the build. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading build…</p>}>
          <Choices
            builds={builds()}
            choice={choice()}
            version={props.version}
            onChoice={(i) => {
              setPicked({ for: shownFor(), choice: i });
              setStatus(null);
            }}
          />
          <div class="build-choice" id="build-choice" role="tabpanel" aria-labelledby={`build-${choice()}`}>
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
            <BuildBody build={builds()[choice()] as BuildChoice} version={props.version} />
          </div>
        </Loading>
      </Errored>
    </section>
  );
}

/** The main build first, then its alternatives: each a keystone, a core item path, a win rate and games. */
function Choices(props: { builds: BuildChoice[]; choice: number; version: string; onChoice: (i: number) => void }) {
  const tabs: HTMLButtonElement[] = [];
  const step = (by: number) => {
    const next = (props.choice + by + props.builds.length) % props.builds.length;
    props.onChoice(next);
    tabs[next]?.focus();
  };
  return (
    <div
      class="build-choices"
      role="tablist"
      aria-label="Builds"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          step(e.key === "ArrowRight" ? 1 : -1);
        }
      }}
    >
      <For each={props.builds}>
        {(build, i) => (
          <button
            ref={(el) => {
              tabs[i()] = el;
            }}
            type="button"
            role="tab"
            id={`build-${i()}`}
            aria-selected={props.choice === i() ? "true" : "false"}
            aria-controls="build-choice"
            tabindex={props.choice === i() ? 0 : -1}
            onClick={() => props.onChoice(i())}
          >
            <For each={build.primary.runes.slice(0, 1)}>
              {(keystone) => (
                <img class="keystone" src={runeIcon(keystone.icon)} alt={keystone.name} width="36" height="36" />
              )}
            </For>
            <span class="path">
              <For each={build.core_items}>
                {(item) => <img src={itemIcon(props.version, item.id)} alt={item.name} width="26" height="26" />}
              </For>
            </span>
            <span class="rate">{percent(build.wins / build.games)}</span>
            <span class="played">
              <Show when={i() === 0}>
                <span class="main">Main</span>
              </Show>
              {build.games.toLocaleString()} games
            </span>
          </button>
        )}
      </For>
    </div>
  );
}

function BuildBody(props: { build: BuildChoice; version: string }) {
  return (
    <>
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

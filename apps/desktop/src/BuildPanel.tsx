import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchBuild, importItems, importRunes, importSpells, runeIcon } from "./api";
import { percent, whole } from "./format";
import { ItemIcon, RuneIcon, SpellIcon, spellTip } from "./GameIcons";
import { Icon } from "./icons";
import { failed, Skeleton } from "./States";
import { Tabs } from "./Tabs";
import { toast, toastFailure } from "./Toast";
import { itemTip, runeTip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import type { Ability, BuildChoice, RankFilter, Role, RuneStyleView } from "./types";

interface Props {
  slug: string;
  version: string;
  rank: RankFilter;
  /** Roles the champion is played in, most played first. Must not be empty. */
  roles: Role[];
  /** Hears the role picked from the tabs, for what follows the build's role. */
  onRole?: (role: Role) => void;
  /** The role to show when the page around the build picks it; the build then has no role tabs of its own. */
  role?: Role;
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
  const role = () => props.role ?? chosen() ?? (props.roles[0] as Role);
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
    action(props.slug, role(), props.rank, choice())
      .then(
        (result) => toast(done(result)),
        (err) => toastFailure("Could not import.", err),
      )
      .finally(() => setStatus(null));
  };

  return (
    <section class="build">
      <div class="build-head">
        <h3>Build</h3>
        <Show when={props.roles.length > 1 && props.role === undefined}>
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
      <Errored fallback={failed("Could not load the build.")}>
        <Loading fallback={<Skeleton label="Loading build…" rows={6} height={64} />}>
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
                      replaced ? `Runes written over your page “${replaced}”.` : "Rune page imported.",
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
  return (
    <Tabs
      class="build-choices"
      label="Builds"
      tabs={props.builds.map((_, i) => i)}
      selected={props.choice}
      onSelect={props.onChoice}
      id={(i) => `build-${i}`}
      controls="build-choice"
    >
      {(i) => {
        const build = props.builds[i] as BuildChoice;
        return (
          <>
            <For each={build.primary.runes.slice(0, 1)}>
              {(keystone) => <RuneIcon rune={keystone} size={36} class="keystone" />}
            </For>
            <span class="path">
              <For each={build.core_items}>{(item) => <ItemIcon item={item} version={props.version} size={26} />}</For>
            </span>
            <span class="rate">{percent(build.wins / build.games)}</span>
            <span class="played">
              <Show when={i === 0}>
                <span class="main">Main</span>
              </Show>
              {whole(build.games)} games
            </span>
          </>
        );
      }}
    </Tabs>
  );
}

/**
 * The picked build as a rundown, one labelled row each, in two parts: what is set before the game
 * (the rune tree and the summoner spells), then what is bought and levelled in it (the starting items,
 * the core items in buying order and the skill order). Wide enough, the parts sit side by side.
 */
function BuildBody(props: { build: BuildChoice; version: string }) {
  return (
    <div class="build-body">
      <div class="build-parts">
        <dl>
          <div>
            <dt>Runes</dt>
            <dd class="rune-tree">
              <RuneTree style={props.build.primary} primary />
              <RuneTree style={props.build.secondary} />
              <div class="tree shards">
                <p class="tree-head">Shards</p>
                <ul aria-label="Shards">
                  <For each={props.build.shards}>
                    {(shard) => (
                      <li ref={runeTip(shard)}>
                        <RuneIcon rune={shard} size={20} decorative tip={false} />
                        {shard.name}
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            </dd>
          </div>
          <div>
            <dt>Spells</dt>
            <dd>
              <ul class="tiles" aria-label="Summoner spells">
                <For each={props.build.summoner_spells}>
                  {(spell) => (
                    <li ref={spellTip(() => spell)}>
                      <SpellIcon spell={spell} version={props.version} size={32} decorative tip={false} />
                      {spell.name}
                    </li>
                  )}
                </For>
              </ul>
            </dd>
          </div>
        </dl>
        <dl>
          <div>
            <dt>Start</dt>
            <dd>
              <ul class="tiles" aria-label="Starting items">
                <For each={props.build.starting_items}>
                  {(item) => (
                    <li ref={itemTip(item)}>
                      <ItemIcon item={item} version={props.version} size={32} decorative tip={false} />
                      {item.name}
                    </li>
                  )}
                </For>
              </ul>
            </dd>
          </div>
          <div>
            <dt>Core</dt>
            <dd>
              <ol class="core-path" aria-label="Core items">
                <For each={props.build.core_items}>
                  {(item, i) => (
                    <li ref={itemTip(item)}>
                      <Show when={i() > 0}>
                        <Icon name="right" size={14} />
                      </Show>
                      <ItemIcon item={item} version={props.version} size={40} decorative tip={false} />
                      {item.name}
                    </li>
                  )}
                </For>
              </ol>
            </dd>
          </div>
          <div>
            <dt>Skills</dt>
            <dd>
              <p class="max-line">
                <span class="label">Max</span>
                <span class="max-order">{maxOrder(props.build.skill_order).join(" › ")}</span>
              </p>
              <table class="skills">
                <tbody>
                  <For each={ABILITIES}>
                    {(ability) => (
                      <tr>
                        <th scope="row">{ability}</th>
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
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

/** One rune tree: its style, then its runes, the keystone first and largest in the primary tree. */
function RuneTree(props: { style: RuneStyleView; primary?: boolean }) {
  const keystone = (i: number) => props.primary && i === 0;
  return (
    <div class={["tree", props.primary ? "primary" : "secondary"]}>
      <p class="tree-head">
        <img src={runeIcon(props.style.icon)} alt="" width="20" height="20" />
        {props.style.name}
      </p>
      <ul aria-label={props.style.name}>
        <For each={props.style.runes}>
          {(rune, i) => (
            <li class={{ keystone: keystone(i()) }} ref={runeTip(rune)}>
              <RuneIcon rune={rune} size={keystone(i()) ? 48 : 28} decorative tip={false} />
              {rune.name}
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

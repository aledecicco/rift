import { For, Show } from "solid-js";
import { championArt, championIcon, itemIcon, runeIcon, spellIcon } from "./api";
import { championBySlug } from "./catalog";
import { itemTip, runeTip, TipCard, type TippedItem, tip } from "./Tooltip";
import type { Catalog, Rune, SummonerSpell } from "./types";

/** What every icon of the game shares. An icon names itself to a screen reader and says more in a tooltip. */
interface IconProps {
  size: number;
  /** It sits beside its own name: a screen reader skips it. */
  decorative?: boolean;
  /** `false` where the row around it already carries the same tooltip. */
  tip?: false;
  class?: string;
}

/** A square image that leaves an empty square, not a broken-image mark, when Riot has no such file. */
function Square(props: IconProps & { src: string; name: string; card: (el: HTMLElement) => void }) {
  return (
    <img
      ref={props.tip === false ? undefined : props.card}
      class={["game-icon", props.class]}
      src={props.src}
      alt={props.decorative ? "" : props.name}
      width={props.size}
      height={props.size}
      loading="lazy"
      onError={(e) => e.currentTarget.classList.add("missing")}
    />
  );
}

export function ItemIcon(props: IconProps & { item: TippedItem; version: string }) {
  return (
    <Square
      src={itemIcon(props.version, props.item.id)}
      name={props.item.name}
      size={props.size}
      decorative={props.decorative}
      class={props.class}
      tip={props.tip}
      card={itemTip(() => props.item)}
    />
  );
}

/** A player's six item slots and trinket at the end of a game, empty slots held open. */
export function ItemSlots(props: { items: TippedItem[]; trinket: TippedItem | null; version: string }) {
  return (
    <ul class="items" aria-label="Items">
      <For each={props.items}>
        {(item) => (
          <li>
            <ItemIcon item={item} version={props.version} size={22} />
          </li>
        )}
      </For>
      <For each={Array.from({ length: Math.max(0, 6 - props.items.length) }, (_, i) => i)}>
        {() => <li class="slot" aria-hidden="true" />}
      </For>
      <Show when={props.trinket} fallback={<li class="slot trinket" aria-hidden="true" />}>
        {(trinket) => (
          <li class="trinket">
            <ItemIcon item={trinket()} version={props.version} size={22} />
          </li>
        )}
      </Show>
    </ul>
  );
}

/** A champion's tooltip: the name, its classes, and its title. */
export const championTip = (catalog: () => Catalog, slug: () => string) =>
  tip(() => {
    const champion = championBySlug(catalog(), slug());
    return (
      champion && (
        <TipCard name={champion.name} meta={champion.tags.join(" · ")}>
          <p class="tip-text">{champion.title.charAt(0).toUpperCase() + champion.title.slice(1)}</p>
        </TipCard>
      )
    );
  });

/**
 * A champion's square portrait. With `skin` given (a number, or null for the default) it is the
 * tile of that skin's art; without, Riot's icon of the champion.
 */
export function ChampionIcon(props: IconProps & { catalog: Catalog; slug: string; skin?: number | null }) {
  return (
    <Square
      src={
        props.skin === undefined
          ? championIcon(props.catalog.version, props.slug)
          : championArt("tiles", props.slug, props.skin)
      }
      name={championBySlug(props.catalog, props.slug)?.name ?? props.slug}
      size={props.size}
      decorative={props.decorative}
      class={props.class}
      tip={props.tip}
      card={championTip(
        () => props.catalog,
        () => props.slug,
      )}
    />
  );
}

export function RuneIcon(props: IconProps & { rune: Rune }) {
  return (
    <Square
      src={runeIcon(props.rune.icon)}
      name={props.rune.name}
      size={props.size}
      decorative={props.decorative}
      class={props.class}
      tip={props.tip}
      card={runeTip(props.rune)}
    />
  );
}

/** A summoner spell's tooltip: its name, its cooldown, and what it does. */
export const spellTip = (spell: () => SummonerSpell) =>
  tip(() => (
    <TipCard name={spell().name} meta={spell().cooldown ? `${spell().cooldown}s cooldown` : undefined}>
      <Show when={spell().summary}>
        <p class="tip-text">{spell().summary}</p>
      </Show>
    </TipCard>
  ));

export function SpellIcon(props: IconProps & { spell: SummonerSpell; version: string }) {
  return (
    <Square
      src={spellIcon(props.version, props.spell.image)}
      name={props.spell.name}
      size={props.size}
      decorative={props.decorative}
      class={props.class}
      tip={props.tip}
      card={spellTip(() => props.spell)}
    />
  );
}

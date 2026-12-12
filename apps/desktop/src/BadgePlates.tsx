import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { fetchTimelines } from "./api";
import { type Rarity, type Tally, type Tier, tally, toEarn } from "./badges";
import { noteTip } from "./Tooltip";
import type { Badge, OwnGame } from "./types";

/** A game's badges, shortened to `max` and a count of the rest. */
export function BadgeChips(props: { badges: Badge[]; max: number }) {
  const rest = () => props.badges.length - props.max;
  return (
    <Show when={props.badges.length > 0}>
      <span class="badge-chips">
        <For each={props.badges.slice(0, props.max)}>
          {(b) => (
            <span class="badge-chip" ref={noteTip(() => ({ name: b.title, text: b.description }))}>
              {b.title}
            </span>
          )}
        </For>
        <Show when={rest() > 0}>
          <span class="dim">+{rest()}</span>
        </Show>
      </span>
    </Show>
  );
}

/**
 * One badge as a plate: a lower third stood on end, its title on the light block and what it took
 * on the dark one. With a tally it also carries how often the player earned it and their runs, and
 * with a rarity how rare it is in ranked games.
 */
export function BadgePlate(props: { badge: Badge; tally?: Tally; rarity?: Rarity }) {
  const runs = () => {
    const t = props.tally;
    return t && (t.streak > 1 || t.best > 1) ? t : null;
  };
  return (
    <li class="plate">
      <span class="plate-title">
        <b>{props.badge.title}</b>
        <Show when={props.tally}>{(t) => <span class="plate-count">×{t().games}</span>}</Show>
      </span>
      <span class="plate-body">
        <Show when={props.rarity}>
          {(r) => (
            <span class="rarity">
              <b class={`rarity-tier ${r().tier}`}>{r().tier}</b>
              <span>{r().text}</span>
            </span>
          )}
        </Show>
        <span>{props.badge.description}</span>
        <Show when={runs()}>
          {(t) => (
            <span class="plate-runs">
              <Show when={t().streak > 1}>
                <span class="run">{t().streak} in a row</span>
              </Show>
              <Show when={t().best > t().streak}>
                <span>Best run {t().best}</span>
              </Show>
            </span>
          )}
        </Show>
      </span>
    </li>
  );
}

/**
 * Every badge the player earned, as a shelf of plates: how often, their runs of games in a row, and
 * how rare. Below them, the badges still to earn.
 */
export function YourBadges(props: { games: OwnGame[]; rarity: Map<string, Rarity> }) {
  const found = () => tally(props.games);
  return (
    <Show when={found().length > 0}>
      <section class="your-badges" aria-label="Your badges">
        <h3>Your badges</h3>
        <ul class="shelf">
          <For each={found()}>
            {(t) => <BadgePlate badge={t.badge} tally={t} rarity={props.rarity.get(t.badge.id)} />}
          </For>
        </ul>
        <BadgesToEarn tiers={toEarn(props.rarity, found())} />
      </section>
    </Show>
  );
}

/** The badges the player has yet to earn, unlit, a row per tier: goals, the most often earned first. */
function BadgesToEarn(props: { tiers: [Tier, Rarity[]][] }) {
  return (
    <Show when={props.tiers.length > 0}>
      <h4>Still to earn</h4>
      <ul class="to-earn" aria-label="Badges still to earn">
        <For each={props.tiers}>
          {([tier, badges]) => (
            <li class="to-earn-tier">
              <b class={`rarity-tier ${tier}`}>{tier}</b>
              <ul class="to-earn-badges">
                <For each={badges}>
                  {(r) => (
                    <li class="to-earn-badge" ref={noteTip(() => ({ name: r.badge.title, text: r.badge.description }))}>
                      {r.badge.title} <span class="to-earn-share">{r.text}</span>
                    </li>
                  )}
                </For>
              </ul>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** Badges the player earned in each of their last two games or more, longest run first: runs to keep going. */
export function BadgeRuns() {
  const timelines = createMemo(() => fetchTimelines());
  const runs = () =>
    tally(timelines().games)
      .filter((t) => t.streak > 1)
      .toSorted((a, b) => b.streak - a.streak)
      .slice(0, 3);
  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Show when={runs().length > 0}>
          <section class="thirds badge-runs" aria-label="Badge runs">
            <span class="label">Badge runs</span>
            <For each={runs()}>
              {(t) => (
                <span class="third" ref={noteTip(() => ({ name: t.badge.title, text: t.badge.description }))}>
                  <b>{t.badge.title}</b>
                  <span>{t.streak} in a row</span>
                </span>
              )}
            </For>
          </section>
        </Show>
      </Loading>
    </Errored>
  );
}

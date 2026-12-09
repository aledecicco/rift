import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchGames, fetchMyChampions, fetchPatchNotes, itemIcon } from "./api";
import { EFFECT_GAMES, type Effect, patchEffect, type Side, told } from "./patcheffect";
import { percent } from "./tier";
import type { Catalog, ChampionNotes, Change } from "./types";

interface Props {
  catalog: Catalog;
  onBack: () => void;
  onOpen: (slug: string) => void;
}

const rate = (s: Side) => percent(s.wins / s.games);
const cs = (s: Side) => (s.csAtTen === null ? "–" : s.csAtTen.toFixed(0));

/** The player's own games on a changed champion, on the old patch against the new one. */
function EffectLine(props: { effect: Effect; from: string; to: string }) {
  const e = () => props.effect;
  return (
    <li>
      <strong>{e().champion.name}</strong>: win rate {rate(e().before)} → {rate(e().after)}, CS at 10 {cs(e().before)} →{" "}
      {cs(e().after)}{" "}
      <span class="dim">
        ({e().before.games} games on {props.from}, {e().after.games} on {props.to}
        {told(e()) ? "" : `; too few to tell yet, ${EFFECT_GAMES} a side`})
      </span>
    </li>
  );
}

const VERDICT_LABEL = { buff: "Buff", nerf: "Nerf", changed: "Changed" } as const;

function Changes(props: { changes: Change[]; isNew: boolean }) {
  return (
    <ul class="changes">
      <Show when={props.isNew}>
        <li class="change">New this patch</li>
      </Show>
      <For each={props.changes}>
        {(change) => (
          <li class={["change", change.verdict]}>
            <span class="verdict">{VERDICT_LABEL[change.verdict]}</span> {change.what}
            <Show when={change.before !== null}>
              {": "}
              <span class="dim">{change.before}</span> → <strong>{change.after}</strong>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}

/** Rift diffs Data Dragon between patches, so this lists exact numbers, and the champions you play come first. */
export function PatchNotesPage(props: Props) {
  const notes = createMemo(() => fetchPatchNotes());
  const mine = createMemo(() => fetchMyChampions().catch(() => []));
  const games = createMemo(() => fetchGames().catch(() => []));
  const effects = () => patchEffect(games(), notes().from, notes().to, notes().champions);
  const split = () => {
    const pool = new Set(mine());
    const yours: ChampionNotes[] = [];
    const others: ChampionNotes[] = [];
    for (const champion of notes().champions) (pool.has(champion.id) ? yours : others).push(champion);
    return { yours, others, played: pool.size };
  };

  const ChampionList = (list: { champions: ChampionNotes[] }) => (
    <For each={list.champions}>
      {(champion) => (
        <section class="note">
          <img
            class="note-icon"
            src={championIcon(props.catalog.version, champion.slug)}
            alt=""
            width="40"
            height="40"
          />
          <div>
            <button type="button" class="link" onClick={() => props.onOpen(champion.slug)}>
              {champion.name}
            </button>
            <Changes changes={champion.changes} isNew={champion.new} />
          </div>
        </section>
      )}
    </For>
  );

  return (
    <article class="patch-notes">
      <button type="button" class="back" onClick={() => props.onBack()}>
        ← All champions
      </button>
      <Errored fallback={(err) => <p class="error">Could not compare patches. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Comparing patches…</p>}>
          <h2>
            What changed in {notes().to} <span class="dim">since {notes().from}</span>
          </h2>
          <p class="meta">
            Exact numbers from Riot's game data. Changes to damage and scaling appear as text changes; read the full
            patch notes for those.
          </p>

          <Show when={effects().length > 0}>
            <section class="patch-effect" aria-label="What it did to you">
              <h3>What it did to you</h3>
              <ul>
                <For each={effects()}>{(e) => <EffectLine effect={e} from={notes().from} to={notes().to} />}</For>
              </ul>
            </section>
          </Show>

          <section aria-label="Your champions">
            <h3>Your champions</h3>
            <Show
              when={split().played > 0}
              fallback={<p class="meta">Open the League client to see the champions you play here first.</p>}
            >
              <Show
                when={split().yours.length > 0}
                fallback={<p class="meta">None of your recent champions changed.</p>}
              >
                <ChampionList champions={split().yours} />
              </Show>
            </Show>
          </section>

          <section aria-label="Other champions">
            <h3>{split().played > 0 ? "Other champions" : "Champions"}</h3>
            <Show when={split().others.length > 0} fallback={<p class="meta">No other champion changed.</p>}>
              <ChampionList champions={split().others} />
            </Show>
          </section>

          <section aria-label="Items">
            <h3>Items</h3>
            <Show when={notes().items.length > 0} fallback={<p class="meta">No item changed.</p>}>
              <For each={notes().items}>
                {(item) => (
                  <section class="note">
                    <img
                      class="note-icon"
                      src={itemIcon(props.catalog.version, item.id)}
                      alt=""
                      width="40"
                      height="40"
                    />
                    <div>
                      <strong>{item.name}</strong>
                      <Changes changes={item.changes} isNew={item.new} />
                    </div>
                  </section>
                )}
              </For>
            </Show>
          </section>
        </Loading>
      </Errored>
    </article>
  );
}

import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchGames, fetchMyChampions, fetchPatchNotes, itemIcon } from "./api";
import { Icon } from "./icons";
import { PatchCalls } from "./PatchCalls";
import { type Effect, patchEffect, type Side, told } from "./patcheffect";
import { itemTip } from "./Tooltip";
import { percent } from "./tier";
import type { Catalog, ChampionId, ChampionNotes, Change, PatchNotes } from "./types";

interface Props {
  catalog: Catalog;
  onOpen: (slug: string) => void;
}

const rate = (s: Side) => percent(s.wins / s.games);
const cs = (s: Side) => (s.csAtTen === null ? "–" : s.csAtTen.toFixed(0));

/** The player's own games on a changed champion, on the old patch against the new one. */
function EffectLine(props: { effect: Effect; from: string; to: string }) {
  const e = () => props.effect;
  return (
    <li>
      <strong>{e().champion.name}</strong>
      <span>
        Win rate {rate(e().before)} → {rate(e().after)}
      </span>
      <span>
        CS at 10:00 {cs(e().before)} → {cs(e().after)}
      </span>
      <span class="dim">
        {e().before.games} games on {props.from} · {e().after.games} on {props.to}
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

/** One patch's changes: the champions the player plays first, then the others, then items. */
function Notes(props: { notes: PatchNotes; mine: ChampionId[]; catalog: Catalog; onOpen: (slug: string) => void }) {
  const split = () => {
    const pool = new Set(props.mine);
    const yours: ChampionNotes[] = [];
    const others: ChampionNotes[] = [];
    for (const champion of props.notes.champions) (pool.has(champion.id) ? yours : others).push(champion);
    return { yours, others, played: pool.size };
  };

  const ChampionList = (list: { champions: ChampionNotes[] }) => (
    <For each={list.champions}>
      {(champion) => (
        <section class="note">
          <button type="button" class="note-head" onClick={() => props.onOpen(champion.slug)}>
            <img src={championIcon(props.catalog.version, champion.slug)} alt="" width="40" height="40" />
            {champion.name}
          </button>
          <Changes changes={champion.changes} isNew={champion.new} />
        </section>
      )}
    </For>
  );

  return (
    <>
      <section aria-label="Your champions">
        <h3>Your champions</h3>
        <Show
          when={split().played > 0}
          fallback={<p class="meta">Open the League client to see your champions here.</p>}
        >
          <Show when={split().yours.length > 0} fallback={<p class="meta">None of your recent champions changed.</p>}>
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
        <Show when={props.notes.items.length > 0} fallback={<p class="meta">No item changed.</p>}>
          <For each={props.notes.items}>
            {(item) => (
              <section class="note">
                <span class="note-head item" ref={itemTip(item)}>
                  <img src={itemIcon(props.catalog.version, item.id)} alt="" width="40" height="40" />
                  {item.name}
                </span>
                <Changes changes={item.changes} isNew={item.new} />
              </section>
            )}
          </For>
        </Show>
      </section>
    </>
  );
}

/** An earlier patch, its changes read when the player opens it. */
function EarlierPatch(props: { patch: string; mine: ChampionId[]; catalog: Catalog; onOpen: (slug: string) => void }) {
  const [open, setOpen] = createSignal(false);
  return (
    <li class={{ "earlier-patch": true, open: open() }}>
      <button
        type="button"
        class="earlier-head"
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen(!open())}
      >
        Patch {props.patch}
        <Icon name={open() ? "up" : "down"} />
      </button>
      <Show when={open()}>
        <OlderNotes {...props} />
      </Show>
    </li>
  );
}

function OlderNotes(props: { patch: string; mine: ChampionId[]; catalog: Catalog; onOpen: (slug: string) => void }) {
  const notes = createMemo(() => fetchPatchNotes(props.patch));
  return (
    <section class="earlier-body" aria-label={`Patch ${props.patch}`}>
      <Errored fallback={(err) => <p class="error">Could not compare patches: {String(err())}</p>}>
        <Loading fallback={<p class="meta">Comparing patches…</p>}>
          <Notes notes={notes()} mine={props.mine} catalog={props.catalog} onOpen={props.onOpen} />
        </Loading>
      </Errored>
    </section>
  );
}

/** Crit diffs Data Dragon between patches, so this lists exact numbers, and the champions you play come first. */
export function PatchNotesPage(props: Props) {
  const notes = createMemo(() => fetchPatchNotes());
  const mine = createMemo(() => fetchMyChampions().catch((): ChampionId[] => []));
  const games = createMemo(() => fetchGames().catch(() => []));
  const effects = () => patchEffect(games(), notes().from, notes().to, notes().champions).filter(told);

  return (
    <article class="patch-notes">
      <Errored fallback={(err) => <p class="error">Could not compare patches: {String(err())}</p>}>
        <Loading fallback={<p class="meta">Comparing patches…</p>}>
          <h2>
            What changed in {notes().to} <span class="dim">since {notes().from}</span>
          </h2>

          <Show when={effects().length > 0}>
            <section class="patch-effect" aria-label="What it did to you">
              <h3>What it did to you</h3>
              <ul>
                <For each={effects()}>{(e) => <EffectLine effect={e} from={notes().from} to={notes().to} />}</For>
              </ul>
            </section>
          </Show>

          <PatchCalls catalog={props.catalog} onOpen={props.onOpen} />

          <Notes notes={notes()} mine={mine()} catalog={props.catalog} onOpen={props.onOpen} />

          <Show when={notes().earlier.length > 0}>
            <section class="earlier" aria-label="Earlier patches">
              <h3>Earlier patches</h3>
              <ol>
                <For each={notes().earlier}>
                  {(patch) => (
                    <EarlierPatch patch={patch} mine={mine()} catalog={props.catalog} onOpen={props.onOpen} />
                  )}
                </For>
              </ol>
            </section>
          </Show>
        </Loading>
      </Errored>
    </article>
  );
}

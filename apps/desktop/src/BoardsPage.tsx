import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { fetchBadgeBoards, fetchBoards } from "./api";
import { boardValue } from "./boards";
import { ROLE_LABEL } from "./tier";
import type { BadgeBoard, Board, Catalog, ChampionId, Role } from "./types";

const ROLES: Role[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
type Tab = Role | "BADGES";
const TABS: Tab[] = [...ROLES, "BADGES"];
const TAB_LABEL = (tab: Tab) => (tab === "BADGES" ? "Badges" : ROLE_LABEL[tab]);

/** Global boards per role, of numbers Riot records for every ranked game. */
export function BoardsPage(props: { catalog: Catalog; onBack: () => void }) {
  const [tab, setTab] = createSignal<Tab>("JUNGLE");
  const [champion, setChampion] = createSignal<ChampionId | null>(null);
  const shown = createMemo(async () => {
    const t = tab();
    return t === "BADGES"
      ? { roles: [], badges: await fetchBadgeBoards(champion()) }
      : { roles: await fetchBoards(t, champion()), badges: [] };
  });
  const byName = () => [...props.catalog.champions].sort((a, b) => a.name.localeCompare(b.name));
  const name = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id)?.name ?? `#${id}`;

  return (
    <article class="boards">
      <button type="button" class="back" onClick={() => props.onBack()}>
        ← All champions
      </button>
      <h2>Boards</h2>
      <p class="meta">
        Each player's best ranked game, with numbers read from Riot's record of it, and who earned each badge most
        often. Put a game on from Your games. Names show for players signed in with Riot.
      </p>
      <div class="role-tabs" role="tablist" aria-label="Board">
        <For each={TABS}>
          {(t) => (
            <button type="button" role="tab" aria-selected={tab() === t ? "true" : "false"} onClick={() => setTab(t)}>
              {TAB_LABEL(t)}
            </button>
          )}
        </For>
      </div>
      <label class="board-champion">
        Champion{" "}
        <select
          value={champion() ?? ""}
          onChange={(e) => setChampion(e.currentTarget.value ? Number(e.currentTarget.value) : null)}
        >
          <option value="">All champions</option>
          <For each={byName()}>{(c) => <option value={c.id}>{c.name}</option>}</For>
        </select>
      </label>
      <Errored fallback={(err) => <p class="error">Could not load the boards. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading the boards…</p>}>
          <Show
            when={shown().roles.length + shown().badges.length > 0}
            fallback={<p class="meta">The boards need the Rift server, which this build does not reach.</p>}
          >
            <div class="board-grid">
              <For each={shown().roles}>{(b) => <BoardCard board={b} name={name} />}</For>
              <For each={shown().badges}>{(b) => <BadgeCard board={b} />}</For>
            </div>
          </Show>
        </Loading>
      </Errored>
    </article>
  );
}

function BoardCard(props: { board: Board; name: (id: ChampionId) => string }) {
  const value = (v: number) => boardValue(props.board.unit, v);
  return (
    <section class="board-card" aria-label={props.board.title}>
      <h3>{props.board.title}</h3>
      <Show when={props.board.players > 0} fallback={<p class="meta">Nobody yet.</p>}>
        <ol class="board-rows">
          <For each={props.board.top}>
            {(r) => (
              <li>
                <span class="dim">#{r.rank}</span>{" "}
                <Show when={r.name}>
                  {(n) => (
                    <>
                      {n().game_name}
                      <span class="dim">#{n().tag_line}</span> ·{" "}
                    </>
                  )}
                </Show>
                {props.name(r.champion)} <strong>{value(r.value)}</strong>
              </li>
            )}
          </For>
        </ol>
        <p class="meta">
          {props.board.players.toLocaleString("en-US")} {props.board.players === 1 ? "player" : "players"}
          <Show when={props.board.yours}>
            {(y) => (
              <>
                {" "}
                · You: <strong>#{y().rank}</strong>, {value(y().value)} on {props.name(y().champion)}
              </>
            )}
          </Show>
        </p>
      </Show>
    </section>
  );
}

function BadgeCard(props: { board: BadgeBoard }) {
  const games = (n: number) => (n === 1 ? "1 game" : `${n} games`);
  return (
    <section class="board-card" aria-label={props.board.badge.title}>
      <h3>{props.board.badge.title}</h3>
      <p class="meta">{props.board.badge.description}</p>
      <Show when={props.board.players > 0} fallback={<p class="meta">Nobody yet.</p>}>
        <ol class="board-rows">
          <For each={props.board.top}>
            {(r) => (
              <li>
                <span class="dim">#{r.rank}</span>{" "}
                <Show when={r.name} fallback="A player">
                  {(n) => (
                    <>
                      {n().game_name}
                      <span class="dim">#{n().tag_line}</span>
                    </>
                  )}
                </Show>{" "}
                <strong>{games(r.games)}</strong>
              </li>
            )}
          </For>
        </ol>
        <p class="meta">
          {props.board.players.toLocaleString("en-US")} {props.board.players === 1 ? "player" : "players"}
          <Show when={props.board.yours}>
            {(y) => (
              <>
                {" "}
                · You: <strong>#{y().rank}</strong>, {games(y().games)}
              </>
            )}
          </Show>
        </p>
      </Show>
    </section>
  );
}

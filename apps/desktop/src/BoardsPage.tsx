import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchBadgeBoards, fetchBoards, fetchMyChampions } from "./api";
import { boardValue } from "./boards";
import { Icon, LANE_ICON } from "./icons";
import { ROLE_LABEL } from "./tier";
import type { BadgeBoard, Board, Catalog, ChampionId, Role } from "./types";

const ROLES: Role[] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
type Tab = Role | "BADGES";
const TABS: Tab[] = [...ROLES, "BADGES"];
const TAB_LABEL = (tab: Tab) => (tab === "BADGES" ? "Badges" : ROLE_LABEL[tab]);

/** The player's own champions offered without a search, most played first. */
const QUICK_PICKS = 6;
/** Champions a search shows at most, in one row. */
const FOUND = 10;

/** Global boards per role, of numbers Riot records for every ranked game. */
export function BoardsPage(props: {
  catalog: Catalog;
  /** Whether the Rift stats server answers: the boards live on it. */
  online?: boolean;
}) {
  const [tab, setTab] = createSignal<Tab>("JUNGLE");
  return (
    <article class="boards">
      <h2>Boards</h2>
      <Show when={props.online} fallback={<Tabs tab={tab()} onTab={setTab} disabled />}>
        <p class="meta">Each player's best ranked game, from Riot's record of it. Put yours on from Your games.</p>
        <Tabs tab={tab()} onTab={setTab} />
        <Boards catalog={props.catalog} tab={tab()} />
      </Show>
    </article>
  );
}

function Tabs(props: { tab: Tab; onTab: (tab: Tab) => void; disabled?: boolean }) {
  return (
    <div class="segmented role-tabs" role="tablist" aria-label="Board">
      <For each={TABS}>
        {(t) => (
          <button
            type="button"
            role="tab"
            disabled={props.disabled}
            aria-selected={!props.disabled && props.tab === t ? "true" : "false"}
            onClick={() => props.onTab(t)}
          >
            {t === "BADGES" ? null : <Icon name={LANE_ICON[t]} />}
            {TAB_LABEL(t)}
          </button>
        )}
      </For>
    </div>
  );
}

function Boards(props: { catalog: Catalog; tab: Tab }) {
  const [champion, setChampion] = createSignal<ChampionId | null>(null);
  const shown = createMemo(async () => {
    const t = props.tab;
    return t === "BADGES"
      ? { roles: [], badges: await fetchBadgeBoards(champion()) }
      : { roles: await fetchBoards(t, champion()), badges: [] };
  });
  const name = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id)?.name ?? `#${id}`;
  return (
    <>
      <ChampionPicker catalog={props.catalog} value={champion()} onChange={setChampion} />
      <Errored fallback={(err) => <p class="error">Could not load the boards. {String(err())}</p>}>
        <Loading fallback={<p class="meta">Loading the boards…</p>}>
          <Show when={shown().roles.length + shown().badges.length > 0} fallback={<p class="meta">No boards yet.</p>}>
            <div class="board-grid">
              <For each={shown().roles}>{(b) => <BoardCard board={b} name={name} />}</For>
              <For each={shown().badges}>{(b) => <BadgeCard board={b} />}</For>
            </div>
          </Show>
        </Loading>
      </Errored>
    </>
  );
}

/**
 * Which champion's boards to show, picked without opening a list: all of them, the player's own
 * champions as portraits, or any other found by typing its name.
 */
function ChampionPicker(props: {
  catalog: Catalog;
  value: ChampionId | null;
  onChange: (champion: ChampionId | null) => void;
}) {
  const [mine, setMine] = createSignal<ChampionId[]>([]);
  fetchMyChampions().then(
    (ids) => setMine(ids.slice(0, QUICK_PICKS)),
    () => setMine([]),
  );
  const [query, setQuery] = createSignal("");
  const byId = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id);
  const shown = () => {
    const q = query().trim().toLowerCase();
    if (q) {
      return [...props.catalog.champions]
        .filter((c) => c.name.toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, FOUND);
    }
    const ids = [...mine()];
    if (props.value !== null && !ids.includes(props.value)) ids.push(props.value);
    return ids.flatMap((id) => byId(id) ?? []);
  };
  const pick = (id: ChampionId | null) => {
    props.onChange(id);
    setQuery("");
  };
  return (
    <fieldset class="picker board-champion" aria-label="Champion">
      <button type="button" aria-pressed={props.value === null ? "true" : "false"} onClick={() => pick(null)}>
        All champions
      </button>
      <input
        type="search"
        aria-label="Find a champion"
        placeholder="Find a champion"
        value={query()}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />
      <For each={shown()}>
        {(c) => (
          <button type="button" aria-pressed={props.value === c.id ? "true" : "false"} onClick={() => pick(c.id)}>
            <img src={championIcon(props.catalog.version, c.slug)} alt="" width="28" height="28" />
            {c.name}
          </button>
        )}
      </For>
    </fieldset>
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

import { createMemo, Errored, For, Loading, Show } from "solid-js";
import { championIcon, fetchMe, fetchPatchNotes } from "./api";
import { GoalCard } from "./GoalCard";
import { Icon, type IconName } from "./icons";
import { clock } from "./PacePanel";
import { PlayButton } from "./PlayButton";
import { rankLabel, winRate } from "./profile";
import { percent, ROLE_LABEL, type TierRow } from "./tier";
import type { Catalog, GameRecord, Me, Role, Verdict } from "./types";

const DDRAGON = "https://ddragon.leagueoflegends.com/cdn";
const splash = (slug: string) => `${DDRAGON}/img/champion/splash/${slug}_0.jpg`;
const portrait = (slug: string) => `${DDRAGON}/img/champion/loading/${slug}_0.jpg`;

/** Champions shown on the home row. */
const POOL_SIZE = 5;
/** Games shown in the recent strip. */
const RECENT = 10;

export type Destination = "games" | "insights" | "boards" | "patch-notes" | "champions";

interface Props {
  catalog: Catalog;
  games: GameRecord[];
  rows: TierRow[];
  /** Whether real numbers come in; the boards need them. */
  online: boolean;
  onOpen: (slug: string) => void;
  /** Opens the games page on one game, by its `ended_at`. */
  onOpenGame: (endedAt: number) => void;
  /** Opens a player's profile by Riot ID. */
  onOpenPlayer: (riotId: string) => void;
  onGo: (to: Destination) => void;
  now?: () => number;
}

interface PoolEntry {
  slug: string;
  games: number;
  wins: number;
}

/** The player's champions by games played, most first. */
export function pool(games: GameRecord[]): PoolEntry[] {
  const by = new Map<string, PoolEntry>();
  for (const g of games) {
    const e = by.get(g.champion) ?? { slug: g.champion, games: 0, wins: 0 };
    e.games += 1;
    if (g.won) e.wins += 1;
    by.set(g.champion, e);
  }
  return [...by.values()].sort((a, b) => b.games - a.games);
}

/** The role the player plays most, from their games. */
export function mainRole(games: GameRecord[]): Role | null {
  const count = new Map<Role, number>();
  for (const g of games) if (g.role) count.set(g.role, (count.get(g.role) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const ago = (ms: number) => {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
};

/** The player's Riot ID and rank, as lower thirds on the stage; the name opens their profile. */
function Rank(props: { me: Me | null; onOpenPlayer: (riotId: string) => void }) {
  return (
    <Show when={props.me} fallback={<p class="meta">Open the League client to see your rank.</p>}>
      {(me) => (
        <div class="thirds">
          <button
            type="button"
            class="third me"
            onClick={() => props.onOpenPlayer(`${me().riot_id.game_name}#${me().riot_id.tag_line}`)}
          >
            <b>
              {me().riot_id.game_name}#{me().riot_id.tag_line}
            </b>
            <span>
              <Show when={me().solo} fallback={<>Unranked · level {me().level}</>}>
                {(solo) => <>{rankLabel(solo())}</>}
              </Show>
              <Icon name="right" size={16} />
            </span>
          </button>
          <Show when={me().solo}>
            {(solo) => (
              <span class="third record">
                <b>Season</b>
                <span>
                  {solo().wins}W {solo().losses}L · {percent(winRate(solo().wins, solo().losses))}
                </span>
              </span>
            )}
          </Show>
        </div>
      )}
    </Show>
  );
}

/** The player's most played champion, one click from its page. */
function TopChampion(props: { entry: PoolEntry; catalog: Catalog; onOpen: (slug: string) => void }) {
  const name = () => props.catalog.champions.find((c) => c.slug === props.entry.slug)?.name ?? props.entry.slug;
  return (
    <button type="button" class="rundown-row" onClick={() => props.onOpen(props.entry.slug)}>
      <span class="label">Main</span>
      <img src={championIcon(props.catalog.version, props.entry.slug)} alt="" width="36" height="36" />
      <span class="body">
        <strong>{name()}</strong>
        <span class="dim">
          {props.entry.games} games · {percent(props.entry.wins / props.entry.games)}
        </span>
      </span>
      <Icon name="right" />
    </button>
  );
}

function LastGame(props: { game: GameRecord; catalog: Catalog; now: number; onOpenGame: (endedAt: number) => void }) {
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
  const cs = () => (props.game.cs.at(-1) ?? 0) / Math.max(1, props.game.seconds / 60);
  return (
    <button type="button" class="rundown-row last-game" onClick={() => props.onOpenGame(props.game.ended_at)}>
      <span class="label">Last game</span>
      <img src={championIcon(props.catalog.version, props.game.champion)} alt="" width="36" height="36" />
      <span class="body">
        <strong>
          {name(props.game.champion)}
          <Show when={props.game.won !== null}>
            <span class={["result", props.game.won ? "win" : "loss"]}>{props.game.won ? "W" : "L"}</span>
          </Show>
        </strong>
        <span class="dim">
          {props.game.deaths.length} deaths · {cs().toFixed(1)} CS/min · {ago(props.now - props.game.ended_at)}
        </span>
      </span>
      <Icon name="right" />
    </button>
  );
}

const VERDICT_ICON: Record<Verdict, IconName | null> = { buff: "up", nerf: "down", changed: null };

/** This patch's changes to the champions the player plays, buffs and nerfs at a glance. */
function PatchForYou(props: { catalog: Catalog; mine: string[]; onGo: (to: Destination) => void }) {
  const notes = createMemo(() => fetchPatchNotes());
  const changed = () =>
    notes()
      .champions.filter((c) => props.mine.includes(c.slug))
      .map((c) => {
        const buffs = c.changes.filter((x) => x.verdict === "buff").length;
        const nerfs = c.changes.filter((x) => x.verdict === "nerf").length;
        const verdict: Verdict = buffs > nerfs ? "buff" : nerfs > buffs ? "nerf" : "changed";
        return { slug: c.slug, name: c.name, verdict };
      });
  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <button type="button" class="rundown-row patch-for-you" onClick={() => props.onGo("patch-notes")}>
          <span class="label">Patch {notes().to}</span>
          <span class="body">
            <Show when={changed().length > 0} fallback={<span class="dim">Your champions are unchanged.</span>}>
              <span class="changed">
                <For each={changed()}>
                  {(c) => (
                    <span class={["chip", c.verdict]} title={`${c.name}: ${c.verdict}`}>
                      <img src={championIcon(props.catalog.version, c.slug)} alt={c.name} width="32" height="32" />
                      <Show when={VERDICT_ICON[c.verdict]}>{(i) => <Icon name={i()} size={18} />}</Show>
                    </span>
                  )}
                </For>
              </span>
            </Show>
          </span>
          <Icon name="right" />
        </button>
      </Loading>
    </Errored>
  );
}

/** The idle home: the next game first, then the player's own champions, games and the patch. */
export function Home(props: Props) {
  const now = () => (props.now ?? Date.now)();
  const me = createMemo(() => fetchMe().catch((): Me | null => null));
  const mine = () => pool(props.games).slice(0, POOL_SIZE);
  const role = () => mainRole(props.games);
  const art = () => mine()[0]?.slug ?? "Ahri";
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
  const peek = () =>
    props.rows
      .filter((r) => r.tier !== null && (role() === null || r.role === role()))
      .sort((a, b) => b.winLow - a.winLow)
      .slice(0, 5);
  const verdictOf = (row: TierRow) => (row.tier === "S" || row.tier === "A" ? "good" : "");

  return (
    <article class="home">
      <div class="home-top">
        <section class="stage" aria-label="Next game">
          <img class="stage-art" src={splash(art())} alt="" />
          <div class="stage-body">
            <h1 class="stage-title">Queue up</h1>
            <Loading fallback={null}>
              <Rank me={me()} onOpenPlayer={props.onOpenPlayer} />
            </Loading>
            <PlayButton now={props.now} />
          </div>
        </section>
        <aside class="rundown" aria-label="Rundown">
          <GoalCard />
          <Show when={props.games[0]}>
            {(g) => <LastGame game={g()} catalog={props.catalog} now={now()} onOpenGame={props.onOpenGame} />}
          </Show>
          <PatchForYou catalog={props.catalog} mine={mine().map((m) => m.slug)} onGo={props.onGo} />
          <Show when={mine()[0]}>
            {(top) => <TopChampion entry={top()} catalog={props.catalog} onOpen={props.onOpen} />}
          </Show>
        </aside>
      </div>

      <Show when={mine().length > 0}>
        <section class="pool" aria-label="Your champions">
          <h2>Your champions</h2>
          <ul>
            <For each={mine()}>
              {(c) => (
                <li>
                  <button type="button" class="pool-card" onClick={() => props.onOpen(c.slug)}>
                    <img src={portrait(c.slug)} alt="" />
                    <span class="pool-name">{name(c.slug)}</span>
                    <span class="pool-stats">
                      <span>{c.games} games</span>
                      <span class={c.wins / c.games >= 0.5 ? "good" : "bad"}>{percent(c.wins / c.games)}</span>
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>

      <div class="home-columns">
        <section class="recent" aria-label="Recent games">
          <header>
            <h2>Recent games</h2>
            <button type="button" class="link" onClick={() => props.onGo("games")}>
              All games
            </button>
          </header>
          <Show
            when={props.games.length > 0}
            fallback={<p class="empty">Play a game with Rift open to see it here.</p>}
          >
            <ol>
              <For each={props.games.slice(0, RECENT)}>
                {(g) => (
                  <li class={g.won === null ? "" : g.won ? "win" : "loss"}>
                    <button type="button" class="recent-row" onClick={() => props.onOpenGame(g.ended_at)}>
                      <img src={championIcon(props.catalog.version, g.champion)} alt="" width="28" height="28" />
                      <span class="result">{g.won === null ? "–" : g.won ? "W" : "L"}</span>
                      <span class="name">{name(g.champion)}</span>
                      <span class="dim">{g.role ? ROLE_LABEL[g.role] : ""}</span>
                      <span class="num dim">{clock(g.seconds)}</span>
                      <span class="num dim">{ago(now() - g.ended_at)}</span>
                    </button>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </section>

        <section class="peek" aria-label="Top champions">
          <header>
            <h2>Best {role() ? ROLE_LABEL[role() as Role] : ""} picks</h2>
            <button type="button" class="link" onClick={() => props.onGo("champions")}>
              Tier list
            </button>
          </header>
          <ol>
            <For each={peek()}>
              {(r) => (
                <li>
                  <button type="button" class="peek-row" onClick={() => props.onOpen(r.champion.slug)}>
                    <span class={["tier", `tier-${r.tier}`]}>{r.tier}</span>
                    <img src={championIcon(props.catalog.version, r.champion.slug)} alt="" width="28" height="28" />
                    <span class="name">{r.champion.name}</span>
                    <span class={["num", verdictOf(r)]}>{percent(r.winRate)}</span>
                  </button>
                </li>
              )}
            </For>
          </ol>
        </section>
      </div>

      <nav class="features" aria-label="More">
        <button type="button" onClick={() => props.onGo("insights")}>
          <Icon name="chart" size={20} />
          <strong>Insights</strong>
          <span class="dim">What your wins have in common</span>
        </button>
        <button type="button" disabled={!props.online} onClick={() => props.onGo("boards")}>
          <Icon name="trophy" size={20} />
          <strong>Boards</strong>
          <span class="dim">{props.online ? "Your best games against everyone's" : "Not open yet"}</span>
        </button>
        <button type="button" onClick={() => props.onGo("games")}>
          <Icon name="film" size={20} />
          <strong>Highlights</strong>
          <span class="dim">Clips from your replays</span>
        </button>
        <button type="button" onClick={() => props.onGo("games")}>
          <Icon name="calendar" size={20} />
          <strong>Your year</strong>
          <span class="dim">The season in your games</span>
        </button>
      </nav>
    </article>
  );
}

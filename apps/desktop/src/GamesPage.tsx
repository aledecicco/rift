import { createEffect, createMemo, createSignal, Errored, For, Loading, onCleanup, Show } from "solid-js";
import {
  championIcon,
  fetchBadgeRarity,
  fetchGames,
  fetchTimelines,
  makeClips,
  onClips,
  onGames,
  setNote,
  submitGame,
  watchMoment,
} from "./api";
import { badgesByGame, type Rarity, rarities, type Tally, type Tier, tally, toEarn } from "./badges";
import { SUBMITTED_TEXT } from "./boards";
import { fullClear, preciseClock } from "./clear";
import { OneThing } from "./OneThing";
import { clock } from "./PacePanel";
import { causes, PATTERN_TEXT, pattern } from "./review";
import { patterns } from "./tilt";
import type { Badge, Catalog, ClipProgress, Death, GameRecord, OwnGame, ReplayOpened, StatsSnapshot } from "./types";
import { VerdictTile } from "./VerdictTile";
import { YourChampions } from "./YourChampions";
import { YourYear } from "./YourYear";

interface Props {
  catalog: Catalog;
  snapshot: StatsSnapshot;
  /** Whether the Rift stats server answers: without it nothing goes on the boards. */
  online?: boolean;
  /** The game to show first, by when it ended; the latest without one. */
  selected?: number;
}

const deathsText = (n: number) => (n === 1 ? "1 death" : `${n} deaths`);

export const OPENED_TEXT: Record<ReplayOpened, string> = {
  watching: "Opening the replay. It jumps to the moment once it has loaded.",
  downloading: "The client is downloading the replay. Try again when it is done.",
  unavailable: "This replay is no longer available.",
};

/** The player's own games, recorded on this computer, each with its deaths explained. */
export function GamesPage(props: Props) {
  const [version, setVersion] = createSignal(0);
  const stop = onGames(() => setVersion((v) => v + 1));
  onCleanup(() => void stop.then((unlisten) => unlisten()));
  const games = createMemo(() => {
    version();
    return fetchGames();
  });
  const [chosen, setChosen] = createSignal<number | null>(null);
  const game = () => games().find((g) => g.ended_at === (chosen() ?? props.selected)) ?? games()[0];
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;
  // Badges come with the games' timelines from the Rift server; the page shows without them.
  const [owned, setOwned] = createSignal<OwnGame[]>([]);
  createEffect(version, () => {
    fetchTimelines()
      .then((t) => setOwned(t.games))
      .catch(() => setOwned([]));
  });
  const badges = createMemo(() => badgesByGame(owned()));
  const badgesOf = (g: GameRecord) => badges().get(g.ended_at) ?? [];
  // How rare each badge is comes from the Rift stats server too; without it plates show no rarity.
  const [rarity, setRarity] = createSignal(new Map<string, Rarity>());
  fetchBadgeRarity()
    .then((found) => setRarity(rarities(found)))
    .catch(() => undefined);

  return (
    <article class="games-page">
      <h2>Your games</h2>
      <Loading fallback={<p class="meta">Reading your games…</p>}>
        <Show
          when={game()}
          fallback={<p class="meta">Play a game with Rift open and it shows up here, with each death explained.</p>}
        >
          {(shown) => (
            <div class="games">
              <ol class="game-list" aria-label="Recent games">
                <For each={games()}>
                  {(g) => (
                    <li class={g.won === null ? "" : g.won ? "win" : "loss"}>
                      <button
                        type="button"
                        class={{ chosen: g.ended_at === shown().ended_at }}
                        aria-pressed={g.ended_at === shown().ended_at ? "true" : "false"}
                        onClick={() => void setChosen(g.ended_at)}
                      >
                        <span class="result">{g.won === null ? "–" : g.won ? "W" : "L"}</span>
                        <img src={championIcon(props.catalog.version, g.champion)} alt="" width="28" height="28" />
                        <span class="name">{name(g.champion)}</span>
                        <span class="dim num">
                          {clock(g.seconds)} · {deathsText(g.deaths.length)}
                        </span>
                        <Show when={badgesOf(g).length > 0}>
                          <span class="game-badge-row">
                            <BadgeChips badges={badgesOf(g)} max={2} />
                          </span>
                        </Show>
                      </button>
                    </li>
                  )}
                </For>
              </ol>
              <div>
                <GameReview
                  game={shown()}
                  name={name}
                  badges={badgesOf(shown())}
                  rarity={rarity()}
                  online={props.online}
                  onChange={() => setVersion((v) => v + 1)}
                />
                <Patterns games={games()} />
                <YourBadges games={owned()} rarity={rarity()} />
                <YourChampions
                  games={games()}
                  catalog={props.catalog}
                  snapshot={props.snapshot}
                  online={props.online}
                />
                <YourYear games={games()} name={name} />
              </div>
            </div>
          )}
        </Show>
      </Loading>
    </article>
  );
}

/** A game's badges, shortened to `max` and a count of the rest. */
function BadgeChips(props: { badges: Badge[]; max: number }) {
  const rest = () => props.badges.length - props.max;
  return (
    <Show when={props.badges.length > 0}>
      <span class="badge-chips">
        <For each={props.badges.slice(0, props.max)}>
          {(b) => (
            <span class="badge-chip" title={b.description}>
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
function BadgePlate(props: { badge: Badge; tally?: Tally; rarity?: Rarity }) {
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
function YourBadges(props: { games: OwnGame[]; rarity: Map<string, Rarity> }) {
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
                    <li class="to-earn-badge" title={r.badge.description}>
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
                <span class="third" title={t.badge.description}>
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

function Result(props: { won: boolean | null }) {
  return (
    <Show when={props.won !== null}>
      <span class={props.won ? "win" : "loss"}>{props.won ? "Win" : "Loss"}</span>
    </Show>
  );
}

export function GameReview(props: {
  game: GameRecord;
  name: (slug: string) => string;
  onChange: () => void;
  /** Badges earned in the game, shown first as the game's highlights. */
  badges?: Badge[];
  /** How rare each badge is, by id. */
  rarity?: Map<string, Rarity>;
  /** Whether the Rift stats server answers: the boards and usual numbers need it. */
  online?: boolean;
}) {
  const [opened, setOpened] = createSignal<{ at: number; text: string } | null>(null);
  const watch = async (death: Death) => {
    const gameId = props.game.game_id;
    if (gameId === null) return;
    try {
      setOpened({ at: death.at, text: OPENED_TEXT[await watchMoment(gameId, death.at)] });
    } catch (e) {
      setOpened({ at: death.at, text: `Could not open the replay. ${String(e)}` });
    }
  };
  const repeated = () => pattern(props.game.deaths);

  return (
    <section class="game-review" aria-label="Game review">
      <h3>
        {props.name(props.game.champion)}
        <Show when={props.game.opponent}>{(o) => <span class="dim"> vs {props.name(o())}</span>}</Show>{" "}
        <Result won={props.game.won} /> <span class="dim">· {clock(props.game.seconds)}</span>
      </h3>
      <Show when={(props.badges ?? []).length > 0}>
        <ul class="shelf game-badges" aria-label="Badges in this game">
          <For each={props.badges}>{(b) => <BadgePlate badge={b} rarity={props.rarity?.get(b.id)} />}</For>
        </ul>
      </Show>
      <Show when={props.game.clear.length > 0}>
        <div class="clear-splits">
          <ol aria-label="Clear">
            <For each={props.game.clear}>
              {(t, i) => (
                <li>
                  <b>{i() + 1}</b>
                  <span>{preciseClock(t)}</span>
                </li>
              )}
            </For>
          </ol>
          <Show when={fullClear(props.game.clear)}>
            {(t) => (
              <span class="third">
                <b>Full clear</b>
                <span>{preciseClock(t())}</span>
              </span>
            )}
          </Show>
        </div>
      </Show>
      <Show when={props.game.game_id !== null && props.game.player}>
        <GameBoards endedAt={props.game.ended_at} online={props.online} />
      </Show>
      <OneThing game={props.game} name={props.name(props.game.champion)} online={props.online} />
      <Show when={props.game.game_id}>{(id) => <Clips gameId={id()} />}</Show>
      <Show when={props.game.opponent}>
        {(opponent) => <NoteBox game={props.game} opponent={props.name(opponent())} onSaved={props.onChange} />}
      </Show>
      <Show when={props.game.deaths.length > 0} fallback={<p>No deaths. A clean game.</p>}>
        <Show when={repeated()}>{(p) => <p class="pattern">{PATTERN_TEXT[p().cause](p().count)}</p>}</Show>
        <ol class="deaths" aria-label="Deaths">
          <For each={props.game.deaths}>
            {(death) => (
              <li>
                <span class="time">{clock(death.at)}</span>
                <span>{death.killer ? `Killed by ${props.name(death.killer)}` : "Executed"}</span>
                <ul class="causes">
                  <For each={causes(death, props.name)}>{(c) => <li class={c.cause}>{c.text}</li>}</For>
                </ul>
                <Show when={props.game.game_id !== null}>
                  <button type="button" class="link" onClick={() => void watch(death)}>
                    Watch from {clock(Math.max(0, death.at - 15))}
                  </button>
                </Show>
                <Show when={opened()?.at === death.at}>
                  <p class="meta" role="status">
                    {opened()?.text}
                  </p>
                </Show>
              </li>
            )}
          </For>
        </ol>
        <Show when={props.game.game_id !== null}>
          <p class="meta">
            Jumping to the moment needs the game's replay API, which is off by default: add{" "}
            <code>EnableReplayApi=1</code> under <code>[General]</code> in <code>Config/game.cfg</code> in your League
            folder.
          </p>
        </Show>
      </Show>
    </section>
  );
}

/** Puts the game on the boards of its role, with numbers the server reads from Riot's record. */
function GameBoards(props: { endedAt: number; online?: boolean }) {
  const [text, setText] = createSignal("");
  const submit = async () => {
    try {
      setText(SUBMITTED_TEXT(await submitGame(props.endedAt)));
    } catch (e) {
      setText(`Could not send the game. ${String(e)}`);
    }
  };
  return (
    <p class="game-boards">
      <button type="button" disabled={!props.online} onClick={() => void submit()}>
        Put this game on the boards
      </button>
      <Show when={text()}>
        <span class="meta" role="status">
          {" "}
          {text()}
        </span>
      </Show>
    </p>
  );
}

/** Films the game's best moments from its replay, slowed and closed in on, into video files. */
function Clips(props: { gameId: number }) {
  const [status, setStatus] = createSignal("");
  const [progress, setProgress] = createSignal<ClipProgress | null>(null);
  const stop = onClips((p) => {
    if (p.game_id === props.gameId) setProgress(p);
  });
  onCleanup(() => void stop.then((unlisten) => unlisten()));
  const make = async () => {
    setProgress(null);
    try {
      const opened = await makeClips(props.gameId);
      setStatus(
        opened === "watching"
          ? "Opening the replay. Filming starts once it has loaded; keep the game window open."
          : OPENED_TEXT[opened],
      );
    } catch (e) {
      setStatus(`Could not make clips. ${String(e)}`);
    }
  };
  const text = () => {
    const p = progress();
    if (!p) return status();
    const made = `${p.made.length} of ${p.total} clips made`;
    if (p.error) return `${made}. Stopped: ${p.error}`;
    return p.done ? `${made}, in your Videos folder under Rift.` : `${made}…`;
  };
  return (
    <div class="clips">
      <button type="button" onClick={() => void make()}>
        Make highlight clips
      </button>
      <Show when={text()}>
        <span class="meta" role="status">
          {" "}
          {text()}
        </span>
      </Show>
      <Show when={progress()?.made.length}>
        <ul class="dim">
          <For each={progress()?.made}>{(path) => <li>{path}</li>}</For>
        </ul>
      </Show>
    </div>
  );
}

/** One line for the next time the player meets this opponent, shown again in champion select. */
function NoteBox(props: { game: GameRecord; opponent: string; onSaved: () => void }) {
  const [status, setStatus] = createSignal("");
  const save = async (e: SubmitEvent) => {
    e.preventDefault();
    const note = new FormData(e.currentTarget as HTMLFormElement).get("note");
    try {
      await setNote(props.game.ended_at, String(note ?? ""));
      setStatus("Saved. It comes back in champion select.");
      props.onSaved();
    } catch (err) {
      setStatus(`Could not save the note. ${String(err)}`);
    }
  };
  return (
    <form class="note-box" onSubmit={(e) => void save(e)}>
      <label>
        A line for next time against {props.opponent}
        <textarea name="note" rows="2" maxlength="280" value={props.game.note ?? ""} />
      </label>
      <button type="submit">Save note</button>
      <span class="meta" role="status">
        {status()}
      </span>
    </form>
  );
}

/** How the player does in the situations tilt guard watches and at each time of day, as verdicts. */
function Patterns(props: { games: GameRecord[] }) {
  const found = () => patterns(props.games);
  return (
    <Show when={found().length > 0}>
      <section class="patterns" aria-label="Your patterns">
        <h3>Your patterns</h3>
        <ul class="verdicts">
          <For each={found()}>
            {(p) => (
              <VerdictTile
                label={p.label}
                rate={p.rate}
                other={p.other}
                against={p.against}
                verdict={p.verdict}
                meaning={p.meaning}
              />
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

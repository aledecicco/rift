import { createMemo, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { championIcon, fetchGames, makeClips, onClips, onGames, setNote, submitClear, watchMoment } from "./api";
import { fullClear, preciseClock } from "./clear";
import { OneThing } from "./OneThing";
import { clock } from "./PacePanel";
import { causes, PATTERN_TEXT, pattern } from "./review";
import { percent, winInterval } from "./tier";
import { byDayPart, DAY_PART_TEXT, line, MIN_GAMES, records, SITUATION_TEXT } from "./tilt";
import type { Catalog, ClipProgress, Death, GameRecord, ReplayOpened, StatsSnapshot, Submitted } from "./types";
import { YourChampions } from "./YourChampions";
import { YourYear } from "./YourYear";

interface Props {
  catalog: Catalog;
  snapshot: StatsSnapshot;
  onBack: () => void;
}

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
  const game = () => games().find((g) => g.ended_at === chosen()) ?? games()[0];
  const name = (slug: string) => props.catalog.champions.find((c) => c.slug === slug)?.name ?? slug;

  return (
    <article class="games-page">
      <button type="button" class="back" onClick={() => props.onBack()}>
        ← Champions
      </button>
      <h2>Your games</h2>
      <p class="meta">Recorded on this computer while you play, from what your scoreboard shows. Nothing leaves it.</p>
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
                    <li>
                      <button
                        type="button"
                        class={{ chosen: g.ended_at === shown().ended_at }}
                        aria-pressed={g.ended_at === shown().ended_at ? "true" : "false"}
                        onClick={() => void setChosen(g.ended_at)}
                      >
                        <img src={championIcon(props.catalog.version, g.champion)} alt="" width="28" height="28" />
                        <span>{name(g.champion)}</span>
                        <Result won={g.won} />
                        <span class="dim">
                          {clock(g.seconds)} · {g.deaths.length} deaths
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ol>
              <div>
                <GameReview game={shown()} name={name} onChange={() => setVersion((v) => v + 1)} />
                <Patterns games={games()} />
                <YourChampions games={games()} catalog={props.catalog} snapshot={props.snapshot} />
                <YourYear games={games()} name={name} />
              </div>
            </div>
          )}
        </Show>
      </Loading>
    </article>
  );
}

function Result(props: { won: boolean | null }) {
  return (
    <Show when={props.won !== null}>
      <span class={props.won ? "win" : "loss"}>{props.won ? "Win" : "Loss"}</span>
    </Show>
  );
}

function GameReview(props: { game: GameRecord; name: (slug: string) => string; onChange: () => void }) {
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
      <Show when={props.game.clear.length > 0}>
        <p class="clear-splits">
          <span class="dim">Clear</span> {props.game.clear.map((t, i) => `${i + 1}: ${preciseClock(t)}`).join(" · ")}
          <Show when={fullClear(props.game.clear)}>{(t) => <strong> · full clear {preciseClock(t())}</strong>}</Show>
        </p>
        <Show when={fullClear(props.game.clear) && props.game.game_id !== null && props.game.player}>
          <GlobalBoard endedAt={props.game.ended_at} champion={props.name(props.game.champion)} />
        </Show>
      </Show>
      <OneThing game={props.game} name={props.name(props.game.champion)} />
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

/** Puts a full clear on the global board, once the player asks, and says where it stands. */
function GlobalBoard(props: { endedAt: number; champion: string }) {
  const [text, setText] = createSignal("");
  const submit = async () => {
    try {
      setText(SUBMITTED_TEXT(await submitClear(props.endedAt), props.champion));
    } catch (e) {
      setText(`Could not send the clear. ${String(e)}`);
    }
  };
  return (
    <p class="global-board">
      <button type="button" class="link" onClick={() => void submit()}>
        Put it on the global board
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

export const SUBMITTED_TEXT = (s: Submitted, champion: string) => {
  switch (s.kind) {
    case "ranked": {
      const { yours, players, fastest } = s.board;
      return [
        yours && `Your best, ${preciseClock(yours.time)}, is #${yours.rank} of ${players} on ${champion}.`,
        fastest[0] !== undefined && `The fastest is ${preciseClock(fastest[0])}.`,
        "Checked against Riot's record of the game; the board shows times, not names.",
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "not_yet":
      return "Riot has not published this game yet. Try again in a few minutes.";
    case "rejected":
      return `Not taken: ${s.reason}.`;
    case "no_server":
      return "Global records need the Rift server, which this build does not reach.";
  }
};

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
      <button type="button" class="link" onClick={() => void make()}>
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

/** How the player does in the situations tilt guard watches, once there are enough games. */
function Patterns(props: { games: GameRecord[] }) {
  return (
    <section class="patterns" aria-label="Your patterns">
      <h3>Your patterns</h3>
      <ul>
        <For each={records(props.games)}>
          {(t) => (
            <li>
              {t.games >= MIN_GAMES && t.otherGames >= MIN_GAMES
                ? line(t)
                : `${SITUATION_TEXT[t.situation]}: ${t.games} of ${MIN_GAMES} games needed so far.`}
            </li>
          )}
        </For>
      </ul>
      <h4>When you play best</h4>
      <ul>
        <For each={byDayPart(props.games)}>
          {(p) => (
            <li>
              {DAY_PART_TEXT[p.part]}:{" "}
              {p.games >= MIN_GAMES
                ? `${percent(p.wins / p.games)} over ${p.games} games (likely ${winInterval(p.wins, p.games)
                    .map(percent)
                    .join("–")})`
                : `${p.games} of ${MIN_GAMES} games needed so far`}
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

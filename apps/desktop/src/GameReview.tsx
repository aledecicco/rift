import { createSignal, For, onCleanup, Show } from "solid-js";
import { makeClips, onClips, setNote, submitGame, watchMoment } from "./api";
import { BadgePlate } from "./BadgePlates";
import type { Rarity } from "./badges";
import { SUBMITTED_TEXT } from "./boards";
import { fullClear, preciseClock } from "./clear";
import { OneThing } from "./OneThing";
import { clock } from "./PacePanel";
import { causes, PATTERN_TEXT, pattern } from "./review";
import type { Badge, ClipProgress, Death, GameRecord, ReplayOpened } from "./types";

export const OPENED_TEXT: Record<ReplayOpened, string> = {
  watching: "Opening the replay. It jumps to the moment once it has loaded.",
  downloading: "The client is downloading the replay. Try again when it is done.",
  unavailable: "This replay is no longer available.",
};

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
      <Show when={props.game.first_clear.length > 0}>
        <div class="clear-splits">
          <ol aria-label="Clear">
            <For each={props.game.first_clear}>
              {(t, i) => (
                <li>
                  <b>{i() + 1}</b>
                  <span>{preciseClock(t)}</span>
                </li>
              )}
            </For>
          </ol>
          <Show when={fullClear(props.game.first_clear)}>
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

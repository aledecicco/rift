import { createSignal, For, Show } from "solid-js";
import { fetchClipKills, makeClips, readClip, saveStory, setNote, submitGame } from "./api";
import { BadgePlate } from "./BadgePlates";
import type { Rarity } from "./badges";
import { SUBMITTED_TEXT } from "./boards";
import { fullClear, preciseClock } from "./clear";
import { underConstruction } from "./construction";
import { GameStory } from "./GameStory";
import { GoalVerdict } from "./GoalCard";
import { OneThing } from "./OneThing";
import { clock } from "./PacePanel";
import { LEAD, stepText, UNAVAILABLE, watchFrom } from "./replay";
import { causes, PATTERN_TEXT, pattern } from "./review";
import type { Badge, Death, GameRecord } from "./types";
import { ConstructionNote } from "./UnderConstruction";
import { cutStory, streakName } from "./upright";

function Result(props: { won: boolean | null }) {
  return (
    <Show when={props.won !== null}>
      <span class={props.won ? "win" : "loss"}>{props.won ? "Win" : "Loss"}</span>
    </Show>
  );
}

/**
 * What the player earned in one of their games: how the focus goal went and the badges, side by
 * side as plates. Nothing when it earned neither, as when the game holds no badge data.
 */
export function GameHighlights(props: {
  game: GameRecord;
  badges: Badge[];
  /** How rare each badge is, by id. */
  rarity?: Map<string, Rarity>;
  /** Goals met in a row up to this game, when it is the latest. */
  streak?: number;
}) {
  return (
    <Show when={props.game.goal || props.badges.length > 0}>
      <ul class="shelf game-highlights" aria-label="Goal and badges">
        <Show when={props.game.goal}>{(goal) => <GoalVerdict result={goal()} streak={props.streak} />}</Show>
        <For each={props.badges}>{(b) => <BadgePlate badge={b} rarity={props.rarity?.get(b.id)} />}</For>
      </ul>
    </Show>
  );
}

/** One of the player's games looked back on: the clear, the boards, the one thing, clips, a note and each death. */
export function GameReview(props: {
  game: GameRecord;
  name: (slug: string) => string;
  onChange: () => void;
  /** Whether the Rift stats server answers: the boards and usual numbers need it. */
  online?: boolean;
}) {
  const [opened, setOpened] = createSignal<{ at: number; text: string } | null>(null);
  const [watching, setWatching] = createSignal(false);
  const watch = async (death: Death) => {
    const gameId = props.game.game_id;
    if (gameId === null) return;
    setWatching(true);
    await watchFrom(gameId, death.at, (text) => setOpened({ at: death.at, text }));
    setWatching(false);
  };
  const repeated = () => pattern(props.game.deaths);

  return (
    <section class="game-review" aria-label="Game review">
      <h3>
        {props.name(props.game.champion)}
        <Show when={props.game.opponent}>{(o) => <span class="dim"> vs {props.name(o())}</span>}</Show>{" "}
        <Result won={props.game.won} /> <span class="dim">· {clock(props.game.seconds)}</span>
      </h3>
      <Show when={props.game.first_clear.length > 0}>
        <div class="clear-splits">
          <ol aria-label="First clear">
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
      <Show when={!underConstruction("boards") && props.game.game_id !== null && props.game.player}>
        <GameBoards endedAt={props.game.ended_at} online={props.online} />
      </Show>
      <GameStory game={props.game} name={props.name} online={props.online} />
      <OneThing game={props.game} name={props.name(props.game.champion)} online={props.online} />
      <Show when={props.game.game_id}>
        {(id) =>
          underConstruction("clips") ? (
            <ConstructionNote feature="clips" />
          ) : (
            <Clips gameId={id()} champion={props.name(props.game.champion)} />
          )
        }
      </Show>
      <Show when={props.game.opponent}>
        {(opponent) => <NoteBox game={props.game} opponent={props.name(opponent())} onSaved={props.onChange} />}
      </Show>
      <Show when={props.game.deaths.length > 0} fallback={<p>No deaths.</p>}>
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
                  <button type="button" class="link" disabled={watching()} onClick={() => void watch(death)}>
                    Watch from {clock(Math.max(0, death.at - LEAD))}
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
      setText(`Could not send the game: ${String(e)}`);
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
function Clips(props: { gameId: number; champion: string }) {
  const [text, setText] = createSignal("");
  const [made, setMade] = createSignal<string[]>([]);
  const [making, setMaking] = createSignal(false);
  const make = async () => {
    setMaking(true);
    setMade([]);
    setText("Opening…");
    let filming = { made: [] as string[], total: 0 };
    const clipsMade = () => `${filming.made.length} of ${filming.total} clips made`;
    try {
      const opened = await makeClips(props.gameId, (step) => {
        if (step.step === "filming") {
          filming = step;
          setMade(step.made);
        }
        setText(stepText(step));
      });
      setText(opened === "watching" ? `${clipsMade()}, in your Videos folder under Rift.` : UNAVAILABLE);
    } catch (e) {
      setText(filming.total > 0 ? `${clipsMade()}. Stopped: ${String(e)}` : `Could not make clips: ${String(e)}`);
    }
    setMaking(false);
  };
  return (
    <div class="clips">
      <button type="button" disabled={making()} onClick={() => void make()}>
        Make highlight clips
      </button>
      <Show when={text()}>
        <span class="meta" role="status">
          {" "}
          {text()}
        </span>
      </Show>
      <Show when={made().length > 0}>
        <ul class="dim">
          <For each={made()}>
            {(path, i) => (
              <li>
                {path} <StoryButton clip={path} gameId={props.gameId} index={i()} champion={props.champion} />
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

/**
 * Recuts one clip upright for a phone, captioned with the champion and the play, and saves it
 * beside the clip: the file Instagram stories and reels take.
 */
function StoryButton(props: { clip: string; gameId: number; index: number; champion: string }) {
  const [text, setText] = createSignal("");
  const [cutting, setCutting] = createSignal(false);
  const cut = async () => {
    setCutting(true);
    setText("Cutting…");
    try {
      const kills = await fetchClipKills(props.gameId).catch((): number[] => []);
      const caption = { title: props.champion, line: streakName(kills[props.index] ?? 0) };
      const story = await cutStory(await readClip(props.clip), caption, (share) =>
        setText(`Cutting… ${Math.round(share * 100)}%`),
      );
      const saved = await saveStory(props.clip, story.extension, story.video);
      setText(`Saved for your phone: ${saved}`);
    } catch (e) {
      setText(`Could not cut it: ${e instanceof Error ? e.message : String(e)}`);
    }
    setCutting(false);
  };
  return (
    <>
      <button type="button" disabled={cutting()} onClick={() => void cut()}>
        Cut for stories
      </button>
      <Show when={text()}>
        <span class="meta" role="status">
          {" "}
          {text()}
        </span>
      </Show>
    </>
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
      setStatus(`Saved. It shows in champion select against ${props.opponent}.`);
      props.onSaved();
    } catch (err) {
      setStatus(`Could not save the note: ${String(err)}`);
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

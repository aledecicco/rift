import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { duelChallenge, fetchDuelRunes, fetchDuelTarget } from "./api";
import { composeTerms, RULES, recordText } from "./duels";
import type { Catalog, ChampionId, DuelRule, DuelTarget } from "./types";

type Champions = "free" | "played" | "mirror";

/**
 * After a game: challenge the enemy who played the player's role to a duel, when they are on
 * Rift too. The player picks what it is played to and with before sending. Shows nothing when
 * there is no one to challenge.
 */
export function DuelButton(props: { gameId: number; catalog: Catalog }) {
  const target = createMemo(() => fetchDuelTarget(props.gameId).catch((): DuelTarget | null => null));
  return (
    <Loading fallback={null}>
      <Show when={target()?.presence.on_rift && target()}>
        {(t) => <Composer target={t()} catalog={props.catalog} />}
      </Show>
    </Loading>
  );
}

function Composer(props: { target: DuelTarget; catalog: Catalog }) {
  const [open, setOpen] = createSignal(false);
  const [rule, setRule] = createSignal<DuelRule>("CLASSIC");
  const [champions, setChampions] = createSignal<Champions>("free");
  const [runes, setRunes] = createSignal(false);
  const [status, setStatus] = createSignal("");
  const [sending, setSending] = createSignal(false);
  const name = (id: ChampionId) => props.catalog.champions.find((c) => c.id === id)?.name ?? `#${id}`;
  const them = () => props.target.player.name;
  const choices = (): { value: Champions; label: string }[] => [
    { value: "free", label: "Any champion" },
    { value: "played", label: `${name(props.target.mine)} vs ${name(props.target.champion)}` },
    { value: "mirror", label: `Both ${name(props.target.mine)}` },
  ];
  const send = async () => {
    setSending(true);
    setStatus("");
    try {
      const page = runes() ? await fetchDuelRunes() : null;
      if (runes() && (page?.length ?? 0) === 0) {
        setStatus("Open the League client and pick a rune page to set the duel to.");
      } else {
        const picks = { mine: props.target.mine, theirs: props.target.champion };
        await duelChallenge(props.target.player.puuid, composeTerms(rule(), champions(), picks, page));
        setStatus(`Challenge sent. ${them()} has a minute to answer.`);
        setOpen(false);
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
    setSending(false);
  };
  return (
    <section class="duel-compose" aria-label="Duel">
      <div class="duel-compose-head">
        <button
          type="button"
          class="duel-open"
          disabled={!props.target.presence.online}
          onClick={() => setOpen(!open())}
        >
          Duel {them()}
        </button>
        <span class="meta">
          <Show when={props.target.presence.online} fallback={`${them()} is on Rift but not online now.`}>
            {props.target.presence.record.wins + props.target.presence.record.losses > 0
              ? `You are ${recordText(props.target.presence.record)} against them.`
              : "A 1v1 on the Howling Abyss. Rift sets it up and referees it."}
          </Show>
        </span>
      </div>
      <Show when={open()}>
        <div class="duel-options">
          <fieldset class="segmented" aria-label="Played to">
            <For each={RULES}>
              {(r) => (
                <button
                  type="button"
                  aria-pressed={rule() === r.rule ? "true" : "false"}
                  title={r.told}
                  onClick={() => setRule(r.rule)}
                >
                  {r.label}
                </button>
              )}
            </For>
          </fieldset>
          <fieldset class="segmented" aria-label="Champions">
            <For each={choices()}>
              {(c) => (
                <button
                  type="button"
                  aria-pressed={champions() === c.value ? "true" : "false"}
                  onClick={() => setChampions(c.value)}
                >
                  {c.label}
                </button>
              )}
            </For>
          </fieldset>
          <label class="duel-runes">
            <input type="checkbox" checked={runes()} onChange={(e) => setRunes(e.currentTarget.checked)} /> Both wear
            the rune page I have selected
          </label>
          <button type="button" class="accept" disabled={sending()} onClick={() => void send()}>
            Send challenge
          </button>
        </div>
      </Show>
      <Show when={status()}>
        <p class="meta" role="status">
          {status()}
        </p>
      </Show>
    </section>
  );
}

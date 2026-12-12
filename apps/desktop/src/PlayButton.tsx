import { createSignal, For, onCleanup, Show } from "solid-js";
import { acceptMatch, declineMatch, play, queuePhase, stopQueue } from "./api";
import { Icon, LaneIcon } from "./icons";
import { readOwn, writeOwn } from "./own";
import { mainRoles } from "./pool";
import { failure } from "./States";
import { tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import { type Form, sessionForm, WORSE_FORMS } from "./tilt";
import { type GameRecord, type QueuePhase, ROLES, type Role } from "./types";

const ROLES_KEY = "crit.roles";

/** The form as a word, named for its cause. */
const FORM_TEXT: Record<Form, string> = {
  fresh: "Fresh",
  cold: "Cold",
  warm: "Warmed up",
  steady: "Steady",
  tilted: "Tilted",
  tired: "Tired",
};

/** The two roles the player last queued for from Crit, if any. */
function savedRoles(): [Role, Role] | null {
  try {
    const saved = JSON.parse(readOwn(ROLES_KEY) ?? "null");
    if (Array.isArray(saved) && saved.length === 2 && saved.every((r) => ROLES.includes(r)))
      return saved as [Role, Role];
  } catch {
    // A damaged entry is as good as none.
  }
  return null;
}

/** The player's main and second role from their games, topped up with Mid and Top. */
function detected(games: GameRecord[]): [Role, Role] {
  const [first = "MIDDLE", second = first === "TOP" ? "MIDDLE" : "TOP"] = mainRoles(games);
  return [first, second];
}

/**
 * Queues the player from Crit, dressed by how their session stands, with the reason from their own
 * record in a sentence under it. It describes the
 * player, never the match, and never stops the click.
 */
export function PlayButton(props: { games: GameRecord[]; now?: () => number; pollMs?: number }) {
  const now = () => (props.now ?? Date.now)();
  const form = () => sessionForm(props.games, now());

  const [phase, setPhase] = createSignal<QueuePhase | null | undefined>(undefined);
  const [error, setError] = createSignal("");
  const refresh = async () => setPhase(await queuePhase().catch(() => null));
  void refresh();
  const timer = setInterval(() => void refresh(), props.pollMs ?? 2000);
  onCleanup(() => clearInterval(timer));

  // Read again after each pick, and when the client shows another account.
  const [picks, setPicks] = createSignal(0);
  const saved = () => (picks(), savedRoles());
  /** The player's own choice once they made one; their main roles until then. */
  const roles = () => saved() ?? detected(props.games);
  /** Puts `role` in slot `i`; a role already in the other slot trades places with it. */
  const pick = (i: 0 | 1, role: Role) => {
    const next: [Role, Role] = [...roles()];
    const other = i === 0 ? 1 : 0;
    if (next[other] === role) next[other] = next[i];
    next[i] = role;
    writeOwn(ROLES_KEY, JSON.stringify(next));
    setPicks((n) => n + 1);
  };

  const act = async () => {
    setError("");
    try {
      if (phase() === "searching") {
        await stopQueue();
        setPhase("lobby");
      } else if (phase() === "ready_check") {
        await acceptMatch();
        setPhase("accepted");
      } else {
        setPhase(await play(roles()));
      }
    } catch (e) {
      setError(failure(`${phase() === "ready_check" ? "Could not accept" : "Could not queue"}.`, e));
    }
  };
  const label = () => {
    switch (phase()) {
      case "searching":
        return "Stop";
      case "ready_check":
        return "Accept";
      case "accepted":
        return "Accepted";
      case "playing":
      case "in_game":
        return "In game";
      default:
        return "Play";
    }
  };
  /** Ready to queue: the only time the button wears the session's form. */
  const ready = () => phase() === "idle" || phase() === "lobby";
  const usable = () => ready() || phase() === "searching" || phase() === "ready_check";
  const decline = () => {
    setError("");
    declineMatch().then(
      () => setPhase("searching"),
      (e) => setError(failure("Could not decline.", e)),
    );
  };

  return (
    <section class="play" aria-label="Play">
      <div class="play-row">
        <button
          type="button"
          class={["play-button", phase() ?? "offline", { [form().form]: ready() }]}
          disabled={!usable()}
          onClick={() => void act()}
        >
          <Show when={ready()}>
            <Icon name="play" size={28} />
          </Show>
          <span>{label()}</span>
        </button>
        <Show when={phase() === "ready_check"}>
          <button type="button" class="decline" onClick={decline}>
            Decline
          </button>
        </Show>
        <div class="roles-pick">
          <For each={[0, 1] as const}>
            {(i) => (
              <fieldset class="segmented" aria-label={i === 0 ? "First role" : "Second role"}>
                <span class="role-order" aria-hidden="true">
                  {i === 0 ? "1st" : "2nd"}
                </span>
                <For each={ROLES}>
                  {(r) => (
                    <button
                      type="button"
                      aria-label={ROLE_LABEL[r]}
                      ref={tip(() => ROLE_LABEL[r])}
                      aria-pressed={roles()[i] === r ? "true" : "false"}
                      onClick={() => pick(i, r)}
                    >
                      <LaneIcon lane={r} size={18} />
                    </button>
                  )}
                </For>
              </fieldset>
            )}
          </For>
        </div>
      </div>
      <div class={["session", form().form]}>
        <span class="third">
          <b>
            <Show when={WORSE_FORMS.includes(form().form)}>
              <Icon name="alert" size={16} />
            </Show>
            Form
          </b>
          <span class="form">{FORM_TEXT[form().form]}</span>
        </span>
        <span class="session-game">Game {form().played + 1} this session</span>
      </div>
      <Show when={form().lines.length > 0}>
        <ul class={["form-lines", form().form]}>
          <For each={form().lines}>{(text) => <li>{text}</li>}</For>
        </ul>
      </Show>
      <Show when={phase() === null}>
        <p class="meta">Open the League client to queue.</p>
      </Show>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </section>
  );
}

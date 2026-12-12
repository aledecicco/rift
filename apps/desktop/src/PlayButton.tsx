import { createSignal, For, onCleanup, Show } from "solid-js";
import { acceptMatch, declineMatch, openLeague, play, queuePhase, stopQueue } from "./api";
import { FormRead } from "./FormRead";
import { Icon, LaneIcon } from "./icons";
import { readOwn, writeOwn } from "./own";
import { mainRoles } from "./pool";
import { failure } from "./States";
import { tip } from "./Tooltip";
import { ROLE_LABEL } from "./tier";
import { sessionForm } from "./tilt";
import { type GameRecord, type QueuePhase, ROLES, type Role } from "./types";

const ROLES_KEY = "crit.roles";
/** How long a click on Open League waits for the client to answer before it can be clicked again. */
const OPENING_MS = 90_000;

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
  /** Until when the button waits for the client after a click on Open League; 0 when it does not. */
  const [openingUntil, setOpeningUntil] = createSignal(0);
  const [error, setError] = createSignal("");
  const refresh = async () => {
    const next = await queuePhase().catch(() => null);
    setPhase(next);
    if (next !== null || now() >= openingUntil()) setOpeningUntil(0);
  };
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

  /** What the button is for: unknown until the first read, then the queue phase, or opening a closed client. */
  const state = (): QueuePhase | "closed" | "opening" | undefined => {
    const p = phase();
    if (p !== null) return p;
    return openingUntil() ? "opening" : "closed";
  };
  /** Opens League, then waits for the client to answer, a while at most. */
  const open = () => {
    setError("");
    setOpeningUntil(now() + OPENING_MS);
    openLeague().catch((e) => {
      setOpeningUntil(0);
      setError(failure("Could not open League.", e));
    });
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
    switch (state()) {
      case "closed":
        return "Open League";
      case "opening":
        return "Opening League";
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
  const ready = () => state() === "idle" || state() === "lobby";
  const usable = () => ready() || state() === "searching" || state() === "ready_check" || state() === "closed";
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
          class={["play-button", state() ?? "offline", { [form().form]: ready() }]}
          disabled={!usable()}
          onClick={() => (state() === "closed" ? open() : void act())}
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
      <FormRead form={form()} />
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </section>
  );
}

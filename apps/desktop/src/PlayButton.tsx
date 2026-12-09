import { createMemo, createSignal, Errored, For, Loading, onCleanup, Show } from "solid-js";
import { fetchGames, play, queuePhase, stopQueue } from "./api";
import { ROLE_LABEL } from "./tier";
import { type Form, LONG_SESSION, line, sessionForm } from "./tilt";
import { type QueuePhase, ROLES, type Role } from "./types";

const ROLES_KEY = "rift.roles";
const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const FORM_TEXT: Record<Form, (played: number) => string> = {
  fresh: () => "Fresh. First game of the session.",
  steady: (played) => `Game ${played + 1} of this session.`,
  tired: (played) => `Game ${played + 1} of this session. Your own games say this is a hard spot.`,
};

function savedRoles(): [Role, Role] {
  try {
    const saved = JSON.parse(localStorage.getItem(ROLES_KEY) ?? "null");
    if (Array.isArray(saved) && saved.length === 2 && saved.every((r) => ROLES.includes(r)))
      return saved as [Role, Role];
  } catch {
    // A damaged entry falls back to the default.
  }
  return ["MIDDLE", "TOP"];
}

/**
 * Queues the player from Rift, ringed by how their session stands: games played, and a warmer
 * colour when their own record says they do worse in their situation now. It describes the player,
 * never the match.
 */
export function PlayButton(props: { now?: () => number; pollMs?: number }) {
  const now = () => (props.now ?? Date.now)();
  const games = createMemo(() => fetchGames());
  const form = () => sessionForm(games(), now());

  const [phase, setPhase] = createSignal<QueuePhase | null | undefined>(undefined);
  const [error, setError] = createSignal("");
  const refresh = async () => setPhase(await queuePhase().catch(() => null));
  void refresh();
  const timer = setInterval(() => void refresh(), props.pollMs ?? 2000);
  onCleanup(() => clearInterval(timer));

  const [roles, setRoles] = createSignal(savedRoles());
  const pick = (i: 0 | 1, role: Role) => {
    const next: [Role, Role] = [...roles()];
    next[i] = role;
    setRoles(next);
    localStorage.setItem(ROLES_KEY, JSON.stringify(next));
  };

  const act = async () => {
    setError("");
    try {
      if (phase() === "searching") {
        await stopQueue();
        setPhase("lobby");
      } else {
        setPhase(await play(roles()));
      }
    } catch (e) {
      setError(String(e));
    }
  };
  const label = () => {
    switch (phase()) {
      case "searching":
        return "Stop";
      case "ready_check":
        return "Match found";
      case "playing":
        return "In game";
      default:
        return "Play";
    }
  };
  const usable = () => phase() === "idle" || phase() === "lobby" || phase() === "searching";

  return (
    <section class="play" aria-label="Play">
      <Errored fallback={null}>
        <Loading fallback={null}>
          <div class={["play-ring", form().form]}>
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle class="track" cx="60" cy="60" r={RADIUS} />
              <circle
                class="fill"
                cx="60"
                cy="60"
                r={RADIUS}
                stroke-dasharray={`${CIRCUMFERENCE}`}
                stroke-dashoffset={`${CIRCUMFERENCE * (1 - Math.min(1, form().played / LONG_SESSION))}`}
              />
            </svg>
            <button
              type="button"
              class={["play-button", phase() ?? "offline"]}
              disabled={!usable()}
              onClick={() => void act()}
            >
              {label()}
            </button>
          </div>
          <div class="play-facts">
            <p class="form">{FORM_TEXT[form().form](form().played)}</p>
            <ul>
              <For each={form().warnings}>{(t) => <li>{line(t)}</li>}</For>
            </ul>
            <Show when={phase() === null}>
              <p class="meta">Open the League client to queue from Rift.</p>
            </Show>
            <Show when={phase() === "ready_check"}>
              <p class="meta">Accept the match in the client.</p>
            </Show>
            <div class="roles-pick">
              <For each={[0, 1] as const}>
                {(i) => (
                  <select
                    aria-label={i === 0 ? "First role" : "Second role"}
                    value={roles()[i]}
                    onChange={(e) => pick(i, e.currentTarget.value as Role)}
                  >
                    <For each={ROLES}>{(r) => <option value={r}>{ROLE_LABEL[r]}</option>}</For>
                  </select>
                )}
              </For>
            </div>
            <Show when={error()}>
              <p class="error" role="alert">
                Could not queue. {error()}
              </p>
            </Show>
          </div>
        </Loading>
      </Errored>
    </section>
  );
}

import { createSignal, Show } from "solid-js";
import { fetchAccount, signIn, signOut } from "./api";
import type { Account } from "./types";

/** Signing in with Riot, for the player's places on the boards. Off while the boards are not open. */
export function SignIn(props: { online?: boolean }) {
  const [account, setAccount] = createSignal<Account | null>(null);
  const [waiting, setWaiting] = createSignal(false);
  const [error, setError] = createSignal("");
  void fetchAccount()
    .then(setAccount)
    .catch(() => setAccount(null));

  const start = async () => {
    setError("");
    setWaiting(true);
    try {
      setAccount(await signIn());
    } catch (e) {
      setError(`Could not sign in. ${String(e)}`);
    } finally {
      setWaiting(false);
    }
  };
  const stop = async () => {
    try {
      await signOut();
      setAccount(null);
    } catch (e) {
      setError(`Could not sign out. ${String(e)}`);
    }
  };

  return (
    <span class="sign-in">
      <Show
        when={account()}
        fallback={
          <Show when={!waiting()} fallback={<span class="meta">Finish signing in in your browser…</span>}>
            <button
              type="button"
              class="link"
              disabled={props.online === false}
              title={props.online === false ? "Not open yet" : undefined}
              onClick={() => void start()}
            >
              Sign in with Riot
            </button>
          </Show>
        }
      >
        {(a) => (
          <>
            <span class="meta">
              {a().riot_id.game_name}
              <span class="dim">#{a().riot_id.tag_line}</span>
            </span>{" "}
            <button type="button" class="link" onClick={() => void stop()}>
              Sign out
            </button>
          </>
        )}
      </Show>
      <Show when={error()}>
        <span class="error" role="alert">
          {" "}
          {error()}
        </span>
      </Show>
    </span>
  );
}

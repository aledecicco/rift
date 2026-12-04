import { createMemo, createSignal, Errored, Loading, Show } from "solid-js";
import { checkUpdate, installUpdate } from "./api";

type InstallState = "idle" | "installing" | "failed";

export function UpdateBanner() {
  const version = createMemo(() => checkUpdate());
  const [state, setState] = createSignal<InstallState>("idle");

  const install = async () => {
    setState("installing");
    try {
      await installUpdate();
    } catch {
      setState("failed");
    }
  };

  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Show when={version()}>
          {(v) => (
            <div class="update" role="status">
              <span>Rift {v()} is available.</span>
              <button type="button" disabled={state() === "installing"} onClick={install}>
                {state() === "installing" ? "Installing…" : "Update and restart"}
              </button>
              <Show when={state() === "failed"}>
                <span class="error">The update failed. Try again later.</span>
              </Show>
            </div>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}

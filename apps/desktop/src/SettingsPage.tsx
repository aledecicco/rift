import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import { resetOverlay } from "./api";
import { WIDGETS } from "./Overlay";
import { riotIdText } from "./profile";
import { titleCase } from "./tier";
import { type Me, type OverlayRest, type Prefs, RANKS } from "./types";

const REST_LABEL: Record<OverlayRest, string> = { faint: "Faint", normal: "Normal", solid: "Solid" };

/** One setting: what it is, what it does in a line, and its control. */
function Setting(props: { label: string; hint: string; wide?: boolean; children: JSX.Element }) {
  return (
    <div class={["setting", { wide: props.wide }]}>
      <div class="setting-text">
        <strong>{props.label}</strong>
        <span class="dim">{props.hint}</span>
      </div>
      {props.children}
    </div>
  );
}

/** On or off, as a toolbar of the two. */
function Switch(props: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <fieldset class="segmented" aria-label={props.label}>
      <button type="button" aria-pressed={props.on ? "true" : "false"} onClick={() => props.onChange(true)}>
        On
      </button>
      <button type="button" aria-pressed={props.on ? "false" : "true"} onClick={() => props.onChange(false)}>
        Off
      </button>
    </fieldset>
  );
}

/**
 * What the player can set about Rift. Each choice is kept as it is pressed, for the League account
 * the client shows (or last showed): another account has its own.
 */
export function SettingsPage(props: {
  prefs: Prefs;
  /** Whose settings these are; null before the client has shown a player. */
  me: Me | null | undefined;
  onChange: (next: Prefs) => void;
}) {
  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => props.onChange({ ...props.prefs, [key]: value });
  const [reset, setReset] = createSignal<"done" | "failed" | null>(null);
  const putBack = () =>
    void resetOverlay().then(
      () => setReset("done"),
      () => setReset("failed"),
    );
  const widgets = [
    {
      key: "overlay_pace",
      label: WIDGETS.pace,
      hint: "CS a minute, your focus goal, and CS and vision against the usual.",
    },
    { key: "overlay_lane", label: WIDGETS.lane, hint: "Your level and CS against your lane opponent's." },
    {
      key: "overlay_jungle",
      label: WIDGETS.jungle,
      hint: "When you jungle: your first clear, and when its camps and buffs are back.",
    },
    { key: "overlay_build", label: WIDGETS.build, hint: "The skill to level, your next item and the build path." },
    {
      key: "overlay_spikes",
      label: WIDGETS.spikes,
      hint: "A warning when your lane opponent finishes a big item or their ultimate comes or grows.",
    },
    { key: "death_recap", label: WIDGETS.death, hint: "While you are dead: the respawn, who killed you and why." },
  ] as const;

  return (
    <article class="settings">
      <header>
        <h2>Settings</h2>
        <Show when={props.me}>
          {(me) => (
            <span class="third">
              <b>Player</b>
              <span>{riotIdText(me().riot_id)}</span>
            </span>
          )}
        </Show>
      </header>

      <section aria-label="Overlay">
        <h3>Overlay</h3>
        <For each={widgets}>
          {(w) => (
            <Setting label={w.label} hint={w.hint}>
              <Switch label={w.label} on={props.prefs[w.key]} onChange={(on) => set(w.key, on)} />
            </Setting>
          )}
        </For>
        <Setting label="Skill glow" hint="A ring on the skill to level, on League's own button.">
          <Switch label="Skill glow" on={props.prefs.skill_glow} onChange={(on) => set("skill_glow", on)} />
        </Setting>
        <Setting label="Visibility" hint="How much the overlay shows over the game until you hold Tab.">
          <fieldset class="segmented" aria-label="Visibility">
            <For each={Object.keys(REST_LABEL) as OverlayRest[]}>
              {(rest) => (
                <button
                  type="button"
                  aria-pressed={props.prefs.overlay_rest === rest ? "true" : "false"}
                  onClick={() => set("overlay_rest", rest)}
                >
                  {REST_LABEL[rest]}
                </button>
              )}
            </For>
          </fieldset>
        </Setting>
        <Setting label="Positions" hint="Hold Tab in game to drag a widget.">
          <span class="setting-action">
            <Show when={reset()}>
              {(r) => (
                <span class={r() === "done" ? "dim" : "error"} role="status">
                  {r() === "done" ? "Positions reset." : "Could not reset positions."}
                </span>
              )}
            </Show>
            <button type="button" onClick={putBack}>
              Reset positions
            </button>
          </span>
        </Setting>
      </section>

      <section aria-label="App">
        <h3>App</h3>
        <Setting label="Follow the game" hint="Opens the Now tab when champion select or a game starts.">
          <Switch label="Follow the game" on={props.prefs.follow_game} onChange={(on) => set("follow_game", on)} />
        </Setting>
        <Setting label="Champion stats" hint="The rank champion stats open on." wide>
          <fieldset class="segmented" aria-label="Champion stats rank">
            <For each={RANKS}>
              {(r) => (
                <button
                  type="button"
                  aria-pressed={props.prefs.stats_rank === r ? "true" : "false"}
                  onClick={() => set("stats_rank", r)}
                >
                  {r === "ALL" ? "All ranks" : titleCase(r)}
                </button>
              )}
            </For>
          </fieldset>
        </Setting>
      </section>
    </article>
  );
}

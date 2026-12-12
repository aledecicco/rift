import { For, Show } from "solid-js";
import { Icon } from "./icons";
import { type Form, type SessionForm, WORSE_FORMS } from "./tilt";

/** The form as a word, named for its cause. */
const FORM_TEXT: Record<Form, string> = {
  fresh: "Fresh",
  cold: "Cold",
  warm: "Warmed up",
  steady: "Steady",
  tilted: "Tilted",
  tired: "Tired",
};

/**
 * How the player's session stands before the next game: the form as a lower third with which game
 * the next one is beside it, then the reasons from the player's own record, one sentence each.
 */
export function FormRead(props: { form: SessionForm }) {
  return (
    <>
      <div class={["session", props.form.form]}>
        <span class="third">
          <b>
            <Show when={WORSE_FORMS.includes(props.form.form)}>
              <Icon name="alert" size={16} />
            </Show>
            Form
          </b>
          <span class="form">{FORM_TEXT[props.form.form]}</span>
        </span>
        <span class="session-game">Game {props.form.played + 1} this session</span>
      </div>
      <Show when={props.form.lines.length > 0}>
        <ul class={["form-lines", props.form.form]}>
          <For each={props.form.lines}>{(text) => <li>{text}</li>}</For>
        </ul>
      </Show>
    </>
  );
}

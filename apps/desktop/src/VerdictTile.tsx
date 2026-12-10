import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { Icon, type IconName } from "./icons";
import { type Verdict, whole } from "./verdict";

/** Each call as a word, with an arrow when it goes one way: colour is never the only signal. */
const CALL: Record<Verdict, { word: string; icon: IconName | null }> = {
  better: { word: "Better", icon: "up" },
  worse: { word: "Worse", icon: "down" },
  same: { word: "Same", icon: null },
};

/**
 * One finding as a verdict: what it is, its win rate as the hero with the call in the side colours,
 * the rate it is measured against, and a line on what it means.
 */
export function VerdictTile(props: {
  label: string;
  rate: number;
  other: number;
  /** What `other` is, after the number: "otherwise", "other times". */
  against: string;
  verdict: Verdict;
  meaning: string;
  children?: JSX.Element;
}) {
  return (
    <li class={["verdict-tile", props.verdict]}>
      <span class="tile-label">{props.label}</span>
      <span class="tile-hero">
        <strong>{whole(props.rate)}</strong>
        <span class="call">
          <Show when={CALL[props.verdict].icon}>{(icon) => <Icon name={icon()} size={14} />}</Show>
          {CALL[props.verdict].word}
        </span>
      </span>
      <span class="tile-label">
        {whole(props.other)} {props.against}
      </span>
      <p>{props.meaning}</p>
      {props.children}
    </li>
  );
}

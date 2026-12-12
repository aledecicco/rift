import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { wholePercent } from "./format";
import { Icon, type IconName } from "./icons";
import type { Verdict } from "./verdict";

/** Each call as a word, with an arrow when it goes one way: colour is never the only signal. */
const CALL: Record<Verdict, { word: string; icon: IconName | null }> = {
  better: { word: "Better", icon: "up" },
  worse: { word: "Worse", icon: "down" },
  same: { word: "Same", icon: null },
};

/** A verdict's call: a word, with an arrow when it goes one way, in the side colours. */
export function Call(props: { verdict: Verdict }) {
  return (
    <span class={["call", props.verdict]}>
      <Show when={CALL[props.verdict].icon}>{(icon) => <Icon name={icon()} size={14} />}</Show>
      {CALL[props.verdict].word}
    </span>
  );
}

/**
 * One finding as a verdict: what it is, its win rate as the hero with the call in the side colours,
 * the rate it is measured against, and what to do about it when there is something to do.
 */
export function VerdictTile(props: {
  label: string;
  rate: number;
  other: number;
  /** What `other` is, after the number: "otherwise", "other times". */
  against: string;
  verdict: Verdict;
  /** What to do about it. */
  advice?: string;
  children?: JSX.Element;
}) {
  return (
    <li class={["verdict-tile", props.verdict]}>
      <span class="tile-label">{props.label}</span>
      <span class="tile-hero">
        <strong>{wholePercent(props.rate)}</strong>
        <Call verdict={props.verdict} />
      </span>
      <span class="tile-label">
        {wholePercent(props.other)} {props.against}
      </span>
      <Show when={props.advice}>
        <p>{props.advice}</p>
      </Show>
      {props.children}
    </li>
  );
}

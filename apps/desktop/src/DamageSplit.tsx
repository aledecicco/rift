import { Show } from "solid-js";
import type { Split } from "./comp";
import { wholePercent } from "./format";

/**
 * How a team's damage splits by type, as one bar and the shares in words: physical, magic, and
 * true damage when there is any to speak of.
 */
export function DamageSplit(props: { label: string; split: Split }) {
  return (
    <div class="damage-split">
      <span class="label">{props.label}</span>
      <span class="bar" aria-hidden="true">
        <i class="physical" style={{ width: `${props.split.physical * 100}%` }} />
        <i class="magic" style={{ width: `${props.split.magic * 100}%` }} />
        <i class="pure" style={{ width: `${props.split.pure * 100}%` }} />
      </span>
      <span class="shares">
        <b class="physical">{wholePercent(props.split.physical)}</b> physical
        <b class="magic">{wholePercent(props.split.magic)}</b> magic
        <Show when={props.split.pure >= 0.005}>
          <b class="pure">{wholePercent(props.split.pure)}</b> true
        </Show>
      </span>
    </div>
  );
}

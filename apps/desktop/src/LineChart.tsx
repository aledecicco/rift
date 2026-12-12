import { createMemo, createSignal, For, Show } from "solid-js";
import { nearest, type PlotOptions, type Point, plot } from "./chart";
import { tip } from "./Tooltip";

/**
 * Lines over one scale, drawn in a `width` by `height` box. The pointer reads the first line: a
 * rule marks the point nearest it and a tooltip says what `says` gives for that point.
 */
export function LineChart(
  props: Omit<PlotOptions, "rules"> & {
    width: number;
    height: number;
    lines: { class?: string; points: readonly Point[] }[];
    rules?: { class?: string; y: number }[];
    /** What the point at `index` of the first line says under the pointer. */
    says?: (index: number) => string;
    class?: string;
    /** The chart in words, for a screen reader; without it the chart is skipped. */
    label?: string;
    /** Fills the width it is given instead of keeping its shape. */
    stretch?: boolean;
  },
) {
  const drawn = createMemo(() =>
    plot(
      { width: props.width, height: props.height },
      props.lines.map((line) => line.points),
      {
        rules: props.rules?.map((rule) => rule.y),
        xFromZero: props.xFromZero,
        yFromZero: props.yFromZero,
        pad: props.pad,
      },
    ),
  );
  const [read, setRead] = createSignal(-1);
  const follow = (e: PointerEvent) => {
    const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    setRead(nearest(drawn().xs, ((e.clientX - box.left) / (box.width || 1)) * props.width));
  };
  return (
    <svg
      ref={tip(() => (read() < 0 ? undefined : props.says?.(read())))}
      class={["line-chart", props.class]}
      role={props.label ? "img" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : "true"}
      width={props.width}
      height={props.height}
      viewBox={`0 0 ${props.width} ${props.height}`}
      preserveAspectRatio={props.stretch ? "none" : undefined}
      onPointerEnter={follow}
      onPointerMove={follow}
      onPointerLeave={() => setRead(-1)}
    >
      <For each={props.rules ?? []}>
        {(rule, i) => (
          <line class={rule.class} x1="0" x2={props.width} y1={drawn().rules[i()]} y2={drawn().rules[i()]} />
        )}
      </For>
      {/* Last first, so the line the pointer reads is drawn over the others. */}
      <For each={props.lines.map((line, i) => ({ class: line.class, i })).reverse()}>
        {(line) => <polyline class={line.class} points={drawn().lines[line.i]} />}
      </For>
      <Show when={props.says && read() >= 0}>
        <line class="chart-mark" x1={drawn().xs[read()]} x2={drawn().xs[read()]} y1="0" y2={props.height} />
      </Show>
    </svg>
  );
}

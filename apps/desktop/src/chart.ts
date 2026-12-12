/** A point of a chart's line, in the data's own units. */
export type Point = readonly [x: number, y: number];

export interface PlotOptions {
  /** Horizontal rules, in the data's units; they count toward the range the chart spans. */
  rules?: readonly number[];
  /** The x axis starts at zero instead of at the first point. */
  xFromZero?: boolean;
  /** The y axis starts at zero instead of at the lowest value. */
  yFromZero?: boolean;
  /** Room kept above and below, so no line sits on the edge. */
  pad?: number;
}

export interface Plot {
  /** Each line as the points of an SVG polyline. */
  lines: string[];
  /** Where each rule sits. */
  rules: number[];
  /** Where each point of the first line sits along the chart. */
  xs: number[];
}

const tenth = (n: number) => +n.toFixed(1);

/** Every line and rule in one `width` by `height` box, all on one scale so they compare. */
export function plot(
  box: { width: number; height: number },
  lines: readonly (readonly Point[])[],
  options: PlotOptions = {},
): Plot {
  const points = lines.flat();
  const values = [...points.map(([, y]) => y), ...(options.rules ?? [])];
  const [left, right] = [
    options.xFromZero ? 0 : Math.min(...points.map(([x]) => x)),
    Math.max(...points.map(([x]) => x)),
  ];
  const [low, high] = [options.yFromZero ? 0 : Math.min(...values), Math.max(...values)];
  const pad = options.pad ?? 0;
  const x = (at: number) => tenth(((at - left) / (right - left || 1)) * box.width);
  const y = (value: number) => tenth(box.height - pad - ((value - low) / (high - low || 1)) * (box.height - 2 * pad));
  return {
    lines: lines.map((line) => line.map(([at, value]) => `${x(at)},${y(value)}`).join(" ")),
    rules: (options.rules ?? []).map(y),
    xs: (lines[0] ?? []).map(([at]) => x(at)),
  };
}

/** The index of the point nearest `x`; -1 of none. */
export const nearest = (xs: readonly number[], x: number) =>
  xs.reduce((best, at, i) => (Math.abs(at - x) < Math.abs((xs[best] ?? Infinity) - x) ? i : best), -1);

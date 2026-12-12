import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, test } from "vitest";
import { nearest, plot } from "./chart";
import { LineChart } from "./LineChart";

afterEach(cleanup);

test("draws every line on one scale, from zero when asked", () => {
  const you = [
    [60, 5],
    [120, 10],
  ] as const;
  const usual = [
    [60, 4],
    [120, 8],
  ] as const;
  expect(plot({ width: 100, height: 20 }, [you, usual], { xFromZero: true, yFromZero: true })).toEqual({
    lines: ["50,10 100,0", "50,12 100,4"],
    rules: [],
    xs: [50, 100],
  });
  expect(plot({ width: 100, height: 20 }, [[], []], { xFromZero: true, yFromZero: true }).lines).toEqual(["", ""]);
});

test("spans its lowest to its highest value, rules included, with room at the edges", () => {
  // From 50.2 before to 52.2 on day 2: two points over the chart's 20 pixels inside its edges.
  const days = [
    [2, 52.2],
    [3, 51.2],
    [6, 51.0],
  ] as const;
  expect(plot({ width: 80, height: 22 }, [days], { rules: [50.2, 51.4], pad: 1 })).toEqual({
    lines: ["0,1 20,11 80,13"],
    rules: [21, 9],
    xs: [0, 20, 80],
  });
});

test("reads the point nearest the pointer", () => {
  expect([nearest([0, 20, 80], 9), nearest([0, 20, 80], 11), nearest([0, 20, 80], 300), nearest([], 5)]).toEqual([
    0, 1, 2, -1,
  ]);
});

test("a chart marks the point under the pointer and says it in a tooltip", async () => {
  const values = [40, 52, 61];
  const { container } = render(() => (
    <LineChart
      width={100}
      height={30}
      yFromZero
      lines={[{ points: values.map((v, i) => [i, v] as const) }]}
      says={(i) => `Game ${i + 1} · ${values[i]} CS`}
    />
  ));
  const chart = container.querySelector("svg") as SVGSVGElement;
  chart.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
  expect(chart.querySelector(".chart-mark")).toBeNull();

  fireEvent.pointerEnter(chart, { clientX: 55 });
  await new Promise((shown) => setTimeout(shown, 200));
  flush();
  expect(chart.querySelector(".chart-mark")?.getAttribute("x1")).toBe("50");
  expect(screen.getByRole("tooltip").textContent).toBe("Game 2 · 52 CS");

  fireEvent.pointerMove(chart, { clientX: 96 });
  flush();
  expect(screen.getByRole("tooltip").textContent).toBe("Game 3 · 61 CS");
  fireEvent.pointerLeave(chart);
  flush();
  expect(chart.querySelector(".chart-mark")).toBeNull();
});

test("a flat line and a single point still draw, in the middle of nothing to span", () => {
  expect(plot({ width: 100, height: 20 }, [[[3, 7]]]).lines).toEqual(["0,20"]);
  expect(plot({ width: 100, height: 20 }, []).xs).toEqual([]);
});

test("a chart with a label is an image with its rules under its lines; without one it is skipped", () => {
  const points = [
    [0, 1],
    [1, 3],
  ] as const;
  const { container, unmount } = render(() => (
    <LineChart
      class="track"
      label="Up two"
      width={100}
      height={30}
      stretch
      lines={[
        { class: "you", points },
        { class: "usual", points },
      ]}
      rules={[{ class: "before", y: 2 }]}
    />
  ));
  const chart = container.querySelector("svg") as SVGSVGElement;
  expect([
    chart.getAttribute("role"),
    chart.getAttribute("aria-label"),
    chart.getAttribute("preserveAspectRatio"),
  ]).toEqual(["img", "Up two", "none"]);
  expect([...chart.children].map((c) => c.getAttribute("class"))).toEqual(["before", "usual", "you"]);
  // Nothing to say: the pointer marks nothing.
  chart.getBoundingClientRect = () => ({ left: 0, width: 0 }) as DOMRect;
  fireEvent.pointerEnter(chart, { clientX: 10 });
  flush();
  expect(chart.querySelector(".chart-mark")).toBeNull();
  unmount();

  const bare = render(() => <LineChart width={100} height={30} lines={[{ points }]} />);
  expect(bare.container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});

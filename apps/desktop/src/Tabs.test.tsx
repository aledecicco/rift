import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, test } from "vitest";
import { Tabs } from "./Tabs";

afterEach(cleanup);

test("a click or the arrow keys pick a tab, wrapping at the ends, and focus follows", () => {
  const [picked, setPicked] = createSignal("Q");
  render(() => (
    <Tabs
      label="Abilities"
      tabs={["Q", "W", "E"]}
      selected={picked()}
      onSelect={setPicked}
      id={(k) => `kit-${k}`}
      controls="panel"
    >
      {(k) => k}
    </Tabs>
  ));
  const list = screen.getByRole("tablist", { name: "Abilities" });
  const press = (key: string) => {
    fireEvent.keyDown(list, { key });
    flush();
    return [picked(), document.activeElement?.id];
  };
  expect(press("ArrowRight")).toEqual(["W", "kit-W"]);
  expect(press("End")).toEqual(["E", "kit-E"]);
  expect(press("ArrowRight"), "past the last, the first").toEqual(["Q", "kit-Q"]);
  expect(press("ArrowLeft"), "before the first, the last").toEqual(["E", "kit-E"]);
  expect(press("Home")).toEqual(["Q", "kit-Q"]);
  expect(press("a"), "any other key is left alone").toEqual(["Q", "kit-Q"]);
  fireEvent.click(screen.getByRole("tab", { name: "W" }));
  flush();
  expect(screen.getAllByRole("tab").map((t) => [t.getAttribute("aria-selected"), t.tabIndex])).toEqual([
    ["false", -1],
    ["true", 0],
    ["false", -1],
  ]);
});

test("disabled, nothing reads as selected; with no tabs, a key does nothing", () => {
  const off = render(() => (
    <Tabs label="Board" tabs={["A", "B"]} selected="A" onSelect={() => {}} disabled>
      {(k) => k}
    </Tabs>
  ));
  expect(screen.getAllByRole("tab").map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "false"]);
  off.unmount();
  let asked = 0;
  render(() => (
    <Tabs label="Empty" tabs={[] as string[]} selected="" onSelect={() => asked++}>
      {(k) => k}
    </Tabs>
  ));
  fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });
  expect(asked).toBe(0);
});

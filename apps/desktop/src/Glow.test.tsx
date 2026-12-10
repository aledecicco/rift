import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { Glow } from "./Glow";

afterEach(cleanup);

test("draws one ring that assistive technology skips", () => {
  const { container } = render(() => <Glow />);
  const ring = container.querySelector(".glow");
  expect(ring?.getAttribute("aria-hidden")).toBe("true");
  expect(ring?.textContent).toBe("");
});

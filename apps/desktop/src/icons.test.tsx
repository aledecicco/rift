import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { Icon } from "./icons";

afterEach(cleanup);

test("draws an icon every time it is used on one screen", () => {
  const { container } = render(() => (
    <>
      <Icon name="right" />
      <Icon name="right" />
      <Icon name="search" />
      <Icon name="search" />
    </>
  ));

  expect([...container.querySelectorAll("svg")].map((svg) => svg.children.length)).toEqual([1, 1, 2, 2]);
});

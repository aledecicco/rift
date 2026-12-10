import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { Icon, LaneIcon, LaneMark } from "./icons";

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

test("names a lineup's lane for its role, and leaves the lane empty where the game hides it", () => {
  render(() => (
    <>
      <LaneMark lane="UTILITY" />
      <LaneMark lane={null} />
      <LaneIcon lane="TOP" />
    </>
  ));

  expect(screen.getAllByRole("img").map((img) => img.getAttribute("aria-label"))).toEqual(["Support"]);
  expect(screen.getByTitle("Support")).toBeTruthy();
});

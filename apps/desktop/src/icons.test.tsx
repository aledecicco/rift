import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { Icon, LaneIcon, LaneMark } from "./icons";
import { tipOf } from "./testing/tips";

afterEach(cleanup);

test("draws an icon every time it is used on one screen", () => {
  const { container } = render(() => (
    <>
      <Icon name="right" />
      <Icon name="right" />
      <Icon name="search" />
      <Icon name="search" />
      <Icon name="user" />
      <Icon name="user" />
    </>
  ));

  expect([...container.querySelectorAll("svg")].map((svg) => svg.children.length)).toEqual([1, 1, 2, 2, 2, 2]);
});

test("names a lineup's lane for its role, and leaves the lane empty where the game hides it", async () => {
  render(() => (
    <>
      <LaneMark lane="UTILITY" />
      <LaneMark lane={null} />
      <LaneIcon lane="TOP" />
    </>
  ));

  expect(screen.getAllByRole("img").map((img) => img.getAttribute("aria-label"))).toEqual(["Support"]);
  const [support, hidden] = document.querySelectorAll(".position");
  expect(await tipOf(support)).toBe("Support");
  expect(await tipOf(hidden)).toBe("");
});

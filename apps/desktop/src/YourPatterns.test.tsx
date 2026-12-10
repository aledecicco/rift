import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import { game } from "./testing/games";
import { YourPatterns } from "./YourPatterns";

afterEach(cleanup);

test("calls the player's patterns, and leaves them out until there are enough games", () => {
  // Ten evening sessions of a win then three losses, a day apart.
  const sessions = Array.from({ length: 10 }, (_, d) =>
    [true, false, false, false]
      .map((won, i) => game({ ended_at: Date.UTC(2026, 0, 20 - d, 18) + (i + 1) * 1_800_000, seconds: 1800, won }))
      .reverse(),
  ).flat();
  render(() => <YourPatterns games={sessions} />);
  const found = within(screen.getByRole("region", { name: "Your patterns" }));
  const first = found.getAllByRole("listitem")[0] as HTMLElement;
  expect(first.textContent).toBe("First game of a session100%Better0% otherwiseYou start sessions strong.");
  expect(first.classList.contains("better")).toBe(true);
  expect(found.getAllByRole("listitem").map((li) => li.querySelector(".call")?.textContent)).toEqual([
    "Better",
    "Worse",
    "Worse",
  ]);
  cleanup();

  const { container } = render(() => <YourPatterns games={sessions.slice(0, 8)} />);
  expect(container.textContent).toBe("");
});

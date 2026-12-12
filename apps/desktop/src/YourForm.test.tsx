import { cleanup, render, screen, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { game } from "./testing/games";
import { YourForm } from "./YourForm";

afterEach(cleanup);

const HOUR = 3_600_000;

/** Ten evening sessions of a win then three losses, a day apart, newest first. */
const sessions = Array.from({ length: 10 }, (_, d) =>
  [true, false, false, false]
    .map((won, i) =>
      game({ ended_at: new Date(2026, 0, 20 - d, 18).getTime() + ((i + 1) * HOUR) / 2, seconds: 1800, won }),
    )
    .reverse(),
).flat();
/** Ten minutes after the newest of them, in the same session. */
const LATER = new Date(2026, 0, 20, 20, 10).getTime();

const tiles = (list: string) =>
  within(screen.getByRole("list", { name: list }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

test("reads the player's form as Play does, then their patterns grouped by which way they go", () => {
  render(() => <YourForm games={sessions} now={LATER} />);
  const form = within(screen.getByRole("region", { name: "Your form" }));

  expect(form.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Your form", "You win more", "You win less"]);
  expect(form.getByText("Tilted").closest(".third")?.textContent).toBe("FormTilted");
  expect(form.getByText("Game 5 this session")).toBeTruthy();
  expect(form.getByText("You win less after a loss: 0% against 50%.")).toBeTruthy();
  expect(tiles("You win more")).toEqual(["First game of a session100%Better0% otherwise"]);
  expect(tiles("You win less"), "the widest gap first").toEqual([
    "After a loss0%Worse50% otherwise",
    "Game 3 and later0%Worse50% otherwise",
  ]);
  expect(form.queryByRole("list", { name: "No difference" })).toBeNull();
});

test("puts what makes no difference under its own title", () => {
  // A game a day, mornings and evenings alternating, each part of the day won half the time.
  const days = Array.from({ length: 20 }, (_, d) =>
    game({ ended_at: new Date(2026, 0, 30 - d, d % 2 ? 9 : 20, 30).getTime(), seconds: 1800, won: d % 4 < 2 }),
  );
  render(() => <YourForm games={days} now={new Date(2026, 1, 2).getTime()} />);

  expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Your form", "No difference"]);
  expect(tiles("No difference")).toEqual([
    "Mornings (5–12)50%Same50% other times",
    "Evenings (18–24)50%Same50% other times",
  ]);
});

test("opens Insights from the player's form", async () => {
  const onInsights = vi.fn();
  render(() => <YourForm games={sessions} now={LATER} onInsights={onInsights} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "All insights" }));
  expect(onInsights).toHaveBeenCalledOnce();
  cleanup();

  render(() => <YourForm games={sessions} now={LATER} />);
  expect(screen.queryByRole("button", { name: "All insights" }), "nowhere to go").toBeNull();
});

test("is the form and the way to Insights alone until the player's games show a pattern", () => {
  render(() => <YourForm games={sessions.slice(0, 8)} now={LATER} onInsights={() => {}} />);
  expect(screen.getByRole("region", { name: "Your form" }).textContent?.trim()).toBe(
    "Your formFormSteadyGame 5 this sessionAll insights",
  );
});

test("leaves the section out until a game has a result", () => {
  const { container } = render(() => <YourForm games={[game({ won: null })]} now={LATER} />);
  expect(container.textContent).toBe("");
  cleanup();

  render(() => <YourForm games={[]} now={LATER} />);
  expect(screen.queryByRole("region", { name: "Your form" })).toBeNull();
});

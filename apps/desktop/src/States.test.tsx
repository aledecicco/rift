import { cleanup, render, screen } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { createMemo, Errored, Loading } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { Empty, failed, failure, Skeleton } from "./States";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("a failed load says a plain sentence, keeps the reason for the console, and loads on Try again", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  let asked = 0;
  const ask = async () => {
    asked += 1;
    if (asked === 1) throw new Error("ECONNREFUSED 127.0.0.1:8080");
    return "The build";
  };
  function Build() {
    const build = createMemo(() => ask());
    return <p>{build()}</p>;
  }
  render(() => (
    <Errored fallback={failed("Could not load the build.")}>
      <Loading fallback={<Skeleton label="Loading build…" rows={2} />}>
        <Build />
      </Loading>
    </Errored>
  ));

  expect(screen.getByRole("status").textContent).toBe("Loading build…");
  expect(document.querySelectorAll(".skeleton-bar")).toHaveLength(2);
  expect((await screen.findByRole("alert")).textContent).toBe("Could not load the build.Try again");
  expect(logged).toHaveBeenCalledOnce();

  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("The build")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a failed action gives back its sentence alone", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(failure("Could not import.", new Error("the League client is not running"))).toBe("Could not import.");
  expect(logged).toHaveBeenCalledOnce();
});

test("an empty state says what is missing and what brings it", () => {
  const { container } = render(() => <Empty title="No games yet">Play a game with Crit open to see it here.</Empty>);
  expect([...(container.querySelector(".empty")?.children ?? [])].map((el) => el.textContent)).toEqual([
    "No games yet",
    "Play a game with Crit open to see it here.",
  ]);
});

test("a skeleton holds three rows of 48px unless told what replaces it", () => {
  const { container } = render(() => <Skeleton label="Loading…" />);
  const bars = [...container.querySelectorAll<HTMLElement>(".skeleton-bar")];
  expect(bars.map((bar) => bar.style.height)).toEqual(["48px", "48px", "48px"]);
});

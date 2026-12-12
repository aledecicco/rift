import { flush } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clearToasts, toast, toastFailure } from "./Toast";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  clearToasts();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const shown = () => {
  flush();
  return [...document.querySelectorAll(".toast")].map((t) => t.textContent);
};

test("says how an action went for five seconds, at most three at once", () => {
  for (const text of ["One.", "Two.", "Three.", "Four."]) toast(text);
  expect(shown(), "the oldest makes room").toEqual(["DoneTwo.", "DoneThree.", "DoneFour."]);
  vi.advanceTimersByTime(5000);
  expect(shown()).toEqual([]);
});

test("a failure says a plain sentence and keeps the reason for the console", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  toastFailure("Could not import.", new Error("LCU 404"));
  expect(shown()).toEqual(["FailedCould not import."]);
  expect(document.querySelector(".toast")?.className).toBe("toast failed");
  expect(logged).toHaveBeenCalled();
});

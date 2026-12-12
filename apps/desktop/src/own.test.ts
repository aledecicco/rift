import { afterEach, expect, test } from "vitest";
import { adoptRift, readOwn, setOwner, writeOwn } from "./own";

afterEach(() => {
  setOwner(null);
  localStorage.clear();
});

test("each account keeps its own entry, and the first takes the one kept before accounts", () => {
  writeOwn("crit.roles", "before");
  expect(readOwn("crit.roles")).toBe("before");

  setOwner("me");
  expect(readOwn("crit.roles"), "the first account takes it").toBe("before");
  writeOwn("crit.roles", "mine");

  setOwner("someone");
  expect(readOwn("crit.roles"), "another account starts with none").toBeNull();
  writeOwn("crit.roles", "theirs");

  setOwner("me");
  expect(readOwn("crit.roles")).toBe("mine");
});

test("entries kept when Crit was called Rift are carried over, each to its own account", () => {
  localStorage.setItem("rift.roles", "before");
  localStorage.setItem("rift.roles:me", "mine");
  localStorage.setItem("crit.experiments", "kept");
  localStorage.setItem("rift.experiments", "older");

  adoptRift();

  expect(localStorage.getItem("crit.roles")).toBe("before");
  expect(localStorage.getItem("crit.experiments"), "what Crit already holds stays").toBe("kept");
  expect(Object.keys(localStorage).filter((key) => key.startsWith("rift."))).toEqual([]);
  setOwner("me");
  expect(readOwn("crit.roles")).toBe("mine");
});

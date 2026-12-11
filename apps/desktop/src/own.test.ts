import { afterEach, expect, test } from "vitest";
import { readOwn, setOwner, writeOwn } from "./own";

afterEach(() => {
  setOwner(null);
  localStorage.clear();
});

test("each account keeps its own entry, and the first takes the one kept before accounts", () => {
  writeOwn("rift.roles", "before");
  expect(readOwn("rift.roles")).toBe("before");

  setOwner("me");
  expect(readOwn("rift.roles"), "the first account takes it").toBe("before");
  writeOwn("rift.roles", "mine");

  setOwner("someone");
  expect(readOwn("rift.roles"), "another account starts with none").toBeNull();
  writeOwn("rift.roles", "theirs");

  setOwner("me");
  expect(readOwn("rift.roles")).toBe("mine");
});

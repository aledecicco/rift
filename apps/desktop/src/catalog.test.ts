import { expect, test } from "vitest";
import { championById, championBySlug, championName } from "./catalog";
import { catalog } from "./testing/fixtures";

test("finds a champion by id or slug, and names an unknown one by its slug", () => {
  expect(championById(catalog, 103)?.slug).toBe("Ahri");
  expect(championBySlug(catalog, "Ahri")?.id).toBe(103);
  expect([championName(catalog, "Ahri"), championName(catalog, "Nobody")]).toEqual(["Ahri", "Nobody"]);
  expect(championById(catalog, 99_999)).toBeUndefined();
});

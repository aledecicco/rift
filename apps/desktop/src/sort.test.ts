import { expect, test } from "vitest";
import { nextSort, sortBy } from "./sort";

test("a header click sorts high to low, then low to high, then lets go where it may", () => {
  const down = nextSort(null, "Gold", true);
  expect(down).toEqual({ key: "Gold", direction: "descending" });
  const up = nextSort(down, "Gold", true);
  expect(up).toEqual({ key: "Gold", direction: "ascending" });
  expect(nextSort(up, "Gold", true)).toBeNull();
  expect(nextSort(up, "Gold"), "a table that is always sorted starts over").toEqual(down);
  expect(nextSort(up, "Damage", true)).toEqual({ key: "Damage", direction: "descending" });
});

test("rows sort by their number either way, the ones without it last, and stay put unsorted", () => {
  const rows = [{ gold: 9 }, { gold: null }, { gold: 14 }, { gold: 3 }];
  const gold = (row: { gold: number | null }) => row.gold;
  const order = (direction: "descending" | "ascending" | null) =>
    sortBy(rows, direction && { key: "gold", direction }, gold).map((row) => row.gold);
  expect(order("descending")).toEqual([14, 9, 3, null]);
  expect(order("ascending")).toEqual([3, 9, 14, null]);
  expect(order(null)).toEqual([9, null, 14, 3]);
});

test("rows without the number keep their order among themselves", () => {
  const rows = [
    { n: null, id: "a" },
    { n: 2, id: "b" },
    { n: null, id: "c" },
  ];
  const ids = sortBy(rows, { key: "n", direction: "ascending" }, (row) => row.n).map((row) => row.id);
  expect(ids).toEqual(["b", "a", "c"]);
});

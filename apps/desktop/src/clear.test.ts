import { describe, expect, test } from "vitest";
import { fullClear, gap, preciseClock } from "./clear";

describe("clear", () => {
  test("times to the tenth of a second", () => {
    expect(preciseClock(192.44)).toBe("3:12.4");
    expect(preciseClock(59.96)).toBe("1:00.0");
    expect([gap(-1.24), gap(0.31), gap(0.02)]).toEqual(["−1.2 s", "+0.3 s", "±0.0 s"]);
  });

  test("finds the full clear at the sixth camp", () => {
    expect(fullClear([1, 2, 3, 4, 5])).toBeNull();
    expect(fullClear([1, 2, 3, 4, 5, 192.4, 210])).toBe(192.4);
  });
});

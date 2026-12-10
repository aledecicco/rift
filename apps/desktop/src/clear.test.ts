import { describe, expect, test } from "vitest";
import { fullClear, preciseClock } from "./clear";

describe("clear", () => {
  test("times to the tenth of a second", () => {
    expect(preciseClock(192.44)).toBe("3:12.4");
    expect(preciseClock(59.96)).toBe("1:00.0");
  });

  test("finds the full clear at the sixth camp", () => {
    expect(fullClear([1, 2, 3, 4, 5])).toBeNull();
    expect(fullClear([1, 2, 3, 4, 5, 192.4])).toBe(192.4);
  });
});

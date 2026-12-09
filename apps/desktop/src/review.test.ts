import { describe, expect, test } from "vitest";
import { causes, pattern } from "./review";
import { death } from "./testing/games";

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);
const texts = (d: Parameters<typeof causes>[0]) => causes(d, name).map((c) => c.text);

describe("causes", () => {
  test("names what the scoreboard showed, most telling first", () => {
    expect(texts(death({ enemies: 3, killer_level: 11, level: 8, unspent_gold: 1840 }))).toEqual([
      "3 enemies on you",
      "Wukong was 3 levels up",
      "1,840 gold unspent",
    ]);
  });

  test("a fair one-on-one is a lost duel, and a turret is no champion", () => {
    expect(texts(death())).toEqual(["Lost a duel to Wukong"]);
    expect(texts(death({ killer: null, killer_level: null, enemies: 0 }))).toEqual(["Killed by a turret or monster"]);
  });

  test("small gaps say nothing", () => {
    expect(texts(death({ enemies: 2, killer_level: 9, level: 8, unspent_gold: 1299 }))).toEqual(["2 enemies on you"]);
  });
});

describe("pattern", () => {
  test("is the cause behind most deaths, once it repeats", () => {
    const caught = death({ enemies: 3 });
    expect(pattern([caught, death(), caught])).toEqual({ cause: "outnumbered", count: 2 });
    expect(pattern([caught, death()])).toBeNull();
    expect(pattern([])).toBeNull();
  });
});

import { describe, expect, test } from "vitest";
import { favouriteSkins, ownSkin } from "./skins";
import { game } from "./testing/games";

describe("favouriteSkins", () => {
  test("picks each champion's most worn skin, the latest on a tie, and skips games without one", () => {
    const favourites = favouriteSkins([
      game({ ended_at: 6, champion: "Ahri", skin: 14 }),
      game({ ended_at: 5, champion: "Ahri", skin: 7 }),
      game({ ended_at: 4, champion: "Ahri", skin: 7 }),
      game({ ended_at: 3, champion: "Ahri", skin: null }),
      game({ ended_at: 2, champion: "MonkeyKing", skin: 3 }),
      game({ ended_at: 9, champion: "MonkeyKing", skin: 0 }),
      game({ ended_at: 1, champion: "Zed", skin: null }),
    ]);

    expect([...favourites]).toEqual([
      ["Ahri", 7],
      ["MonkeyKing", 0],
    ]);
  });
});

describe("ownSkin", () => {
  test("shows the skin worn, and the favourite in place of the default or an unknown skin", () => {
    const favourites = new Map([["Ahri", 7]]);

    expect(ownSkin(favourites, "Ahri", 14)).toBe(14);
    expect(ownSkin(favourites, "Ahri", 0)).toBe(7);
    expect(ownSkin(favourites, "Ahri")).toBe(7);
    expect(ownSkin(favourites, "Zed", 0)).toBeNull();
  });
});

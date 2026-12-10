import { describe, expect, test } from "vitest";
import { lane } from "./lane";
import type { LivePlayer } from "./types";

const player = (champion: string, ally: boolean, position: LivePlayer["position"], is_me = false): LivePlayer => ({
  riot_id: null,
  champion,
  position,
  ally,
  is_me,
  skin: null,
});

describe("lane", () => {
  test("pairs the player with the enemy in their position", () => {
    const players = [
      player("Ahri", true, "MIDDLE", true),
      player("LeeSin", true, "JUNGLE"),
      player("Zed", false, "MIDDLE"),
      player("Vi", false, "JUNGLE"),
    ];
    expect(lane(players)?.opponent.champion).toBe("Zed");
    expect(lane([player("Ahri", true, null, true), player("Zed", false, "MIDDLE")])).toBeNull();
  });
});
